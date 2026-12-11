const { app, ipcMain, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');

const DRL_BASE_URL = 'https://drl.uit.edu.vn';
const DRL_LOGIN_URL = `${DRL_BASE_URL}/`;
const DRL_SCORE_URL = `${DRL_BASE_URL}/sinhvien/renluyensinhvien/diemrenluyen`;
const SESSION_TTL_MS = 6 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 20000;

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
    const filePath = getStorePath(filename);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const raw = JSON.stringify(payloadObj);

    if (safeStorage.isEncryptionAvailable()) {
      const encrypted = safeStorage.encryptString(raw);
      fs.writeFileSync(filePath, JSON.stringify({ enc: true, data: encrypted.toString('base64') }), 'utf8');
    } else {
      fs.writeFileSync(
        filePath,
        JSON.stringify({ enc: false, data: Buffer.from(raw, 'utf8').toString('base64') }),
        'utf8'
      );
    }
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
    const jsonStr = wrapper.enc && safeStorage.isEncryptionAvailable()
      ? safeStorage.decryptString(buf)
      : buf.toString('utf8');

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

function saveCredentials(username, password) {
  const cleanUser = String(username || '').trim();
  const cleanPass = String(password || '');
  if (!cleanUser || !cleanPass) return false;
  return writeSecureJson('uit-drl-creds.dat', { username: cleanUser, password: cleanPass });
}

function loadCredentials() {
  const data = readSecureJson('uit-drl-creds.dat');
  if (!data?.username || !data?.password) return null;
  return {
    username: String(data.username).trim(),
    password: String(data.password)
  };
}

function saveSession(cookies) {
  const cleanCookies = String(cookies || '').trim();
  if (!cleanCookies) return null;
  const session = {
    cookies: cleanCookies,
    expiresAt: Date.now() + SESSION_TTL_MS
  };
  writeSecureJson('uit-drl-session.dat', session);
  return session;
}

function loadSession() {
  const data = readSecureJson('uit-drl-session.dat');
  if (!data?.cookies || typeof data.expiresAt !== 'number') return null;
  if (Date.now() >= data.expiresAt) {
    clearSession();
    return null;
  }
  return {
    cookies: String(data.cookies),
    expiresAt: data.expiresAt
  };
}

function clearSession() {
  deleteStoreFile('uit-drl-session.dat');
}

function clearAllAuthData() {
  deleteStoreFile('uit-drl-creds.dat');
  deleteStoreFile('uit-drl-session.dat');
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&/g, '&')
    .replace(/"/g, '"')
    .replace(/'/g, "'")
    .replace(/</g, '<')
    .replace(/>/g, '>');
}

function getTagAttr(tag, attrName) {
  const regex = new RegExp(`\\b${attrName}=["']([^"']*)["']`, 'i');
  const match = String(tag || '').match(regex);
  return match ? decodeHtmlEntities(match[1]).trim() : '';
}

function hasBooleanAttr(tag, attrName) {
  return new RegExp(`\\b${attrName}(?:=\\s*["']?${attrName}["']?)?\\b`, 'i').test(String(tag || ''));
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

async function fetchFollowWithJar(jar, url, init = {}, userAgent = '', maxRedirects = 10) {
  let currentUrl = url;
  let currentInit = { ...init };

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const headers = new Headers(buildHeaders(userAgent, currentInit.headers || {}));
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
        currentUrl = new URL(location, currentUrl).href;
        currentInit = {
          method: 'GET',
          headers: { Referer: currentUrl }
        };
        continue;
      }

      return { response, finalUrl: currentUrl };
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('Quá nhiều chuyển hướng khi kết nối drl.uit.edu.vn.');
}

async function validateSession(cookies, userAgent = '') {
  if (!cookies) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(DRL_SCORE_URL, {
      method: 'GET',
      headers: buildHeaders(userAgent, {
        Cookie: cookies,
        Referer: `${DRL_BASE_URL}/`
      }),
      redirect: 'manual',
      signal: controller.signal
    });

    if (response.status !== 200) return null;
    const html = await response.text();
    if (isLoginPageHtml(html)) return null;
    return html;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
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

  const initHtml = await initRes.text();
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

    const postHtml = await postRes.text();
    if (isLoginPageHtml(postHtml)) {
      const drupalErr = extractDrupalError(postHtml);
      const err = new Error(drupalErr || 'Đăng nhập vào drl.uit.edu.vn không được chấp nhận.');
      err.code = 'AUTH_FAILED';
      throw err;
    }
  }

  const cookies = jar.toHeader();
  if (!cookies) {
    throw new Error('drl.uit.edu.vn không trả về cookie phiên đăng nhập.');
  }

  const verifiedHtml = await validateSession(cookies, userAgent);
  if (!verifiedHtml) {
    const err = new Error('Không thể xác thực phiên làm việc trên drl.uit.edu.vn.');
    err.code = 'AUTH_FAILED';
    throw err;
  }

  return {
    cookies,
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

async function fetchDrlPageHtml(defaultSession, { force = false } = {}) {
  const userAgent = defaultSession.getUserAgent?.() || '';

  try {
    if (!force) {
      const existingSession = loadSession();
      if (existingSession) {
        const html = await validateSession(existingSession.cookies, userAgent);
        if (html) {
          return {
            ok: true,
            html,
            fetchedAt: Date.now()
          };
        }
        clearSession();
      }
    } else {
      clearSession();
    }

    const creds = loadCredentials();
    if (!creds) {
      return {
        ok: false,
        code: 'MISSING_CREDENTIALS',
        error: 'Ứng dụng chưa lưu thông tin đăng nhập từ phiên SSO. Đăng xuất và đăng nhập lại một lần để tự động đồng bộ Điểm rèn luyện.'
      };
    }

    const { cookies, html } = await loginDrl(creds.username, creds.password, userAgent);
    saveSession(cookies);
    await syncCookiesToElectron(defaultSession, cookies);

    return {
      ok: true,
      html,
      fetchedAt: Date.now()
    };
  } catch (err) {
    return {
      ok: false,
      code: err.code || 'NETWORK_ERROR',
      error: err.message || 'Không thể tải dữ liệu từ drl.uit.edu.vn.'
    };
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

      try {
        if (details.method === 'POST' && Array.isArray(details.uploadData)) {
          const rawBody = Buffer.concat(
            details.uploadData.filter((part) => part.bytes).map((part) => part.bytes)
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
}

module.exports = {
  registerDrlService
};