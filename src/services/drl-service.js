const { app, ipcMain, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');

const DRL_BASE_URL = 'https://drl.uit.edu.vn';
const DRL_LOGIN_URL = `${DRL_BASE_URL}/`;
const DRL_SCORE_URL = `${DRL_BASE_URL}/sinhvien/renluyensinhvien/diemrenluyen`;
const DRL_AJAX_URL = `${DRL_BASE_URL}/system/ajax`;
const DRL_SCORE_FORM_ID = 'renluyensinhvien-xemdiem';
const DRL_VIEW_OP = 'Xem điểm';
const DRL_PDF_OP = 'Xuất PDF';
const SESSION_TTL_MS = 6 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 20000;
const MAX_CREDENTIAL_BODY_BYTES = 32 * 1024;

let memoryCredentials = null;
let memorySession = null;

class CookieJar {
  constructor(initialCookieHeader = '') {
    this.cookies = new Map();
    if (initialCookieHeader) {
      for (const pair of String(initialCookieHeader).split(';')) {
        const idx = pair.indexOf('=');
        if (idx > 0) {
          const name = pair.slice(0, idx).trim();
          const value = pair.slice(idx + 1).trim();
          if (name && value) this.cookies.set(name, value);
        }
      }
    }
  }

  ingestResponse(response) {
    if (!response || !response.headers) return;
    const setCookies = typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : (response.headers.get('set-cookie') ? [response.headers.get('set-cookie')] : []);

    for (const raw of setCookies) {
      const firstPart = String(raw || '').split(';')[0].trim();
      const eqIdx = firstPart.indexOf('=');
      if (eqIdx <= 0) continue;

      const name = firstPart.slice(0, eqIdx).trim();
      const value = firstPart.slice(eqIdx + 1).trim();
      const lowerRaw = raw.toLowerCase();

      if (!value || value === 'deleted' || /max-age=0\b/.test(lowerRaw)) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, value);
      }
    }
  }

  toHeader() {
    if (this.cookies.size === 0) return '';
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }
}

function getStorePath(filename) {
  return path.join(app.getPath('userData'), filename);
}

function writeSecureJson(filename, payloadObj) {
  try {
    if (!safeStorage.isEncryptionAvailable()) return false;

    const filePath = getStorePath(filename);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const raw = JSON.stringify(payloadObj);
    const encrypted = safeStorage.encryptString(raw);
    fs.writeFileSync(filePath, JSON.stringify({ enc: true, data: encrypted.toString('base64') }), 'utf8');
    return true;
  } catch (err) {
    console.error(`[UIT Wrapper] Failed to write ${filename}:`, err);
    return false;
  }
}

function readSecureJson(filename) {
  try {
    const filePath = getStorePath(filename);
    if (!fs.existsSync(filePath)) return null;
    const wrapper = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!wrapper || typeof wrapper.data !== 'string') return null;

    const buf = Buffer.from(wrapper.data, 'base64');
    let jsonStr = null;
    if (wrapper.enc) {
      if (!safeStorage.isEncryptionAvailable()) return null;
      jsonStr = safeStorage.decryptString(buf);
    } else {
      // Legacy fallback data written before encryption became mandatory.
      jsonStr = buf.toString('utf8');
    }

    return JSON.parse(jsonStr);
  } catch {
    return null;
  }
}

function deleteStoreFile(filename) {
  try {
    const filePath = getStorePath(filename);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {}
}

function persistCredentials(creds = memoryCredentials) {
  if (!creds?.username || !creds?.password) return false;

  const payload = {
    username: String(creds.username).trim(),
    password: String(creds.password)
  };

  if (!writeSecureJson('uit-drl-creds.dat', payload)) {
    console.warn(
      '[UIT Wrapper] DRL credentials kept in memory only (encryption unavailable or write failed).'
    );
    return false;
  }

  memoryCredentials = payload;
  return true;
}

function saveCredentials(username, password) {
  const cleanUser = String(username || '').trim();
  const cleanPass = String(password || '');
  if (!cleanUser || !cleanPass) return false;

  // Keep newly captured credentials in memory only. They are written to disk
  // after a successful DRL login proves they are valid.
  memoryCredentials = { username: cleanUser, password: cleanPass };
  return true;
}

function loadCredentials() {
  if (memoryCredentials) return { ...memoryCredentials };

  const data = readSecureJson('uit-drl-creds.dat');
  if (!data?.username || !data?.password) return null;

  memoryCredentials = {
    username: String(data.username).trim(),
    password: String(data.password)
  };
  return { ...memoryCredentials };
}

function clearCredentials() {
  memoryCredentials = null;
  deleteStoreFile('uit-drl-creds.dat');
}

function saveSession(cookies, username = '') {
  const cleanCookies = String(cookies || '').trim();
  if (!cleanCookies) return null;

  const session = {
    cookies: cleanCookies,
    expiresAt: Date.now() + SESSION_TTL_MS,
    username: String(username || '').trim()
  };
  memorySession = session;
  writeSecureJson('uit-drl-session.dat', session);
  return session;
}

function loadSession() {
  const data = memorySession || readSecureJson('uit-drl-session.dat');
  if (!data?.cookies || typeof data.expiresAt !== 'number') return null;
  if (Date.now() >= data.expiresAt) {
    clearSession();
    return null;
  }
  return {
    cookies: String(data.cookies),
    expiresAt: data.expiresAt,
    username: String(data.username || '').trim()
  };
}

function clearSession() {
  memorySession = null;
  deleteStoreFile('uit-drl-session.dat');
}

function clearAllAuthData() {
  clearCredentials();
  clearSession();
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&#x([0-9a-f]+);/gi, (match, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    })
    .replace(/&#(\d+);/g, (match, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    })
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&');
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getTagAttr(tag, attrName) {
  const regex = new RegExp(`\\b${escapeRegExp(attrName)}=["']([^"']*)["']`, 'i');
  const match = String(tag || '').match(regex);
  return match ? decodeHtmlEntities(match[1]).trim() : '';
}

function hasBooleanAttr(tag, attrName) {
  const regex = new RegExp(
    `(?:^|\\s)${escapeRegExp(attrName)}(?:\\s*=\\s*["']?[^"'>\\s]*["']?)?(?=\\s|/?>)`,
    'i'
  );
  return regex.test(String(tag || ''));
}

function parseSelectTag(selectTag) {
  const options = [];
  let value = '';

  for (const match of String(selectTag || '').matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/gi)) {
    const optionValue = getTagAttr(match[1], 'value');
    const label = decodeHtmlEntities(match[2].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    const selected = hasBooleanAttr(match[1], 'selected');
    options.push({ value: optionValue, label, selected });
    if (selected) value = optionValue;
  }

  if (!value && options.length > 0) value = options[0].value;

  return {
    options: options.map(({ value: optionValue, label }) => ({ value: optionValue, label })),
    value
  };
}

function parseDrlScoreForm(html) {
  const text = String(html || '');
  const formRegex = new RegExp(
    `<form\\b[^>]*id=["']${escapeRegExp(DRL_SCORE_FORM_ID)}["'][^>]*>([\\s\\S]*?)<\\/form>`,
    'i'
  );
  const formMatch = text.match(formRegex);
  if (!formMatch) return null;

  const body = formMatch[1];
  const fields = new Map();

  for (const inputTag of body.match(/<input\b[^>]*>/gi) || []) {
    const type = (getTagAttr(inputTag, 'type') || 'text').toLowerCase();
    if (['submit', 'button', 'reset', 'image', 'file'].includes(type)) continue;
    if (hasBooleanAttr(inputTag, 'disabled')) continue;

    const name = getTagAttr(inputTag, 'name');
    if (!name) continue;

    if (type === 'checkbox' || type === 'radio') {
      if (!hasBooleanAttr(inputTag, 'checked')) continue;
      fields.set(name, getTagAttr(inputTag, 'value') || 'on');
    } else {
      fields.set(name, getTagAttr(inputTag, 'value'));
    }
  }

  const selects = {};
  for (const selectTag of body.match(/<select\b[^>]*>[\s\S]*?<\/select>/gi) || []) {
    const name = getTagAttr(selectTag, 'name');
    if (!name) continue;

    const parsed = parseSelectTag(selectTag);
    selects[name] = parsed;
    fields.set(name, parsed.value);
  }

  return {
    fields,
    typeOptions: selects.xemdiem_loaibangdiem?.options || [],
    semesterOptions: selects.xemdiem_bangdiem?.options || [],
    selectedType: selects.xemdiem_loaibangdiem?.value || '',
    selectedSemester: selects.xemdiem_bangdiem?.value || ''
  };
}

function parseSemesterOptionsFromHtml(html) {
  const match = String(html || '').match(
    /<select\b[^>]*name=["']xemdiem_bangdiem["'][^>]*>[\s\S]*?<\/select>/i
  );
  return match ? parseSelectTag(match[0]).options : [];
}

function parseLoginForm(html, pageUrl) {
  const text = String(html || '');
  const formRegex = /<form\b([^>]*)>([\s\S]*?)<\/form>/gi;
  let chosenOpenTag = null;
  let chosenBody = null;

  let match;
  while ((match = formRegex.exec(text)) !== null) {
    const openTag = match[1];
    const body = match[2];
    if (!/<input\b[^>]*type=["']password["']/i.test(body)) continue;

    chosenOpenTag = openTag;
    chosenBody = body;
    if (/id=["'](?:user-login(?:-form)?|kc-form-login)["']/i.test(openTag) ||
        /name=["']form_id["'][^>]*value=["']user_login(?:_block)?["']/i.test(body)) {
      break;
    }
  }

  if (!chosenBody) {
    throw new Error('Không tìm thấy biểu mẫu đăng nhập trên drl.uit.edu.vn.');
  }

  const rawAction = getTagAttr(chosenOpenTag, 'action');
  const actionUrl = new URL(rawAction || '', pageUrl).href;
  const fields = new Map();
  const inputs = chosenBody.match(/<input\b[^>]*>/gi) || [];

  let userFieldName = '';
  let passFieldName = '';
  let submitCaptured = false;

  for (const inputTag of inputs) {
    const name = getTagAttr(inputTag, 'name');
    if (!name) continue;

    const type = (getTagAttr(inputTag, 'type') || 'text').toLowerCase();
    const value = getTagAttr(inputTag, 'value');

    if (type === 'password') {
      passFieldName = name;
      fields.set(name, '');
      continue;
    }

    if (type === 'checkbox' || type === 'radio') {
      if (hasBooleanAttr(inputTag, 'checked')) {
        fields.set(name, value || 'on');
      }
      continue;
    }

    if (type === 'submit') {
      if (!submitCaptured) {
        fields.set(name, value || 'Đăng nhập');
        submitCaptured = true;
      }
      continue;
    }

    if (type === 'button' || type === 'reset' || type === 'file' || type === 'image') {
      continue;
    }

    if (type === 'text' || type === 'email') {
      if (!userFieldName || name === 'name' || name === 'username') {
        userFieldName = name;
      }
    }

    fields.set(name, value);
  }

  return {
    actionUrl,
    fields,
    userFieldName: userFieldName || (fields.has('username') ? 'username' : 'name'),
    passFieldName: passFieldName || (fields.has('password') ? 'password' : 'pass')
  };
}

function isLoginPageHtml(html) {
  const text = String(html || '');
  return (
    /<input\b[^>]*type=["']password["']/i.test(text) &&
    (/name=["']form_id["'][^>]*value=["']user_login(?:_block)?["']/i.test(text) ||
      /id=["'](?:user-login(?:-form)?|kc-form-login)["']/i.test(text))
  );
}

function extractDrupalError(html) {
  const match = String(html || '').match(/<div[^>]*class=["'][^"']*messages[^"']*error[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
  if (!match) return '';
  return match[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function buildHeaders(userAgent, extra = {}) {
  return {
    'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'accept-language': 'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7',
    ...(userAgent ? { 'User-Agent': userAgent } : {}),
    ...extra
  };
}

function isAllowedDrlUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' && parsed.hostname === 'drl.uit.edu.vn';
  } catch {
    return false;
  }
}

function createNetworkTimeoutError() {
  const err = new Error('Hết thời gian kết nối drl.uit.edu.vn.');
  err.name = 'AbortError';
  err.code = 'NETWORK_ERROR';
  return err;
}

async function readResponseBuffer(response) {
  let timer = null;

  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        try {
          const cancelPromise = response.body?.cancel();
          if (cancelPromise && typeof cancelPromise.catch === 'function') {
            cancelPromise.catch(() => {});
          }
        } catch {}
        reject(createNetworkTimeoutError());
      }, REQUEST_TIMEOUT_MS);
    });

    return Buffer.from(await Promise.race([response.arrayBuffer(), timeout]));
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function readResponseText(response) {
  const text = (await readResponseBuffer(response)).toString('utf8');
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

async function fetchFollowWithJar(jar, url, init = {}, userAgent = '', maxRedirects = 10) {
  if (!isAllowedDrlUrl(url)) {
    throw new Error('Địa chỉ yêu cầu DRL không hợp lệ.');
  }

  let currentUrl = url;
  let currentInit = { ...init };
  let referer = init.headers?.Referer || init.headers?.referer || '';

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const headers = new Headers(buildHeaders(userAgent, currentInit.headers || {}));
      if (referer) headers.set('Referer', referer);

      const cookieHeader = jar.toHeader();
      if (cookieHeader) headers.set('Cookie', cookieHeader);

      const response = await fetch(currentUrl, {
        ...currentInit,
        headers,
        redirect: 'manual',
        signal: controller.signal
      });

      jar.ingestResponse(response);

      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get('location');
        if (!location) return { response, finalUrl: currentUrl };

        const nextUrl = new URL(location, currentUrl).href;
        if (!isAllowedDrlUrl(nextUrl)) {
          const err = new Error('drl.uit.edu.vn chuyển hướng đến một địa chỉ không hợp lệ.');
          err.code = 'INVALID_REDIRECT';
          throw err;
        }

        try {
          const cancelPromise = response.body?.cancel();
          if (cancelPromise && typeof cancelPromise.catch === 'function') {
            cancelPromise.catch(() => {});
          }
        } catch {}

        const preserveMethod = response.status === 307 || response.status === 308;
        referer = currentUrl;
        currentUrl = nextUrl;
        currentInit = preserveMethod
          ? { ...currentInit, headers: { ...(currentInit.headers || {}) } }
          : { method: 'GET', headers: {} };
        continue;
      }

      return { response, finalUrl: currentUrl };
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('Quá nhiều chuyển hướng khi kết nối drl.uit.edu.vn.');
}

async function loginDrl(username, password, userAgent = '') {
  const jar = new CookieJar();

  const { response: initRes, finalUrl: pageUrl } = await fetchFollowWithJar(
    jar,
    DRL_LOGIN_URL,
    { method: 'GET' },
    userAgent
  );

  if (!initRes.ok) {
    throw new Error(`Trang đăng nhập DRL phản hồi HTTP ${initRes.status}.`);
  }

  const initHtml = await readResponseText(initRes);
  if (isLoginPageHtml(initHtml)) {
    const { actionUrl, fields, userFieldName, passFieldName } = parseLoginForm(initHtml, pageUrl);
    fields.set(userFieldName, username);
    fields.set(passFieldName, password);

    const formBody = new URLSearchParams();
    for (const [k, v] of fields.entries()) {
      formBody.append(k, v);
    }

    const { response: postRes } = await fetchFollowWithJar(
      jar,
      actionUrl,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          Origin: DRL_BASE_URL,
          Referer: pageUrl
        },
        body: formBody.toString()
      },
      userAgent
    );

    const postHtml = await readResponseText(postRes);
    if (isLoginPageHtml(postHtml)) {
      const drupalErr = extractDrupalError(postHtml);
      const err = new Error(drupalErr || 'Đăng nhập vào drl.uit.edu.vn không được chấp nhận.');
      err.code = 'AUTH_FAILED';
      throw err;
    }
  }

  const cookies = jar.toHeader();
  if (!cookies) {
    const err = new Error('drl.uit.edu.vn không trả về cookie phiên đăng nhập.');
    err.code = 'AUTH_FAILED';
    throw err;
  }

  const { response: checkRes } = await fetchFollowWithJar(
    jar,
    DRL_SCORE_URL,
    { method: 'GET', headers: { Referer: `${DRL_BASE_URL}/` } },
    userAgent
  );

  if (checkRes.status !== 200) {
    const err = new Error(`Không thể xác thực phiên làm việc trên drl.uit.edu.vn (HTTP ${checkRes.status}).`);
    err.code = 'AUTH_FAILED';
    throw err;
  }

  const verifiedHtml = await readResponseText(checkRes);
  if (isLoginPageHtml(verifiedHtml)) {
    const err = new Error('Không thể xác thực phiên làm việc trên drl.uit.edu.vn.');
    err.code = 'AUTH_FAILED';
    throw err;
  }

  return {
    cookies: jar.toHeader() || cookies,
    html: verifiedHtml
  };
}

async function syncCookiesToElectron(defaultSession, cookieHeader) {
  try {
    for (const pair of String(cookieHeader || '').split(';')) {
      const eqIdx = pair.indexOf('=');
      if (eqIdx <= 0) continue;
      const name = pair.slice(0, eqIdx).trim();
      const value = pair.slice(eqIdx + 1).trim();
      if (!name || !value) continue;

      await defaultSession.cookies.set({
        url: DRL_BASE_URL,
        name,
        value,
        domain: 'drl.uit.edu.vn',
        path: '/',
        secure: true,
        httpOnly: true
      });
    }
  } catch {}
}

function createMissingCredentialsError() {
  const err = new Error(
    'Ứng dụng chưa lưu thông tin đăng nhập từ phiên SSO. Đăng xuất và đăng nhập lại một lần để tự động đồng bộ Điểm rèn luyện.'
  );
  err.code = 'MISSING_CREDENTIALS';
  return err;
}

function createMismatchedCredentialsError() {
  const err = new Error(
    'Thông tin đăng nhập DRL đã lưu không khớp với tài khoản đang đăng nhập. Đăng xuất và đăng nhập lại để đồng bộ.'
  );
  err.code = 'MISMATCHED_CREDENTIALS';
  return err;
}

function isCredentialForMssv(creds, mssv) {
  const cleanMssv = String(mssv || '').trim();
  if (!/^\d{8}$/.test(cleanMssv)) return true;

  const username = String(creds?.username || '').trim();
  if (!/^\d{8}$/.test(username)) return true;

  return username === cleanMssv;
}

async function fetchWithJar(jar, url, init, userAgent = '') {
  if (!isAllowedDrlUrl(url)) {
    throw new Error('Địa chỉ yêu cầu DRL không hợp lệ.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const headers = new Headers(buildHeaders(userAgent, init.headers || {}));
    const cookieHeader = jar.toHeader();
    if (cookieHeader) headers.set('Cookie', cookieHeader);

    const response = await fetch(url, { ...init, headers, signal: controller.signal });
    jar.ingestResponse(response);
    return response;
  } finally {
    clearTimeout(timer);
  }
}

async function persistDrlJar(defaultSession, jar, account) {
  const cookies = jar.toHeader();
  if (!cookies) return;

  saveSession(cookies, account);
  await syncCookiesToElectron(defaultSession, cookies);
}

async function openDrlSession(defaultSession, { mssv = '', reset = false } = {}) {
  const userAgent = defaultSession.getUserAgent?.() || '';
  if (reset) clearSession();

  let existingSession = loadSession();
  const storedCreds = loadCredentials();

  if (storedCreds && !isCredentialForMssv(storedCreds, mssv)) {
    throw createMismatchedCredentialsError();
  }

  if (existingSession && !isCredentialForMssv({ username: existingSession.username }, mssv)) {
    clearSession();
    existingSession = null;
  }

  if (existingSession) {
    const sessionUser = existingSession.username;
    if (storedCreds?.username && sessionUser && storedCreds.username !== sessionUser) {
      clearSession();
    } else {
      const jar = new CookieJar(existingSession.cookies);

      try {
        const { response } = await fetchFollowWithJar(
          jar,
          DRL_SCORE_URL,
          { method: 'GET', headers: { Referer: `${DRL_BASE_URL}/` } },
          userAgent
        );

        if (response.status === 200) {
          const html = await readResponseText(response);
          if (!isLoginPageHtml(html)) {
            const cookies = jar.toHeader() || existingSession.cookies;
            const account = sessionUser || storedCreds?.username || '';
            saveSession(cookies, account);
            await syncCookiesToElectron(defaultSession, cookies);
            return { cookies, html, userAgent, account };
          }
        }
      } catch (err) {
        if (err?.name === 'AbortError') {
          const timeoutErr = new Error('Hết thời gian kết nối drl.uit.edu.vn.');
          timeoutErr.code = 'NETWORK_ERROR';
          throw timeoutErr;
        }
        throw err;
      }
    }
  }

  const creds = loadCredentials();
  if (!creds) throw createMissingCredentialsError();
  if (!isCredentialForMssv(creds, mssv)) throw createMismatchedCredentialsError();

  let loginResult;
  try {
    loginResult = await loginDrl(creds.username, creds.password, userAgent);
  } catch (err) {
    if (err?.code === 'AUTH_FAILED') {
      // The stored login was rejected. Do not keep retrying the same password.
      clearAllAuthData();
    }
    throw err;
  }

  const { cookies, html } = loginResult;
  saveSession(cookies, creds.username);
  persistCredentials(creds);
  await syncCookiesToElectron(defaultSession, cookies);

  return { cookies, html, userAgent, account: creds.username };
}

async function fetchDrlPageHtml(defaultSession, { mssv = '', reset = false } = {}) {
  try {
    const session = await openDrlSession(defaultSession, { mssv, reset });
    return {
      ok: true,
      html: session.html,
      fetchedAt: Date.now(),
      mssv: session.account
    };
  } catch (err) {
    return {
      ok: false,
      code: err.code || 'NETWORK_ERROR',
      error: err.message || 'Không thể tải dữ liệu từ drl.uit.edu.vn.'
    };
  }
}

async function requestDrlScore(defaultSession, { mssv, reset, type, semester, action }) {
  let session = await openDrlSession(defaultSession, { mssv, reset });

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const form = parseDrlScoreForm(session.html);
    if (!form) {
      const err = new Error('Không tìm thấy biểu mẫu xem điểm trên drl.uit.edu.vn.');
      err.code = 'FORM_NOT_FOUND';
      throw err;
    }

    const jar = new CookieJar(session.cookies);
    const body = new URLSearchParams();
    for (const [key, value] of form.fields.entries()) body.append(key, value);
    if (type) body.set('xemdiem_loaibangdiem', String(type));
    body.set('xemdiem_bangdiem', String(semester || ''));
    body.append('op', action === 'pdf' ? DRL_PDF_OP : DRL_VIEW_OP);

    const requestInit = {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        Origin: DRL_BASE_URL,
        Referer: DRL_SCORE_URL
      },
      body: body.toString()
    };

    let response;
    if (action === 'pdf') {
      // DRL answers the PDF export with a 302 whose body is the PDF itself.
      // Following the redirect would replace the PDF with an HTML page.
      response = await fetchWithJar(
        jar,
        DRL_SCORE_URL,
        { ...requestInit, redirect: 'manual' },
        session.userAgent
      );
    } else {
      ({ response } = await fetchFollowWithJar(
        jar,
        DRL_SCORE_URL,
        requestInit,
        session.userAgent
      ));
    }

    const buffer = await readResponseBuffer(response);
    const htmlText = buffer.toString('utf8');

    if (isLoginPageHtml(htmlText)) {
      if (attempt === 0) {
        clearSession();
        session = await openDrlSession(defaultSession, { mssv, reset: true });
        continue;
      }

      const err = new Error('Phiên đăng nhập drl.uit.edu.vn đã hết hạn.');
      err.code = 'AUTH_FAILED';
      throw err;
    }

    await persistDrlJar(defaultSession, jar, session.account);
    return { response, buffer, htmlText, session };
  }

  const err = new Error('Phiên đăng nhập drl.uit.edu.vn đã hết hạn.');
  err.code = 'AUTH_FAILED';
  throw err;
}

function stripUtf8Bom(buffer) {
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xef &&
    buffer[1] === 0xbb &&
    buffer[2] === 0xbf
  ) {
    return buffer.subarray(3);
  }
  return buffer;
}

function buildPdfFileName({ type = '', semester = '', mssv = '' } = {}) {
  const parts = ['diem-ren-luyen'];
  if (mssv) parts.push(mssv);
  if (type) parts.push(type);
  if (semester) parts.push(semester);

  const name = parts
    .join('-')
    .replace(/[^\w.-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

  return `${name || 'diem-ren-luyen'}.pdf`;
}

async function submitDrlFilters(defaultSession, { mssv = '', action = 'view', type = '', semester = '', reset = false } = {}) {
  try {
    const normalizedAction = action === 'pdf' ? 'pdf' : 'view';
    const { response, buffer, htmlText, session } = await requestDrlScore(defaultSession, {
      mssv,
      reset,
      type,
      semester,
      action: normalizedAction
    });

    if (normalizedAction === 'pdf') {
      const pdfBuffer = stripUtf8Bom(buffer);
      if (pdfBuffer.subarray(0, 5).toString('latin1') !== '%PDF-') {
        const drupalError = extractDrupalError(htmlText);
        const err = new Error(
          drupalError || `drl.uit.edu.vn không trả về tệp PDF (HTTP ${response.status}).`
        );
        err.code = drupalError ? 'DRL_ERROR' : 'PDF_FAILED';
        throw err;
      }

      return {
        ok: true,
        pdfBase64: pdfBuffer.toString('base64'),
        fileName: buildPdfFileName({ type, semester, mssv: session.account }),
        fetchedAt: Date.now(),
        mssv: session.account
      };
    }

    if (response.status !== 200) {
      const err = new Error(`drl.uit.edu.vn phản hồi HTTP ${response.status}.`);
      err.code = 'HTTP_ERROR';
      throw err;
    }

    const drupalError = extractDrupalError(htmlText);
    if (drupalError) {
      const err = new Error(drupalError);
      err.code = 'DRL_ERROR';
      throw err;
    }

    if (!parseDrlScoreForm(htmlText)) {
      const err = new Error('Không nhận được bảng điểm từ drl.uit.edu.vn.');
      err.code = 'INVALID_RESPONSE';
      throw err;
    }

    return {
      ok: true,
      html: htmlText,
      fetchedAt: Date.now(),
      mssv: session.account
    };
  } catch (err) {
    return {
      ok: false,
      code: err.code || 'NETWORK_ERROR',
      error: err.message || 'Không thể xem điểm rèn luyện.'
    };
  }
}

async function requestDrlFilterOptions(defaultSession, { mssv = '', reset = false, type = '' } = {}) {
  let session = await openDrlSession(defaultSession, { mssv, reset });

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const form = parseDrlScoreForm(session.html);
    if (!form) {
      const err = new Error('Không tìm thấy biểu mẫu xem điểm trên drl.uit.edu.vn.');
      err.code = 'FORM_NOT_FOUND';
      throw err;
    }

    const jar = new CookieJar(session.cookies);
    const body = new URLSearchParams();
    for (const [key, value] of form.fields.entries()) body.append(key, value);
    body.set('xemdiem_loaibangdiem', String(type || ''));
    body.append('_triggering_element_name', 'xemdiem_loaibangdiem');
    body.append('_triggering_element_value', String(type || ''));

    const response = await fetchWithJar(
      jar,
      DRL_AJAX_URL,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'X-Requested-With': 'XMLHttpRequest',
          accept: 'application/json, text/javascript, */*; q=0.01',
          Origin: DRL_BASE_URL,
          Referer: DRL_SCORE_URL
        },
        body: body.toString()
      },
      session.userAgent
    );

    const text = await readResponseText(response);

    if (isLoginPageHtml(text)) {
      if (attempt === 0) {
        clearSession();
        session = await openDrlSession(defaultSession, { mssv, reset: true });
        continue;
      }

      const err = new Error('Phiên đăng nhập drl.uit.edu.vn đã hết hạn.');
      err.code = 'AUTH_FAILED';
      throw err;
    }

    if (response.status !== 200) {
      const err = new Error(`drl.uit.edu.vn phản hồi HTTP ${response.status}.`);
      err.code = 'HTTP_ERROR';
      throw err;
    }

    let commands = null;
    try {
      commands = JSON.parse(text);
    } catch {
      const err = new Error('Phản hồi danh sách bảng điểm không hợp lệ.');
      err.code = 'INVALID_RESPONSE';
      throw err;
    }

    const insert = Array.isArray(commands)
      ? commands.find(
          (command) =>
            command?.command === 'insert' &&
            /xemdiem_bangdiem_div/.test(String(command.selector || ''))
        )
      : null;

    await persistDrlJar(defaultSession, jar, session.account);

    return {
      ok: true,
      options: insert ? parseSemesterOptionsFromHtml(insert.data) : [],
      type: String(type || ''),
      mssv: session.account
    };
  }

  const err = new Error('Phiên đăng nhập drl.uit.edu.vn đã hết hạn.');
  err.code = 'AUTH_FAILED';
  throw err;
}

async function fetchDrlFilterOptions(defaultSession, options = {}) {
  try {
    return await requestDrlFilterOptions(defaultSession, options);
  } catch (err) {
    return {
      ok: false,
      code: err.code || 'NETWORK_ERROR',
      error: err.message || 'Không thể tải danh sách bảng điểm.'
    };
  }
}

function isCredentialCaptureUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    if (host === 'sso.uit.edu.vn') return true;
    if (host !== 'portal.uit.edu.vn' && host !== 'drl.uit.edu.vn') return false;

    // Only intercept login-like endpoints; never change-password, logout, or other auth APIs.
    return /(?:^|\/)(?:login|signin|sign-in|dang-nhap)(?:\/|$)/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

function registerNetworkAndCredentialHooks(defaultSession) {
  defaultSession.webRequest.onBeforeRequest(
    {
      urls: [
        '*://uma.uit.edu.vn/*',
        '*://*.uma.uit.edu.vn/*',
        '*://sso.uit.edu.vn/*',
        '*://portal.uit.edu.vn/*',
        '*://drl.uit.edu.vn/*'
      ]
    },
    (details, callback) => {
      if (/^https?:\/\/([^/]+\.)?uma\.uit\.edu\.vn\//i.test(details.url)) {
        callback({ cancel: true });
        return;
      }

      if (/^https?:\/\/portal\.uit\.edu\.vn\/api\/auth\/logout/i.test(details.url)) {
        clearAllAuthData();
        callback({});
        return;
      }

      if (details.method !== 'POST' || !isCredentialCaptureUrl(details.url)) {
        callback({});
        return;
      }

      try {
        if (Array.isArray(details.uploadData)) {
          const bodies = details.uploadData.filter((part) => part.bytes);
          const totalBytes = bodies.reduce(
            (sum, part) => sum + (part.bytes.byteLength || 0),
            0
          );

          // Only inspect small auth bodies. Avoid buffering uploads and large requests.
          if (totalBytes > 0 && totalBytes <= MAX_CREDENTIAL_BODY_BYTES) {
            const rawBody = Buffer.concat(
              bodies.map((part) => Buffer.from(part.bytes))
            ).toString('utf8');

            if (rawBody) {
              let user = '';
              let pass = '';
              if (rawBody.trim().startsWith('{')) {
                const json = JSON.parse(rawBody);
                user = json.username || json.name || json.mssv || '';
                pass = json.password || json.pass || '';
              } else {
                const params = new URLSearchParams(rawBody);
                user = params.get('username') || params.get('name') || '';
                pass = params.get('password') || params.get('pass') || '';
              }

              if (String(user).trim() && String(pass)) {
                saveCredentials(String(user).trim(), String(pass));
                clearSession();
              }
            }
          }
        }
      } catch {}

      callback({});
    }
  );
}

function registerDrlService(defaultSession, isAuthorizedSender) {
  registerNetworkAndCredentialHooks(defaultSession);

  ipcMain.on('uit-drl:store-credentials', (event, payload) => {
    if (!isAuthorizedSender(event)) return;
    if (saveCredentials(payload?.username, payload?.password)) {
      clearSession();
    }
  });

  ipcMain.handle('uit-drl:fetch-page', async (event, options) => {
    if (!isAuthorizedSender(event)) {
      return { ok: false, code: 'UNAUTHORIZED', error: 'Unauthorized sender' };
    }
    return fetchDrlPageHtml(defaultSession, options || {});
  });

  ipcMain.handle('uit-drl:fetch-options', async (event, options) => {
    if (!isAuthorizedSender(event)) {
      return { ok: false, code: 'UNAUTHORIZED', error: 'Unauthorized sender' };
    }
    return fetchDrlFilterOptions(defaultSession, options || {});
  });

  ipcMain.handle('uit-drl:submit-filters', async (event, options) => {
    if (!isAuthorizedSender(event)) {
      return { ok: false, code: 'UNAUTHORIZED', error: 'Unauthorized sender' };
    }
    return submitDrlFilters(defaultSession, options || {});
  });
}

module.exports = {
  registerDrlService
};

if (process.env.UIT_DRL_TEST === '1') {
  module.exports.__test = {
    fetchDrlPageHtml,
    fetchDrlFilterOptions,
    submitDrlFilters,
    parseDrlScoreForm,
    parseSemesterOptionsFromHtml,
    loadCredentials,
    loadSession,
    clearAllAuthData
  };
}