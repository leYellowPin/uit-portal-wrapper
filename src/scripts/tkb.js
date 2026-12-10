(() => {
  if (window.__uitTkbModuleInitialized) return;
  window.__uitTkbModuleInitialized = true;

  const TKB_PERIOD_ROW_HEIGHT = 54;   // px per period block
  const TKB_SHORT_BREAK_HEIGHT = 18;  // px for 10-min recess
  const TKB_LUNCH_BREAK_HEIGHT = 34;  // px for lunch break

  const TKB_PERIOD_TIMES = {
    1: { start: '07:30', end: '08:15' },
    2: { start: '08:15', end: '09:00' },
    3: { start: '09:00', end: '09:45' },
    4: { start: '09:55', end: '10:40' },
    5: { start: '10:40', end: '11:25' },
    6: { start: '13:00', end: '13:45' },
    7: { start: '13:45', end: '14:30' },
    8: { start: '14:30', end: '15:15' },
    9: { start: '15:25', end: '16:10' },
    10: { start: '16:10', end: '17:00' },
    11: { start: '17:00', end: '17:45' },
    12: { start: '17:45', end: '18:30' },
    13: { start: '18:30', end: '19:15' },
    14: { start: '19:15', end: '20:00' },
    15: { start: '20:00', end: '20:45' }
  };

  const TKB_METHOD_LABELS = {
    LT: 'Lý thuyết',
    HT1: 'Thực hành 1',
    HT2: 'Thực hành 2',
    TH: 'Thực hành',
    TT: 'Trực tuyến',
    ONLINE: 'Trực tuyến',
    DA: 'Đồ án',
    ĐA: 'Đồ án',
    KLTN: 'Khóa luận tốt nghiệp',
    TTTN: 'Thực tập tốt nghiệp',
    TG: 'Trợ giảng',
    CD: 'Chuyên đề',
    CĐ: 'Chuyên đề',
    NK: 'Ngoại khóa',
    BT: 'Bài tập'
  };

  const CANCELLED_STATUSES = new Set(['nghi', 'cancelled', 'canceled', 'off', 'holiday']);
  const DAY_SHORT_VI = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const DAY_FULL_VI = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ Nhật'];

  const normalizeText = (str) =>
    String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/\s+/g, ' ')
      .trim();

  const cleanText = (str) => String(str || '').replace(/[\s\u00A0]+/g, ' ').trim();
  const cleanCode = (str) => {
    if (typeof str !== 'string' && typeof str !== 'number') return '';
    return String(str).replace(/[\s\u00A0]+/g, '').trim();
  };

  const parseLocalYmd = (ymd) => {
    const match = String(ymd || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return null;
    const y = Number.parseInt(match[1], 10);
    const m = Number.parseInt(match[2], 10);
    const d = Number.parseInt(match[3], 10);
    if (Number.isNaN(y) || Number.isNaN(m) || Number.isNaN(d)) return null;
    return new Date(y, m - 1, d);
  };

  const toLocalYmd = (date) => {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  };

  const addDaysYmd = (ymd, deltaDays) => {
    const dt = parseLocalYmd(ymd);
    if (!dt) return ymd;
    dt.setDate(dt.getDate() + deltaDays);
    return toLocalYmd(dt);
  };

  const getWeekStartYmd = (date = new Date()) => {
    const local = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const day = local.getDay();
    const diffToMonday = day === 0 ? -6 : 1 - day;
    local.setDate(local.getDate() + diffToMonday);
    return toLocalYmd(local);
  };

  const formatDdMm = (ymd) => {
    const dt = parseLocalYmd(ymd);
    if (!dt) return ymd || '';
    return `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}`;
  };

  const formatDdMmYyyy = (ymd) => {
    const dt = parseLocalYmd(ymd);
    if (!dt) return ymd || '';
    return `${formatDdMm(ymd)}/${dt.getFullYear()}`;
  };

  const timeToMinutes = (hhmm) => {
    const match = String(hhmm || '').match(/^(\d{1,2}):(\d{2})/);
    if (!match) return null;
    return Number.parseInt(match[1], 10) * 60 + Number.parseInt(match[2], 10);
  };

  const minutesToTime = (mins) => {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  };

  const buildGridTimeScale = (hasEvening) => {
    const maxPeriod = hasEvening ? 15 : 10;
    const anchors = [];
    const breakBands = [];
    let currentY = 0;

    for (let p = 1; p <= maxPeriod; p += 1) {
      const info = TKB_PERIOD_TIMES[p];
      if (!info) continue;
      const startMin = timeToMinutes(info.start);
      const endMin = timeToMinutes(info.end);
      if (startMin === null || endMin === null) continue;

      if (anchors.length === 0) {
        anchors.push({ min: startMin, y: currentY, label: info.start });
      } else {
        const prev = anchors[anchors.length - 1];
        if (startMin > prev.min) {
          const gapMin = startMin - prev.min;
          const breakH = gapMin >= 45 ? TKB_LUNCH_BREAK_HEIGHT : TKB_SHORT_BREAK_HEIGHT;
          breakBands.push({ top: currentY, height: breakH });
          currentY += breakH;
          anchors.push({ min: startMin, y: currentY, label: info.start });
        }
      }

      currentY += TKB_PERIOD_ROW_HEIGHT;
      anchors.push({ min: endMin, y: currentY, label: info.end });
    }

    return {
      anchors,
      breakBands,
      totalHeight: currentY,
      startMin: anchors[0]?.min ?? 450,
      endMin: anchors[anchors.length - 1]?.min ?? 1020
    };
  };

  const minutesToGridY = (mins, scale) => {
    const { anchors } = scale;
    if (!anchors || anchors.length === 0) return 0;
    const defaultRate = TKB_PERIOD_ROW_HEIGHT / 45;

    if (mins <= anchors[0].min) {
      return anchors[0].y - (anchors[0].min - mins) * defaultRate;
    }
    const last = anchors[anchors.length - 1];
    if (mins >= last.min) {
      return last.y + (mins - last.min) * defaultRate;
    }

    for (let i = 0; i < anchors.length - 1; i += 1) {
      const a = anchors[i];
      const b = anchors[i + 1];
      if (mins >= a.min && mins <= b.min) {
        if (b.min === a.min) return a.y;
        const ratio = (mins - a.min) / (b.min - a.min);
        return a.y + ratio * (b.y - a.y);
      }
    }
    return last.y;
  };

  const formatLecturerShort = (raw) => {
    const cleaned = cleanText(raw);
    if (!cleaned) return '';
    return cleaned.replace(/^(?:(?:PGS|GS)\.?\s*)?(?:TS|ThS|CN|KS|GV)\.?\s+/i, '').trim() || cleaned;
  };

  const formatMethodLabel = (code) => {
    const norm = cleanCode(code).toUpperCase();
    if (!norm) return '';
    return TKB_METHOD_LABELS[norm] || norm;
  };

  const isMakeupTiet = (tiet) => {
    if (!tiet || typeof tiet !== 'object') return false;
    if (tiet.hocBu === true || tiet.isHocBu === true || tiet.hocBu === 1 || tiet.isHocBu === 1) {
      return true;
    }
    return [tiet.loai, tiet.loaiLich, tiet.trangThai, tiet.ghiChu].some((val) => {
      const norm = normalizeText(val);
      return norm === 'hoc_bu' || norm === 'hoc bu' || norm.includes('hoc bu') || norm.includes('hoc_bu');
    });
  };

  const isCancelledTiet = (tiet) => {
    const status = normalizeText(tiet?.trangThai || '');
    return Boolean(status && CANCELLED_STATUSES.has(status));
  };

  const extractSubjectBase = (code, subjectCode) => {
    const raw = cleanCode(code).toUpperCase();
    if (raw) {
      const base = raw.split('.')[0].split('-')[0];
      if (base) return base;
    }
    const explicit = cleanCode(subjectCode).toUpperCase();
    if (explicit) {
      const base = explicit.split('.')[0].split('-')[0];
      if (base) return base;
    }
    return raw || 'DEFAULT';
  };

  // Subject color palette (config: config/subject-colors.json)
  const DEFAULT_PALETTE_SIZE = 6;
  const MAX_MINI_CAL_DOTS = 6;

  const SUBJECT_COLOR_SOURCE = (() => {
    const raw = window.__UIT_SUBJECT_COLORS__;
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  })();

  const normalizeHexColor = (value) => {
    const raw = String(value || '').trim();
    if (/^#[0-9a-f]{3}$/i.test(raw)) {
      return `#${raw.slice(1).split('').map((ch) => ch + ch).join('')}`.toLowerCase();
    }
    return /^#[0-9a-f]{6}$/i.test(raw) ? raw.toLowerCase() : '';
  };

  const pickContrastTextColor = (hex) => {
    const color = normalizeHexColor(hex);
    if (!color) return '#ffffff';
    const r = Number.parseInt(color.slice(1, 3), 16);
    const g = Number.parseInt(color.slice(3, 5), 16);
    const b = Number.parseInt(color.slice(5, 7), 16);
    const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return luminance > 0.6 ? '#111111' : '#ffffff';
  };

  const normalizePaletteVariant = (rawVariant) => {
    const variant = typeof rawVariant === 'string' ? { bg: rawVariant } : rawVariant;
    if (!variant || typeof variant !== 'object') return null;
    const bg = normalizeHexColor(variant.bg || variant.background || variant.base);
    if (!bg) return null;
    return {
      bg,
      border: normalizeHexColor(variant.border) || bg,
      accent: normalizeHexColor(variant.accent || variant.dot || variant.highlight) || bg,
      text: normalizeHexColor(variant.text || variant.foreground) || pickContrastTextColor(bg)
    };
  };

  const normalizePaletteEntry = (rawEntry, idx) => {
    if (!rawEntry) return null;
    const raw = typeof rawEntry === 'string' ? { light: rawEntry, dark: rawEntry } : rawEntry;
    if (!raw || typeof raw !== 'object') return null;
    const light = normalizePaletteVariant(raw.light || raw.default || raw);
    const dark = normalizePaletteVariant(raw.dark || raw.light || raw.default || raw);
    if (!light && !dark) return null;
    const id = cleanCode(raw.id || raw.name || `pal-${idx}`).toLowerCase() || `pal-${idx}`;
    return { id, light: light || dark, dark: dark || light };
  };

  const buildConfiguredPalette = () => {
    const entries = Array.isArray(SUBJECT_COLOR_SOURCE.palette) ? SUBJECT_COLOR_SOURCE.palette : [];
    const palette = [];
    entries.forEach((entry, idx) => {
      const normalized = normalizePaletteEntry(entry, idx);
      if (normalized) palette.push(normalized);
    });
    return palette;
  };

  const subjectPalette = buildConfiguredPalette();
  const subjectPaletteIdIndex = new Map(subjectPalette.map((entry, idx) => [entry.id, idx]));
  const getPaletteSignature = (entry) => [
    entry.light.bg, entry.light.border, entry.light.accent, entry.light.text,
    entry.dark.bg, entry.dark.border, entry.dark.accent, entry.dark.text
  ].join('|');
  const subjectPaletteSignatureIndex = new Map(subjectPalette.map((entry, idx) => [getPaletteSignature(entry), idx]));
  const subjectColorOverrides = new Map();

  const registerCustomPaletteEntry = (entry) => {
    const signature = getPaletteSignature(entry);
    if (subjectPaletteSignatureIndex.has(signature)) {
      return subjectPaletteSignatureIndex.get(signature);
    }
    subjectPalette.push(entry);
    const idx = subjectPalette.length - 1;
    subjectPaletteIdIndex.set(entry.id, idx);
    subjectPaletteSignatureIndex.set(signature, idx);
    return idx;
  };

  const paletteIndexFromValue = (value) => {
    if (typeof value === 'number' && Number.isFinite(value)) {
      if (subjectPalette.length === 0) return Math.abs(Math.trunc(value)) % DEFAULT_PALETTE_SIZE;
      return ((Math.trunc(value) % subjectPalette.length) + subjectPalette.length) % subjectPalette.length;
    }

    if (typeof value === 'string') {
      const raw = value.trim();
      if (!raw) return null;
      if (/^\d+$/.test(raw)) return paletteIndexFromValue(Number.parseInt(raw, 10));
      const byId = subjectPaletteIdIndex.get(raw.toLowerCase());
      if (byId !== undefined) return byId;

      const customEntry = normalizePaletteEntry({ id: `custom-${subjectPalette.length}`, light: raw, dark: raw }, subjectPalette.length);
      if (customEntry) return registerCustomPaletteEntry(customEntry);
    }

    if (value && typeof value === 'object') {
      const customEntry = normalizePaletteEntry({ id: `custom-${subjectPalette.length}`, ...value }, subjectPalette.length);
      if (customEntry) return registerCustomPaletteEntry(customEntry);
    }

    return null;
  };

  const loadSubjectColorOverrides = () => {
    const subjects = SUBJECT_COLOR_SOURCE.subjects;
    if (!subjects || typeof subjects !== 'object' || Array.isArray(subjects)) return;
    Object.entries(subjects).forEach(([rawCode, rawValue]) => {
      const key = extractSubjectBase(rawCode, rawCode);
      const palIdx = paletteIndexFromValue(rawValue);
      if (key && palIdx !== null) subjectColorOverrides.set(key, palIdx);
    });
  };
  loadSubjectColorOverrides();

  const applySubjectPaletteStyles = () => {
    if (typeof document === 'undefined' || !document.documentElement) return;
    const styleId = 'cd-tkb-subject-color-css';
    let styleEl = document.getElementById(styleId);
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = styleId;
      document.documentElement.appendChild(styleEl);
    }

    if (subjectPalette.length === 0) {
      styleEl.textContent = '';
      return;
    }

    const darkVars = [];
    const lightVars = [];
    const rules = [];
    subjectPalette.forEach((entry, idx) => {
      darkVars.push(`--cd-tkb-pal-${idx}-bg:${entry.dark.bg};--cd-tkb-pal-${idx}-border:${entry.dark.border};--cd-tkb-pal-${idx}-accent:${entry.dark.accent};--cd-tkb-pal-${idx}-text:${entry.dark.text};`);
      lightVars.push(`--cd-tkb-pal-${idx}-bg:${entry.light.bg};--cd-tkb-pal-${idx}-border:${entry.light.border};--cd-tkb-pal-${idx}-accent:${entry.light.accent};--cd-tkb-pal-${idx}-text:${entry.light.text};`);
      rules.push(`.cd-tkb-event-card[data-pal="${idx}"]{--cd-tkb-ev-bg:var(--cd-tkb-pal-${idx}-bg);--cd-tkb-ev-border:var(--cd-tkb-pal-${idx}-border);--cd-tkb-ev-accent:var(--cd-tkb-pal-${idx}-accent);--cd-tkb-ev-text:var(--cd-tkb-pal-${idx}-text);}`);
      rules.push(`.cd-tkb-mini-dot[data-pal="${idx}"],.cd-tkb-subject-dot[data-pal="${idx}"]{background-color:var(--cd-tkb-pal-${idx}-accent);}`);
    });

    styleEl.textContent = [
      `:root,[data-theme="dark"]{${darkVars.join('')}}`,
      `[data-theme="light"]{${lightVars.join('')}}`,
      ...rules
    ].join('\n');

    // Keep the generated palette after any theme-pack stylesheet.
    if (styleEl.parentElement !== document.documentElement || document.documentElement.lastElementChild !== styleEl) {
      document.documentElement.appendChild(styleEl);
    }
  };
  applySubjectPaletteStyles();

  // Module state
  const weekCache = new Map();
  const weekInFlight = new Map();
  const dangKyCache = new Map();
  const dangKyInFlight = new Map();
  const syllabusUrlByClass = new Map();
  const yearIdByNamHoc = new Map();
  // Bump when the persisted dang-ky cache format or semester attribution changes.
  const DANG_KY_CACHE_VERSION = 2;

  let activeTab = 'lich-tuan'; // 'lich-tuan' | 'dang-ky'
  let activeSemester = null;   // { hocKy, namHoc, yearId }
  let availableYears = [];
  let currentWeekStart = getWeekStartYmd(new Date());
  let selectedDate = toLocalYmd(new Date());
  let miniCalMonth = { year: new Date().getFullYear(), month: new Date().getMonth() };
  let activeSubjectFilter = ''; // subjectCode or classCode
  let activeWeekPayload = null;
  let activeDangKyRows = [];
  let dangKyRowsSemesterKey = '';
  let isWeekLoading = false;
  let isDangKyLoading = false;
  let weekLoadError = '';
  let subjectPaletteMap = new Map();
  let renderSeq = 0;
  let statusTickerId = null;
  let asideVisibleState = null;
  let asideElRef = null;
  let asideHideTimer = null;

  const getSemesterKey = (sem = activeSemester) =>
    `${sem?.hocKy || '1'}|${sem?.namHoc || ''}|${sem?.yearId || ''}`;

  const getWeekKey = (sem, startDate) => `${getSemesterKey(sem)}|${startDate}`;

  const deriveDefaultSemesterParams = (now = new Date()) => {
    const year = now.getFullYear();
    const month = now.getMonth() + 1;
    const namHoc = month === 1 ? year - 1 : year;
    const hocKy = month >= 9 || month === 1 ? 1 : month <= 6 ? 2 : 3;
    const yearId = namHoc - 1979;
    return { hocKy: String(hocKy), namHoc: String(namHoc), yearId: String(yearId) };
  };

  const extractYearMappingsFromFlight = () => {
    if (!Array.isArray(window.__next_f)) return;
    const text = window.__next_f
      .map((entry) => (Array.isArray(entry) && typeof entry[1] === 'string' ? entry[1] : ''))
      .join('\n');
    if (!text) return;

    const regex = /"yearId"\s*:\s*(\d+)[^}]{0,120}"namHoc"\s*:\s*(\d{4})|"namHoc"\s*:\s*(\d{4})[^}]{0,120}"yearId"\s*:\s*(\d+)/g;
    let m;
    while ((m = regex.exec(text)) !== null) {
      const yearId = m[1] || m[4];
      const namHoc = m[2] || m[3];
      if (namHoc && yearId) yearIdByNamHoc.set(String(namHoc), String(yearId));
    }
  };

  const resolveYearId = (namHoc) => {
    const key = String(namHoc || '');
    if (yearIdByNamHoc.has(key)) return yearIdByNamHoc.get(key);
    const num = Number.parseInt(key, 10);
    return Number.isFinite(num) ? String(num - 1979) : '47';
  };

  const readNativeSemesterAndYears = () => {
    const hkSelect = document.querySelector('main#main-content select[aria-label="Chọn học kỳ"]');
    const yrSelect = document.querySelector('main#main-content select[aria-label="Chọn năm học"]');

    const years = [];
    if (yrSelect) {
      Array.from(yrSelect.options).forEach((opt) => {
        if (!opt.value) return;
        years.push({ value: String(opt.value), label: cleanText(opt.textContent) || `${opt.value}-${Number(opt.value) + 1}` });
      });
    }

    const hocKy = hkSelect?.value ? String(hkSelect.value) : '';
    const namHoc = yrSelect?.value ? String(yrSelect.value) : '';
    return { hocKy, namHoc, years };
  };

  const resolveInitialSemester = () => {
    extractYearMappingsFromFlight();
    const nativeInfo = readNativeSemesterAndYears();
    const def = deriveDefaultSemesterParams(new Date());

    let stored = null;
    try {
      stored = JSON.parse(localStorage.getItem('uit_tkb_semester_params'));
    } catch {}

    const candidate = window.__uitTkbSemesterParams || stored || {};
    const hocKy = nativeInfo.hocKy || (candidate.hocKy ? String(candidate.hocKy) : def.hocKy);
    const namHoc = nativeInfo.namHoc || (candidate.namHoc ? String(candidate.namHoc) : def.namHoc);
    const yearId = (namHoc === String(candidate.namHoc) && candidate.yearId)
      ? String(candidate.yearId)
      : resolveYearId(namHoc);

    if (nativeInfo.years.length > 0) {
      availableYears = nativeInfo.years;
    } else if (availableYears.length === 0) {
      const baseYr = Number.parseInt(namHoc, 10) || Number.parseInt(def.namHoc, 10);
      availableYears = [
        { value: String(baseYr), label: `${baseYr}-${baseYr + 1}` },
        { value: String(baseYr - 1), label: `${baseYr - 1}-${baseYr}` }
      ];
    }

    return { hocKy, namHoc, yearId };
  };

  const syncNativeSemesterFilter = (sem) => {
    try {
      const hkSelect = document.querySelector('main#main-content select[aria-label="Chọn học kỳ"]');
      const yrSelect = document.querySelector('main#main-content select[aria-label="Chọn năm học"]');
      const setNativeSelect = (sel, val) => {
        if (!sel || !val || sel.value === String(val)) return false;
        const hasOpt = Array.from(sel.options).some((o) => o.value === String(val));
        if (!hasOpt) return false;
        const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
        if (setter) setter.call(sel, String(val));
        else sel.value = String(val);
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      };

      const changedHk = setNativeSelect(hkSelect, sem.hocKy);
      const changedYr = setNativeSelect(yrSelect, sem.namHoc);
      if (changedHk || changedYr) {
        const applyBtn = Array.from(document.querySelectorAll('main#main-content button')).find(
          (b) => normalizeText(b.textContent) === 'ap dung'
        );
        if (applyBtn) {
          setTimeout(() => applyBtn.click(), 10);
        }
      }
    } catch {}
  };

  // Build lookup map from activeDangKyRows by class code
  const getDangKyByClassCode = () => {
    const map = new Map();
    activeDangKyRows.forEach((r) => {
      if (r.code) map.set(r.code, r);
    });
    return map;
  };

  // Registered classes with status "draft" stay in the data set so their weekly
  // tiets can be recognised, but they are hidden from every TKB surface.
  const isDraftDangKyRow = (row) => normalizeText(row?.status) === 'draft';
  const isDraftTiet = (tiet) => normalizeText(tiet?.trangThai) === 'draft' || normalizeText(tiet?.status) === 'draft';
  const getVisibleDangKyRows = () => {
    if (!activeSemester || dangKyRowsSemesterKey !== getSemesterKey(activeSemester)) return [];
    return activeDangKyRows.filter((row) => !isDraftDangKyRow(row));
  };

  const resolveSubjectColorKey = (code, subjectCode, dkhpMap = null) => {
    const cleanClass = cleanCode(code);
    if (cleanClass && dkhpMap && dkhpMap.has(cleanClass)) {
      const row = dkhpMap.get(cleanClass);
      return extractSubjectBase(row.code, row.subjectCode);
    }
    return extractSubjectBase(cleanClass, subjectCode);
  };

  const getSubjectPaletteSize = () => Math.max(DEFAULT_PALETTE_SIZE, subjectPalette.length);

  const findAvailablePaletteIndex = (used) => {
    const size = getSubjectPaletteSize();
    for (let i = 0; i < size; i += 1) {
      if (!used.has(i)) return i;
    }
    return used.size % size;
  };

  const getPaletteIndexForKey = (key) => {
    const normKey = extractSubjectBase(key, key);
    if (subjectPaletteMap.has(normKey)) return subjectPaletteMap.get(normKey);
    if (subjectColorOverrides.has(normKey)) {
      const overrideIdx = subjectColorOverrides.get(normKey);
      subjectPaletteMap.set(normKey, overrideIdx);
      return overrideIdx;
    }

    const used = new Set(subjectColorOverrides.values());
    subjectPaletteMap.forEach((idx) => used.add(idx));
    const palIdx = findAvailablePaletteIndex(used);
    subjectPaletteMap.set(normKey, palIdx);
    return palIdx;
  };

  const rebuildSubjectPalette = () => {
    const dkhpMap = getDangKyByClassCode();
    const keys = new Set();
    const addKey = (code, subjectCode) => {
      keys.add(resolveSubjectColorKey(code, subjectCode, dkhpMap));
    };

    // Draft classes still reserve their palette slot so hiding them does not
    // re-shuffle the colors of the subjects that remain visible.
    activeDangKyRows.forEach((row) => addKey(row.code, row.subjectCode));

    const semesterPrefix = `${getSemesterKey(activeSemester)}|`;
    weekCache.forEach((payload, cacheKey) => {
      if (!cacheKey.startsWith(semesterPrefix)) return;
      const tiets = Array.isArray(payload?.tiets) ? payload.tiets : [];
      tiets.forEach((tiet) => {
        if (!tiet || isCancelledTiet(tiet)) return;
        addKey(tiet.maLop, tiet.maMonHoc);
      });
    });

    const sortedKeys = Array.from(keys).sort();
    const nextMap = new Map();
    const used = new Set();

    // Reserve explicitly configured subject colors first
    sortedKeys.forEach((key) => {
      const overrideIdx = subjectColorOverrides.get(key);
      if (overrideIdx === undefined) return;
      nextMap.set(key, overrideIdx);
      used.add(overrideIdx);
    });

    // Auto-assign the remaining subjects to unused palette slots
    const size = getSubjectPaletteSize();
    let overflowIdx = 0;
    sortedKeys.forEach((key) => {
      if (nextMap.has(key)) return;
      let palIdx = -1;
      for (let i = 0; i < size; i += 1) {
        if (!used.has(i)) {
          palIdx = i;
          break;
        }
      }
      if (palIdx === -1) {
        palIdx = overflowIdx % size;
        overflowIdx += 1;
      }
      nextMap.set(key, palIdx);
      used.add(palIdx);
    });

    subjectPaletteMap = nextMap;
  };

  const getPaletteIndex = (code, subjectCode, dkhpMap = null) =>
    getPaletteIndexForKey(resolveSubjectColorKey(code, subjectCode, dkhpMap));

  // Parse /api/sinh-vien/tkb/dang-ky rows + enrich from native DOM table if available
  const extractNativeDkhpTableMap = () => {
    const map = new Map();
    const rows = document.querySelectorAll('main#main-content [role="tabpanel"][id$="-content-dang-ky"] table tbody tr');
    rows.forEach((tr) => {
      const cells = Array.from(tr.querySelectorAll('td'));
      if (cells.length < 7) return;
      const code = cleanCode(cells[1]?.querySelector('.font-mono')?.textContent || '');
      if (!code) return;
      const tc = cleanText(cells[2]?.textContent);
      const htgd = cleanText(cells[3]?.textContent);
      const scheduleCell = cells[4];
      const lecturer = cleanText(cells[5]?.textContent);
      const siSo = cleanText(cells[6]?.textContent);
      const syllabusLink = tr.querySelector('a[aria-label="Tải đề cương môn học"], a[download]')?.getAttribute('href') || '';
      if (syllabusLink) syllabusUrlByClass.set(code, syllabusLink);

      map.set(code, {
        code,
        tc,
        htgd,
        scheduleText: cleanText(scheduleCell?.textContent),
        lecturer,
        siSo,
        syllabusUrl: syllabusLink
      });
    });
    return map;
  };

  const extractNativeSyllabusLinks = () => {
    document.querySelectorAll('main#main-content a[aria-label="Tải đề cương môn học"], main#main-content a[download]').forEach((a) => {
      const href = a.getAttribute('href');
      if (!href) return;
      const container = a.closest('[style*="grid-area"], tr, div');
      const codeMatch = container?.textContent?.match(/\b[A-Z]{2,6}\d{2,4}(?:\.[A-Z0-9]+)+/i);
      if (codeMatch) {
        syllabusUrlByClass.set(cleanCode(codeMatch[0]), href);
      }
    });
  };

  const normalizeDangKyRow = (raw, nativeMap) => {
    if (!raw || typeof raw !== 'object') return null;
    const code = cleanCode(raw.code || raw.maLop || raw.classCode || '');
    const subjectCode = cleanCode(raw.subjectCode || raw.maMonHoc || (code ? code.split('.')[0] : ''));
    const subjectName = cleanText(raw.subjectName || raw.tenMonHoc || raw.name || code || subjectCode || 'Môn học');
    const methodCode = cleanCode(raw.methodCode || raw.hinhThuc || raw.htgd || '').toUpperCase();
    const lecturer = cleanText(raw.lecturer || raw.tenGiangVien || raw.giangVien || '');
    const startDate = String(raw.startDate || raw.ngayBatDau || '').slice(0, 10);
    const endDate = String(raw.endDate || raw.ngayKetThuc || '').slice(0, 10);
    const weekly2 = Number(raw.weekly2 ?? raw.chuKy ?? (raw.cachTuan ? 2 : 1)) || 1;
    const status = cleanText(raw.status || raw.trangThai || '');
    const subjectId = String(raw.subjectId ?? raw.subjectID ?? raw.subject_id ?? raw.id ?? '').trim();
    const rawHasSyllabus = raw.hasSyllabus ?? raw.has_syllabus;
    const hasSyllabus = rawHasSyllabus === true || rawHasSyllabus === false
      ? rawHasSyllabus
      : (rawHasSyllabus === 1 || rawHasSyllabus === 0 ? Boolean(rawHasSyllabus) : null);

    const rawCredits = raw.credits ?? raw.credit ?? raw.soTinChi ?? raw.tc ?? raw.soTc ?? null;
    let credits = rawCredits !== null && rawCredits !== undefined && rawCredits !== '' ? Number(rawCredits) : null;
    if (Number.isNaN(credits)) credits = null;

    let siSo = cleanText(raw.siSo || raw.classSize || '');
    if (!siSo) {
      const enrolled = raw.enrolled ?? raw.registered ?? raw.soLuongDaDangKy ?? raw.slDaDangKy ?? raw.soSv ?? raw.currentSize;
      const cap = raw.capacity ?? raw.maxSize ?? raw.maxStudents ?? raw.siSoToiDa ?? raw.slToiDa ?? raw.max;
      if (enrolled !== undefined && enrolled !== null && cap !== undefined && cap !== null) {
        siSo = `${enrolled}/${cap}`;
      }
    }

    const slots = Array.isArray(raw.slots)
      ? raw.slots.map((s) => ({
          thu: Number(s?.thu),
          tietBatDau: Number(s?.tietBatDau ?? s?.startPeriod ?? 0),
          tietKetThuc: Number(s?.tietKetThuc ?? s?.endPeriod ?? s?.tietBatDau ?? 0),
          room: cleanText(s?.room || s?.phong || '')
        })).filter((s) => Number.isFinite(s.thu))
      : [];

    const syllabusUrlFromId = subjectId
      ? `https://portal.uit.edu.vn/api/sv/tkb/syllabus/${encodeURIComponent(subjectId)}`
      : '';
    const syllabusUrl = hasSyllabus === false
      ? ''
      : String(syllabusUrlFromId || raw.syllabusUrl || raw.deCuongUrl || raw.urlDeCuong || syllabusUrlByClass.get(code) || '');
    if (syllabusUrl && code) syllabusUrlByClass.set(code, syllabusUrl);

    const nativeExtra = nativeMap?.get(code);
    if (nativeExtra) {
      if (credits === null && nativeExtra.tc) {
        const parsedTc = Number.parseFloat(nativeExtra.tc);
        if (!Number.isNaN(parsedTc)) credits = parsedTc;
      }
      if (!siSo && nativeExtra.siSo) siSo = nativeExtra.siSo;
    }

    return {
      code,
      subjectCode,
      subjectName,
      credits,
      methodCode: methodCode || nativeExtra?.htgd || '',
      lecturer: lecturer || nativeExtra?.lecturer || '',
      startDate,
      endDate,
      weekly2,
      status,
      slots,
      siSo,
      subjectId,
      hasSyllabus,
      syllabusUrl
    };
  };

  const parseNativeDkhpRowsFallback = () => {
    const rows = [];
    const trs = document.querySelectorAll('main#main-content [role="tabpanel"][id$="-content-dang-ky"] table tbody tr');
    trs.forEach((tr) => {
      const cells = Array.from(tr.querySelectorAll('td'));
      if (cells.length < 7) return;
      const code = cleanCode(cells[1]?.querySelector('.font-mono')?.textContent || '');
      if (!code) return;

      const subDiv = cells[1]?.querySelectorAll('div')?.[1];
      const subjectCode = cleanCode(subDiv?.querySelector('.font-mono')?.textContent || code.split('.')[0] || '');
      let subjectName = cleanText(subDiv?.textContent || '');
      if (subjectCode && subjectName.startsWith(subjectCode)) {
        subjectName = cleanText(subjectName.slice(subjectCode.length));
      }

      const tcNum = Number.parseFloat(cleanText(cells[2]?.textContent));
      const credits = Number.isNaN(tcNum) ? null : tcNum;
      const methodCode = cleanCode(cells[3]?.textContent).toUpperCase();
      const lecturer = cleanText(cells[5]?.textContent);
      const siSo = cleanText(cells[6]?.textContent);
      const syllabusUrl = tr.querySelector('a[aria-label="Tải đề cương môn học"], a[download]')?.getAttribute('href') || '';

      const schedCell = cells[4];
      const schedText = cleanText(schedCell?.textContent || '');
      const weekly2 = normalizeText(schedText).includes('cach tuan') ? 2 : 1;

      const dateMatch = schedText.match(/(\d{2})\/(\d{2})\/(\d{4})\s*(?:-|–|\u2014)\s*(\d{2})\/(\d{2})\/(\d{4})/);
      const startDate = dateMatch ? `${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}` : '';
      const endDate = dateMatch ? `${dateMatch[6]}-${dateMatch[5]}-${dateMatch[4]}` : '';

      const slots = [];
      schedCell?.querySelectorAll('.space-y-0\\.5 > div, div:first-child > div').forEach((lineEl) => {
        const line = cleanText(lineEl.textContent);
        const m = line.match(/Thứ\s*(\d)\s*,\s*tiết\s*(\d+)(?:\s*(?:-|–)\s*(\d+))?(?:\s*,\s*(.+))?/i);
        if (m) {
          slots.push({
            thu: Number.parseInt(m[1], 10),
            tietBatDau: Number.parseInt(m[2], 10),
            tietKetThuc: Number.parseInt(m[3] || m[2], 10),
            room: cleanText(m[4] || '')
          });
        }
      });

      rows.push({
        code,
        subjectCode,
        subjectName: subjectName || code,
        credits,
        methodCode,
        lecturer,
        startDate,
        endDate,
        weekly2,
        status: 'active',
        slots,
        siSo,
        subjectId: '',
        hasSyllabus: syllabusUrl ? true : null,
        syllabusUrl
      });
    });
    return rows;
  };

  const extractDangKyArray = (data) => {
    if (Array.isArray(data)) return data;
    if (!data || typeof data !== 'object') return [];
    const candidates = [data.rows, data.data, data.items, data.dangKy, data.lopHocPhans, data.result];
    for (const c of candidates) {
      if (Array.isArray(c)) return c;
    }
    for (const val of Object.values(data)) {
      if (Array.isArray(val)) return val;
    }
    return [];
  };

  const triggerNativeDkhpTabFetch = () => {
    const nativeTabs = Array.from(document.querySelectorAll('main#main-content [role="tab"]'));
    const dkhpTab = nativeTabs.find((t) => {
      const norm = normalizeText(t.textContent);
      return norm.includes('dkhp') || norm.includes('dang ky');
    });
    if (dkhpTab && dkhpTab.getAttribute('data-state') !== 'active' && dkhpTab.getAttribute('aria-selected') !== 'true') {
      dkhpTab.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, view: window }));
      dkhpTab.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
      dkhpTab.click();
    }
  };

  const fetchDangKyForSemester = async (sem, force = false) => {
    const key = getSemesterKey(sem);
    if (!force && dangKyCache.has(key)) return dangKyCache.get(key);
    if (!force && dangKyInFlight.has(key)) return dangKyInFlight.get(key);

    const requestedHocKy = String(sem?.hocKy || '').trim();
    const requestedNamHoc = String(sem?.namHoc || '').trim();
    const requestedYearId = String(sem?.yearId || '').trim();
    const hasExplicitSemester = Boolean(requestedHocKy || requestedNamHoc || requestedYearId);

    const readResponseSemester = (json) => {
      if (!json || typeof json !== 'object') return null;
      const hocKy = json.hocKy !== null && json.hocKy !== undefined ? String(json.hocKy).trim() : '';
      const namHoc = json.namHoc !== null && json.namHoc !== undefined ? String(json.namHoc).trim() : '';
      const yearId = json.yearId !== null && json.yearId !== undefined ? String(json.yearId).trim() : '';
      if (!hocKy && !namHoc && !yearId) return null;
      return { hocKy, namHoc, yearId };
    };

    const metaMatchesRequestedSemester = (meta) => {
      if (!meta) return false;
      if (meta.hocKy && requestedHocKy && meta.hocKy !== requestedHocKy) return false;
      if (meta.yearId && requestedYearId) {
        if (meta.yearId !== requestedYearId) return false;
      } else if (meta.namHoc && requestedNamHoc && meta.namHoc !== requestedNamHoc) {
        return false;
      }
      return true;
    };

    const task = (async () => {
      const requestRows = async ({ scoped }) => {
        const u = new URL('https://portal.uit.edu.vn/api/sinh-vien/tkb/dang-ky');
        if (scoped && requestedHocKy) u.searchParams.set('hocKy', requestedHocKy);
        if (scoped && requestedYearId) u.searchParams.set('yearId', requestedYearId);
        else if (scoped && requestedNamHoc) u.searchParams.set('namHoc', requestedNamHoc);
        const res = await fetch(u.toString(), {
          method: 'GET',
          credentials: 'include',
          headers: { Accept: 'application/json' }
        });
        if (!res.ok) return null;
        let json = null;
        try {
          json = await res.json();
        } catch {}
        return { rows: extractDangKyArray(json), meta: readResponseSemester(json) };
      };

      const acceptRows = (result, { requireMeta }) => {
        if (!result) return null;
        if (result.meta && !metaMatchesRequestedSemester(result.meta)) return null;
        if (requireMeta && !result.meta) return null;
        return result.rows;
      };

      let rawRows = null;
      if (hasExplicitSemester) {
        // The native client scopes this request with hocKy + yearId, so a scoped
        // response is authoritative even when it carries no semester metadata.
        rawRows = acceptRows(await requestRows({ scoped: true }), { requireMeta: false });
      }
      if (!rawRows || rawRows.length === 0) {
        // A bare response may describe the portal's default semester instead of the
        // requested one; only trust it when its metadata names that semester.
        const bareRows = acceptRows(await requestRows({ scoped: false }), { requireMeta: true });
        if (bareRows && bareRows.length > 0) rawRows = bareRows;
      }

      const nativeMap = extractNativeDkhpTableMap();
      const normalized = Array.isArray(rawRows)
        ? rawRows.map((r) => normalizeDangKyRow(r, nativeMap)).filter(Boolean)
        : [];

      if (normalized.length > 0) {
        dangKyCache.set(key, normalized);
        try {
          sessionStorage.setItem('uit_tkb_dang_ky_cache', JSON.stringify({ v: DANG_KY_CACHE_VERSION, key, rows: normalized }));
        } catch {}
      }

      return normalized;
    })().finally(() => {
      dangKyInFlight.delete(key);
    });

    dangKyInFlight.set(key, task);
    return task;
  };

  const fetchTkbWeek = async (sem, startDate, force = false) => {
    const key = getWeekKey(sem, startDate);
    if (!force && weekCache.has(key)) return weekCache.get(key);
    if (!force && weekInFlight.has(key)) return weekInFlight.get(key);

    const task = (async () => {
      const url = new URL('https://portal.uit.edu.vn/api/sinh-vien/tkb');
      url.searchParams.set('hocKy', String(sem.hocKy));
      url.searchParams.set('namHoc', String(sem.namHoc));
      url.searchParams.set('yearId', String(sem.yearId));
      url.searchParams.set('startDate', String(startDate));

      const res = await fetch(url.toString(), {
        method: 'GET',
        credentials: 'include',
        headers: { Accept: 'application/json' }
      });

      let data = null;
      try {
        data = await res.json();
      } catch {}

      if (!res.ok) {
        const err = new Error(data?.error || `HTTP ${res.status}`);
        err.code = data?.error || '';
        throw err;
      }

      if (!data || !Array.isArray(data.tiets)) {
        throw new Error('Dữ liệu thời khóa biểu không hợp lệ');
      }

      if (!data._requestedStartDate) data._requestedStartDate = startDate;
      weekCache.set(key, data);

      const todayWeek = getWeekStartYmd(new Date());
      if (startDate === todayWeek) {
        window.__uitTkbCache = data;
        window.__uitTkbSemesterParams = { ...sem, savedAt: Date.now() };
        try {
          localStorage.setItem('uit_tkb_semester_params', JSON.stringify(window.__uitTkbSemesterParams));
          sessionStorage.setItem('uit_tkb_cache', JSON.stringify(data));
        } catch {}
      }

      return data;
    })().finally(() => {
      weekInFlight.delete(key);
    });

    weekInFlight.set(key, task);
    return task;
  };

  // Convert week payload tiets into structured day events
  const getWeekHolidayMap = (payload, weekDays) => {
    const map = new Map();
    const holidays = Array.isArray(payload?.ngayLe) ? payload.ngayLe : [];
    const weekSet = new Set(weekDays);
    holidays.forEach((entry) => {
      if (typeof entry === 'string') {
        const ymd = entry.slice(0, 10);
        if (weekSet.has(ymd)) map.set(ymd, 'Nghỉ lễ');
      } else if (entry && typeof entry === 'object') {
        const ymd = String(entry.ngay || entry.date || entry.ngayLe || '').slice(0, 10);
        const label = cleanText(entry.ten || entry.tenNgayLe || entry.moTa || entry.lyDo || 'Nghỉ lễ');
        if (ymd && weekSet.has(ymd)) map.set(ymd, label);
      }
    });
    return map;
  };

  const buildWeekEvents = (payload, weekStart) => {
    const weekDays = Array.from({ length: 7 }, (_, i) => addDaysYmd(weekStart, i));
    const dayIndexByYmd = new Map(weekDays.map((ymd, i) => [ymd, i]));
    const tiets = Array.isArray(payload?.tiets) ? payload.tiets : [];
    const dkhpMap = getDangKyByClassCode();
    const seenIds = new Set();
    const events = [];

    tiets.forEach((tiet) => {
      if (!tiet || typeof tiet !== 'object') return;

      const id = String(tiet.id || '').trim();
      if (id) {
        if (seenIds.has(id)) return;
        seenIds.add(id);
      }

      let dayIdx = -1;
      const rawNgay = String(tiet.ngay || '').trim().slice(0, 10);
      if (rawNgay && dayIndexByYmd.has(rawNgay)) {
        dayIdx = dayIndexByYmd.get(rawNgay);
      } else {
        const thu = Number(tiet.thu);
        if (thu >= 2 && thu <= 7) dayIdx = thu - 2;
        else if (thu === 8 || thu === 1) dayIdx = 6;
      }
      if (dayIdx < 0 || dayIdx > 6) return;

      const dateYmd = weekDays[dayIdx];
      const startPeriod = Number(tiet.tietBatDau);
      const endPeriod = Number(tiet.tietKetThuc || startPeriod);
      if (!Number.isFinite(startPeriod) || startPeriod <= 0) return;

      const pStart = TKB_PERIOD_TIMES[startPeriod];
      const pEnd = TKB_PERIOD_TIMES[endPeriod] || pStart;
      const startTimeStr = cleanText(tiet.gioBatDau) || pStart?.start || '07:30';
      const endTimeStr = cleanText(tiet.gioKetThuc) || pEnd?.end || '09:00';
      const startMin = timeToMinutes(startTimeStr);
      let endMin = timeToMinutes(endTimeStr);
      if (startMin === null || endMin === null) return;
      if (endMin <= startMin) endMin = startMin + 45;

      const classCode = cleanCode(tiet.maLop || '');
      const dkhpRow = classCode ? dkhpMap.get(classCode) : null;
      if (isDraftDangKyRow(dkhpRow) || isDraftTiet(tiet)) return;
      const subjectCode = cleanCode(tiet.maMonHoc) || dkhpRow?.subjectCode || (classCode ? classCode.split('.')[0] : '');
      const subjectName = cleanText(tiet.tenMonHoc || dkhpRow?.subjectName || classCode || subjectCode || 'Môn học');
      const methodCode = cleanCode(tiet.hinhThuc || dkhpRow?.methodCode || '').toUpperCase();
      const room = cleanText(tiet.phong || '');
      const rawLecturer = cleanText(tiet.tenGiangVien || dkhpRow?.lecturer || '');
      const cancelled = isCancelledTiet(tiet);
      const makeup = isMakeupTiet(tiet);
      const note = cleanText(tiet.ghiChu || tiet.lyDo || '');
      const syllabusUrl = dkhpRow?.hasSyllabus === false
        ? ''
        : String(tiet.deCuongUrl || tiet.urlDeCuong || dkhpRow?.syllabusUrl || syllabusUrlByClass.get(classCode) || '');

      events.push({
        id: id || `${dateYmd}-${classCode}-${startPeriod}-${endPeriod}`,
        dayIdx,
        dateYmd,
        startPeriod,
        endPeriod,
        periodLabel: endPeriod > startPeriod ? `Tiết ${startPeriod}–${endPeriod}` : `Tiết ${startPeriod}`,
        startTimeStr,
        endTimeStr,
        timeRange: `${startTimeStr} – ${endTimeStr}`,
        startMin,
        endMin,
        subjectName,
        subjectCode,
        classCode,
        methodCode,
        methodLabel: formatMethodLabel(methodCode),
        room,
        rawLecturer,
        lecturerShort: formatLecturerShort(rawLecturer),
        cancelled,
        makeup,
        note,
        credits: dkhpRow?.credits ?? null,
        siSo: dkhpRow?.siSo || '',
        dateSpan: dkhpRow?.startDate && dkhpRow?.endDate
          ? `${formatDdMmYyyy(dkhpRow.startDate)} – ${formatDdMmYyyy(dkhpRow.endDate)}`
          : '',
        weekly2: dkhpRow?.weekly2 || 1,
        syllabusUrl,
        hasSyllabus: dkhpRow?.hasSyllabus ?? null,
        palIdx: getPaletteIndex(classCode, subjectCode, dkhpMap)
      });
    });

    events.sort((a, b) => {
      if (a.dayIdx !== b.dayIdx) return a.dayIdx - b.dayIdx;
      if (a.startMin !== b.startMin) return a.startMin - b.startMin;
      return a.endMin - b.endMin;
    });

    return events;
  };

  // Overlap packing per day column
  const layoutOverlappingDayEvents = (dayEvents) => {
    if (dayEvents.length === 0) return [];
    const sorted = [...dayEvents].sort((a, b) => (a.startMin - b.startMin) || (b.endMin - a.endMin));

    // Cluster connected overlapping intervals
    const clusters = [];
    let currentCluster = [];
    let clusterEnd = -1;

    sorted.forEach((ev) => {
      if (currentCluster.length === 0 || ev.startMin < clusterEnd) {
        currentCluster.push(ev);
        clusterEnd = Math.max(clusterEnd, ev.endMin);
      } else {
        clusters.push(currentCluster);
        currentCluster = [ev];
        clusterEnd = ev.endMin;
      }
    });
    if (currentCluster.length > 0) clusters.push(currentCluster);

    const laidOut = [];
    clusters.forEach((cluster) => {
      const colEnds = [];
      const placements = [];
      cluster.forEach((ev) => {
        let colIdx = colEnds.findIndex((endVal) => endVal <= ev.startMin);
        if (colIdx === -1) {
          colIdx = colEnds.length;
          colEnds.push(ev.endMin);
        } else {
          colEnds[colIdx] = ev.endMin;
        }
        placements.push({ ev, colIdx });
      });
      const colCount = Math.max(1, colEnds.length);
      placements.forEach(({ ev, colIdx }) => {
        laidOut.push({ ...ev, colIdx, colCount });
      });
    });

    return laidOut;
  };

  const evaluateLiveStatus = (ev, now = new Date()) => {
    if (ev.cancelled) return { status: 'cancelled', label: 'Nghỉ' };
    const todayYmd = toLocalYmd(now);
    if (ev.dateYmd < todayYmd) return { status: 'completed', label: 'Đã học' };
    if (ev.dateYmd > todayYmd) return { status: 'upcoming', label: 'Chưa học' };

    const nowMin = now.getHours() * 60 + now.getMinutes();
    if (nowMin < ev.startMin) return { status: 'upcoming', label: 'Chưa học' };
    if (nowMin < ev.endMin) return { status: 'ongoing', label: 'Đang diễn ra' };
    return { status: 'completed', label: 'Đã học' };
  };

  // Project expected dots onto mini calendar dates (one dot per class / lesson variant)
  const getDotsForDate = (dateYmd, dkhpMap = null) => {
    const weekStart = getWeekStartYmd(parseLocalYmd(dateYmd));
    const cachedWeek = weekCache.get(getWeekKey(activeSemester, weekStart));
    const classMap = dkhpMap || getDangKyByClassCode();
    const lessons = new Map();

    const addLesson = ({ classCode, colorKey, name, startMin }) => {
      const lessonKey = classCode || colorKey;
      if (!lessonKey) return;
      const existing = lessons.get(lessonKey);
      if (existing) {
        if (name && !existing.name) existing.name = name;
        if (Number.isFinite(startMin) && startMin < existing.startMin) existing.startMin = startMin;
        return;
      }
      lessons.set(lessonKey, {
        key: lessonKey,
        colorKey: colorKey || lessonKey,
        classCode: classCode || '',
        name: name || '',
        startMin: Number.isFinite(startMin) ? startMin : Number.MAX_SAFE_INTEGER
      });
    };

    if (cachedWeek && Array.isArray(cachedWeek.tiets)) {
      const holidayMap = getWeekHolidayMap(cachedWeek, [dateYmd]);
      if (holidayMap.has(dateYmd)) return [];
      const targetDt = parseLocalYmd(dateYmd);
      const jsDay = targetDt ? targetDt.getDay() : 1;
      const thuSet = jsDay === 0 ? new Set([8, 1]) : new Set([jsDay + 1]);

      cachedWeek.tiets.forEach((tiet) => {
        if (!tiet || isCancelledTiet(tiet)) return;
        const rawNgay = String(tiet.ngay || '').slice(0, 10);
        if (rawNgay) {
          if (rawNgay !== dateYmd) return;
        } else if (!thuSet.has(Number(tiet.thu))) {
          return;
        }

        const classCode = cleanCode(tiet.maLop || '');
        const dkhpRow = classCode ? classMap.get(classCode) : null;
        if (isDraftDangKyRow(dkhpRow) || isDraftTiet(tiet)) return;
        const startInfo = TKB_PERIOD_TIMES[Number(tiet.tietBatDau)];
        const startMin = timeToMinutes(cleanText(tiet.gioBatDau) || startInfo?.start || '');

        addLesson({
          classCode,
          colorKey: resolveSubjectColorKey(tiet.maLop, tiet.maMonHoc, classMap),
          name: cleanText(tiet.tenMonHoc || dkhpRow?.subjectName || ''),
          startMin
        });
      });

      return Array.from(lessons.values())
        .sort((a, b) => (a.startMin - b.startMin) || a.key.localeCompare(b.key))
        .map((entry) => ({ ...entry, palIdx: getPaletteIndexForKey(entry.colorKey) }));
    }

    // Fallback projection from activeDangKyRows for unfetched weeks
    const rowsAreCurrent = Boolean(dangKyRowsSemesterKey) && dangKyRowsSemesterKey === getSemesterKey(activeSemester);
    if (rowsAreCurrent && activeDangKyRows.length > 0) {
      const targetDt = parseLocalYmd(dateYmd);
      if (!targetDt) return [];
      const jsDay = targetDt.getDay();
      const thuSet = jsDay === 0 ? new Set([8, 1]) : new Set([jsDay + 1]);
      const targetMonday = parseLocalYmd(weekStart);

      activeDangKyRows.forEach((row) => {
        const st = normalizeText(row.status);
        if (st && st !== 'active' && st !== 'dang hoc') return;
        if (row.startDate && dateYmd < row.startDate) return;
        if (row.endDate && dateYmd > row.endDate) return;
        if (row.weekly2 === 2 && row.startDate && targetMonday) {
          const startDt = parseLocalYmd(row.startDate);
          if (startDt) {
            const startMon = parseLocalYmd(getWeekStartYmd(startDt));
            if (startMon) {
              const diffWeeks = Math.floor(Math.round((targetMonday.getTime() - startMon.getTime()) / 86400000) / 7);
              if (diffWeeks < 0 || diffWeeks % 2 !== 0) return;
            }
          }
        }

        const slots = Array.isArray(row.slots) ? row.slots : [];
        const matchingSlots = slots.filter((slot) => thuSet.has(Number(slot.thu)));
        if (matchingSlots.length === 0) return;

        let startMin = Number.MAX_SAFE_INTEGER;
        matchingSlots.forEach((slot) => {
          const slotInfo = TKB_PERIOD_TIMES[Number(slot.tietBatDau)];
          const slotMin = timeToMinutes(slotInfo?.start || '');
          if (slotMin !== null && slotMin < startMin) startMin = slotMin;
        });

        addLesson({
          classCode: cleanCode(row.code || ''),
          colorKey: resolveSubjectColorKey(row.code, row.subjectCode, classMap),
          name: row.subjectName,
          startMin
        });
      });
    }

    return Array.from(lessons.values())
      .sort((a, b) => (a.startMin - b.startMin) || a.key.localeCompare(b.key))
      .map((entry) => ({ ...entry, palIdx: getPaletteIndexForKey(entry.colorKey) }));
  };

  // DOM Renderers
  const ASIDE_SLIDE_MS = window.matchMedia
    ? (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 200)
    : 200;

  const updateAsideVisibility = (asideEl, isWeek) => {
    if (!asideEl) return;
    const shellEl = asideEl.parentElement;

    if (asideElRef !== asideEl) {
      asideElRef = asideEl;
      asideVisibleState = null;
    }

    if (asideVisibleState === isWeek) {
      if (isWeek) {
        if (asideEl.hidden || asideEl.style.display === 'none') {
          asideEl.hidden = false;
          asideEl.style.display = '';
        }
        shellEl?.classList.remove('is-aside-collapsed');
      } else {
        shellEl?.classList.add('is-aside-collapsed');
        if (!asideHideTimer) {
          asideEl.hidden = true;
          asideEl.style.display = 'none';
        }
      }
      return;
    }

    const wasVisible = asideVisibleState;
    asideVisibleState = isWeek;

    if (asideHideTimer) {
      clearTimeout(asideHideTimer);
      asideHideTimer = null;
    }

    if (!isWeek) {
      if (wasVisible === null || ASIDE_SLIDE_MS === 0 || !shellEl) {
        shellEl?.classList.add('is-aside-collapsed');
        asideEl.hidden = true;
        asideEl.style.display = 'none';
        return;
      }

      shellEl.classList.add('is-aside-collapsed');
      asideHideTimer = window.setTimeout(() => {
        asideHideTimer = null;
        if (asideVisibleState !== false || !asideEl.isConnected) return;
        asideEl.hidden = true;
        asideEl.style.display = 'none';
      }, ASIDE_SLIDE_MS);
      return;
    }

    asideEl.hidden = false;
    asideEl.style.display = '';

    if (wasVisible === null || ASIDE_SLIDE_MS === 0 || !shellEl) {
      shellEl?.classList.remove('is-aside-collapsed');
      return;
    }

    // Start from the collapsed layout, then let CSS animate the expansion.
    shellEl.classList.add('is-aside-collapsed');
    void asideEl.offsetWidth;
    shellEl.classList.remove('is-aside-collapsed');
  };

  const renderToolbar = () => {
    const viewEl = document.getElementById('cd-tkb-view');
    const monthTitleEl = document.getElementById('cd-tkb-month-title');
    const navGroupEl = viewEl?.querySelector('.cd-tkb-nav-group');
    const asideEl = viewEl?.querySelector('.cd-tkb-aside');
    const hkSelect = document.getElementById('cd-tkb-semester-select');
    const yrSelect = document.getElementById('cd-tkb-year-select');
    const tabWeekBtn = document.getElementById('cd-tkb-tab-week');
    const tabListBtn = document.getElementById('cd-tkb-tab-list');
    const panelWeek = document.getElementById('cd-tkb-panel-week');
    const panelList = document.getElementById('cd-tkb-panel-list');

    const startDt = parseLocalYmd(currentWeekStart) || new Date();
    const midDt = parseLocalYmd(addDaysYmd(currentWeekStart, 3)) || startDt;
    const isWeek = activeTab === 'lich-tuan';

    if (viewEl) {
      viewEl.classList.toggle('is-dkhp-tab', !isWeek);
    }

    if (monthTitleEl) {
      monthTitleEl.textContent = isWeek
        ? `Tháng ${midDt.getMonth() + 1}, ${midDt.getFullYear()}`
        : 'Lớp đã đăng ký (ĐKHP)';
    }
    if (navGroupEl) {
      navGroupEl.hidden = !isWeek;
      navGroupEl.style.display = isWeek ? '' : 'none';
    }
    updateAsideVisibility(asideEl, isWeek);

    if (hkSelect && activeSemester?.hocKy) {
      hkSelect.value = String(activeSemester.hocKy);
    }

    if (yrSelect) {
      const currentYr = String(activeSemester?.namHoc || '');
      const opts = [...availableYears];
      if (currentYr && !opts.some((o) => o.value === currentYr)) {
        opts.unshift({ value: currentYr, label: `${currentYr}-${Number(currentYr) + 1}` });
      }
      const desiredSignature = opts.map((o) => `${o.value}\u0000${o.label}`).join('\u0001');
      const currentSignature = Array.from(yrSelect.options)
        .map((o) => `${o.value}\u0000${o.textContent}`)
        .join('\u0001');
      if (desiredSignature !== currentSignature) {
        yrSelect.replaceChildren();
        opts.forEach((o) => {
          const opt = document.createElement('option');
          opt.value = o.value;
          opt.textContent = o.label;
          yrSelect.appendChild(opt);
        });
      }
      if (currentYr) yrSelect.value = currentYr;
    }

    if (tabWeekBtn) {
      tabWeekBtn.classList.toggle('is-active', isWeek);
      tabWeekBtn.setAttribute('aria-selected', isWeek ? 'true' : 'false');
    }
    if (tabListBtn) {
      tabListBtn.classList.toggle('is-active', !isWeek);
      tabListBtn.setAttribute('aria-selected', !isWeek ? 'true' : 'false');
    }
    if (panelWeek) {
      panelWeek.hidden = !isWeek;
      panelWeek.style.display = isWeek ? '' : 'none';
    }
    if (panelList) {
      panelList.hidden = isWeek;
      panelList.style.display = isWeek ? 'none' : 'block';
    }
    const gridToolbar = document.getElementById('cd-tkb-grid-toolbar');
    if (gridToolbar) gridToolbar.hidden = !isWeek;
  };

  const renderNowIndicator = (visibleDayCount, timeScale) => {
    const line = document.getElementById('cd-tkb-now-line');
    if (!line) return;

    const now = new Date();
    const todayYmd = toLocalYmd(now);
    const weekDays = Array.from({ length: visibleDayCount }, (_, i) => addDaysYmd(currentWeekStart, i));
    const hasToday = weekDays.includes(todayYmd);
    const nowMin = now.getHours() * 60 + now.getMinutes();

    if (!hasToday || nowMin < timeScale.startMin || nowMin > timeScale.endMin) {
      line.hidden = true;
      return;
    }

    line.hidden = false;
    line.style.top = `${Math.round(minutesToGridY(nowMin, timeScale))}px`;
    const badge = line.querySelector('.cd-tkb-now-badge');
    if (badge) badge.textContent = minutesToTime(nowMin);
  };

  const renderWeeklyGrid = () => {
    const dayHeadersEl = document.getElementById('cd-tkb-day-headers');
    const timeAxisEl = document.getElementById('cd-tkb-time-axis');
    const hourLinesEl = document.getElementById('cd-tkb-hour-lines');
    const dayColsEl = document.getElementById('cd-tkb-day-columns');
    const overlayEl = document.getElementById('cd-tkb-grid-overlay');
    const overlayTitleEl = document.getElementById('cd-tkb-grid-overlay-title');
    const overlayDescEl = document.getElementById('cd-tkb-grid-overlay-desc');
    const statusChipsEl = document.getElementById('cd-tkb-grid-status-chips');
    const dayHeaderTpl = document.getElementById('cd-tkb-day-header-template');
    const eventTpl = document.getElementById('cd-tkb-event-card-template');
    const gridBodyEl = document.getElementById('cd-tkb-grid-body');

    if (!dayHeadersEl || !timeAxisEl || !hourLinesEl || !dayColsEl || !gridBodyEl) return;

    const events = activeWeekPayload ? buildWeekEvents(activeWeekPayload, currentWeekStart) : [];
    const allWeekDays = Array.from({ length: 7 }, (_, i) => addDaysYmd(currentWeekStart, i));
    const holidayMap = getWeekHolidayMap(activeWeekPayload, allWeekDays);
    const todayYmd = toLocalYmd(new Date());

    const dayCount = 7;
    const dayEndLimitMin = timeToMinutes(TKB_PERIOD_TIMES[10].end);
    const hasEveningData = events.some((ev) => ev.endPeriod > 10 || ev.endMin > dayEndLimitMin);
    const timeScale = buildGridTimeScale(hasEveningData);
    const gridHeightPx = timeScale.totalHeight;

    const viewEl = document.getElementById('cd-tkb-view');
    viewEl?.style.setProperty('--cd-tkb-day-count', String(dayCount));
    viewEl?.style.setProperty('--cd-tkb-grid-height', `${gridHeightPx}px`);

    // Status chips bar (filter chip + holiday chips)
    if (statusChipsEl) {
      statusChipsEl.replaceChildren();
      if (activeSubjectFilter) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'cd-tkb-filter-chip';
        chip.textContent = `Đang lọc: ${activeSubjectFilter} ×`;
        chip.addEventListener('click', () => {
          activeSubjectFilter = '';
          renderAll();
        });
        statusChipsEl.appendChild(chip);
      }
      holidayMap.forEach((label, ymd) => {
        const chip = document.createElement('span');
        chip.className = 'cd-tkb-holiday-chip';
        chip.textContent = `${formatDdMm(ymd)}: ${label}`;
        statusChipsEl.appendChild(chip);
      });
    }

    // Day Headers (day name + day number only, no month)
    dayHeadersEl.replaceChildren();
    for (let i = 0; i < dayCount; i += 1) {
      const ymd = allWeekDays[i];
      const dt = parseLocalYmd(ymd);
      const frag = dayHeaderTpl.content.cloneNode(true);
      const pill = frag.querySelector('.cd-tkb-day-pill');
      const nameEl = frag.querySelector('.cd-tkb-day-name');
      const numEl = frag.querySelector('.cd-tkb-day-num');
      const holEl = frag.querySelector('.cd-tkb-day-holiday');

      if (nameEl) nameEl.textContent = DAY_SHORT_VI[i];
      if (numEl && dt) numEl.textContent = String(dt.getDate()).padStart(2, '0');
      if (pill) {
        pill.classList.toggle('is-today', ymd === todayYmd);
        pill.classList.toggle('is-selected', ymd === selectedDate);
        pill.classList.toggle('is-holiday', holidayMap.has(ymd));
        pill.addEventListener('click', () => {
          selectedDate = ymd;
          renderAll();
        });
      }
      if (holEl && holidayMap.has(ymd)) {
        holEl.hidden = false;
        holEl.textContent = 'Lễ';
      }
      dayHeadersEl.appendChild(frag);
    }

    // Time Axis & Horizontal Grid Lines from TKB_PERIOD_TIMES
    timeAxisEl.replaceChildren();
    hourLinesEl.replaceChildren();

    timeScale.breakBands.forEach((band) => {
      const bandEl = document.createElement('div');
      bandEl.className = 'cd-tkb-break-band';
      bandEl.style.top = `${band.top}px`;
      bandEl.style.height = `${band.height}px`;
      hourLinesEl.appendChild(bandEl);
    });

    timeScale.anchors.forEach((anchor, idx) => {
      const tick = document.createElement('div');
      tick.className = 'cd-tkb-time-tick';
      tick.style.top = `${anchor.y}px`;
      tick.textContent = anchor.label;
      timeAxisEl.appendChild(tick);

      if (idx > 0 && idx < timeScale.anchors.length - 1) {
        const line = document.createElement('div');
        line.className = 'cd-tkb-hour-line';
        line.style.top = `${anchor.y}px`;
        hourLinesEl.appendChild(line);
      }
    });

    // Day Columns + Event Blocks aligned to period time lines
    dayColsEl.replaceChildren();
    const now = new Date();
    for (let i = 0; i < dayCount; i += 1) {
      const ymd = allWeekDays[i];
      const col = document.createElement('div');
      col.className = 'cd-tkb-day-col';
      if (ymd === todayYmd) col.classList.add('is-today');
      if (ymd === selectedDate) col.classList.add('is-selected');
      if (holidayMap.has(ymd)) col.classList.add('is-holiday');

      const dayEvents = layoutOverlappingDayEvents(events.filter((ev) => ev.dayIdx === i));
      dayEvents.forEach((ev) => {
        const frag = eventTpl.content.cloneNode(true);
        const card = frag.querySelector('.cd-tkb-event-card');
        const titleEl = frag.querySelector('.cd-tkb-event-title');
        const liveEl = frag.querySelector('.cd-tkb-event-live');
        const timeEl = frag.querySelector('.cd-tkb-event-time');
        const tagsEl = frag.querySelector('.cd-tkb-event-tags');
        const bottomEl = frag.querySelector('.cd-tkb-event-bottom');
        const roomEl = frag.querySelector('.cd-tkb-event-room');

        const topPx = Math.max(0, Math.round(minutesToGridY(ev.startMin, timeScale)));
        const bottomPx = Math.round(minutesToGridY(ev.endMin, timeScale));
        const heightPx = Math.max(28, bottomPx - topPx);
        const widthPct = 100 / ev.colCount;
        const leftPct = ev.colIdx * widthPct;

        card.dataset.pal = String(ev.palIdx);
        card.style.top = `${topPx}px`;
        card.style.height = `${heightPx}px`;
        card.style.left = `calc(${leftPct}% + 2px)`;
        card.style.width = `calc(${widthPct}% - 4px)`;
        if (heightPx < 82) card.classList.add('is-compact');

        const live = evaluateLiveStatus(ev, now);
        if (live.status === 'ongoing') {
          card.classList.add('is-ongoing');
          if (liveEl) {
            liveEl.textContent = live.label;
            liveEl.hidden = false;
          }
        }
        if (ev.cancelled) card.classList.add('is-cancelled');

        if (activeSubjectFilter) {
          const baseCode = extractSubjectBase(ev.classCode, ev.subjectCode);
          const matchesFilter = ev.classCode === activeSubjectFilter || baseCode === activeSubjectFilter;
          card.classList.toggle('is-highlighted', matchesFilter);
          card.classList.toggle('is-dimmed', !matchesFilter);
        }

        if (titleEl) titleEl.textContent = ev.subjectName;
        if (timeEl) timeEl.textContent = `${ev.startTimeStr}–${ev.endTimeStr}`;

        if (tagsEl) {
          if (ev.cancelled) {
            const b = document.createElement('span');
            b.className = 'cd-tkb-event-badge is-danger';
            b.textContent = 'Nghỉ';
            tagsEl.appendChild(b);
          }
          if (ev.makeup) {
            const b = document.createElement('span');
            b.className = 'cd-tkb-event-badge is-makeup';
            b.textContent = 'Học bù';
            tagsEl.appendChild(b);
          }
          if (ev.methodCode) {
            const b = document.createElement('span');
            b.className = 'cd-tkb-event-badge';
            b.textContent = ev.methodCode;
            tagsEl.appendChild(b);
          }
          if (ev.classCode) {
            const b = document.createElement('span');
            b.className = 'cd-tkb-event-badge';
            b.textContent = ev.classCode;
            tagsEl.appendChild(b);
          }
        }

        if (roomEl) {
          if (ev.room) {
            roomEl.textContent = ev.room;
          } else if (bottomEl) {
            bottomEl.remove();
          } else {
            roomEl.remove();
          }
        }

        card.title = `${ev.subjectName} (${ev.classCode || ev.subjectCode}) · ${ev.timeRange}${ev.room ? ` · ${ev.room}` : ''}`;
        card.addEventListener('click', () => openDetailModal(ev));
        col.appendChild(frag);
      });

      dayColsEl.appendChild(col);
    }

    renderNowIndicator(dayCount, timeScale);

    // Overlay (loading / error only; empty weeks render the grid directly)
    if (overlayEl) {
      const showLoading = isWeekLoading && !activeWeekPayload;
      overlayEl.classList.toggle('is-loading', showLoading);

      if (showLoading) {
        overlayEl.hidden = false;
        if (overlayTitleEl) overlayTitleEl.textContent = 'Đang tải thời khóa biểu...';
        if (overlayDescEl) {
          overlayDescEl.hidden = true;
          overlayDescEl.textContent = '';
        }
      } else if (weekLoadError) {
        overlayEl.hidden = false;
        if (overlayTitleEl) overlayTitleEl.textContent = 'Không thể tải lịch tuần';
        if (overlayDescEl) {
          overlayDescEl.hidden = false;
          overlayDescEl.textContent = weekLoadError;
        }
      } else {
        overlayEl.hidden = true;
      }
    }
  };

  const renderMiniCalendar = () => {
    const monthLabelEl = document.getElementById('cd-tkb-mini-month');
    const gridEl = document.getElementById('cd-tkb-mini-grid');
    if (!gridEl) return;

    const { year, month } = miniCalMonth;
    if (monthLabelEl) {
      monthLabelEl.textContent = `Tháng ${month + 1}, ${year}`;
    }

    const firstOfMonth = new Date(year, month, 1);
    const startOffset = (firstOfMonth.getDay() + 6) % 7; // Mon=0 .. Sun=6
    const gridStartDate = new Date(year, month, 1 - startOffset);

    const todayYmd = toLocalYmd(new Date());
    const weekStartYmd = currentWeekStart;
    const weekEndYmd = addDaysYmd(weekStartYmd, 6);

    gridEl.replaceChildren();
    const dkhpMap = getDangKyByClassCode();
    for (let i = 0; i < 42; i += 1) {
      const cellDt = new Date(gridStartDate.getFullYear(), gridStartDate.getMonth(), gridStartDate.getDate() + i);
      const ymd = toLocalYmd(cellDt);
      const isOutside = cellDt.getMonth() !== month;
      const dayOfWeekIdx = i % 7; // 0=Mon..6=Sun
      const isWeekend = dayOfWeekIdx >= 5;
      const inWeek = ymd >= weekStartYmd && ymd <= weekEndYmd;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cd-tkb-mini-day';
      if (isOutside) btn.classList.add('is-outside');
      if (isWeekend) btn.classList.add('is-weekend');
      if (inWeek) btn.classList.add('is-in-week');
      if (ymd === weekStartYmd) btn.classList.add('is-week-start');
      if (ymd === weekEndYmd) btn.classList.add('is-week-end');
      if (ymd === selectedDate) btn.classList.add('is-selected');
      if (ymd === todayYmd) btn.classList.add('is-today');

      const numSpan = document.createElement('span');
      numSpan.className = 'cd-tkb-mini-day-num';
      numSpan.textContent = String(cellDt.getDate());
      btn.appendChild(numSpan);

      const dotsWrap = document.createElement('span');
      dotsWrap.className = 'cd-tkb-mini-dots';
      const dayLessons = getDotsForDate(ymd, dkhpMap);
      dayLessons.slice(0, MAX_MINI_CAL_DOTS).forEach((entry) => {
        const dot = document.createElement('span');
        dot.className = 'cd-tkb-mini-dot';
        dot.dataset.pal = String(entry.palIdx);
        const label = [entry.classCode, entry.name].filter(Boolean).join(' · ');
        if (label) dot.title = label;
        dotsWrap.appendChild(dot);
      });
      if (dayLessons.length > 0) {
        const labels = Array.from(new Set(
          dayLessons.map((entry) => [entry.classCode, entry.name].filter(Boolean).join(' · ')).filter(Boolean)
        ));
        if (labels.length > 0) btn.title = labels.join('\n');
      }
      btn.appendChild(dotsWrap);

      btn.addEventListener('click', () => selectCalendarDate(ymd));
      gridEl.appendChild(btn);
    }
  };

  const renderAsideSubjects = () => {
    const countEl = document.getElementById('cd-tkb-subjects-count');
    const listEl = document.getElementById('cd-tkb-subjects-list');
    const tpl = document.getElementById('cd-tkb-subject-quick-template');
    if (!listEl || !tpl) return;

    const rows = getVisibleDangKyRows();
    const totalCredits = rows.reduce((acc, r) => acc + (Number(r.credits) || 0), 0);
    if (countEl) {
      countEl.textContent = totalCredits > 0
        ? `${rows.length} lớp · ${totalCredits} TC`
        : `${rows.length} lớp`;
    }

    listEl.replaceChildren();
    if (rows.length === 0) {
      const p = document.createElement('p');
      p.className = 'cd-tkb-aside-empty';
      p.textContent = 'Chưa có danh sách lớp học phần cho học kỳ này.';
      listEl.appendChild(p);
      return;
    }

    const dkhpMap = getDangKyByClassCode();
    rows.forEach((row) => {
      const frag = tpl.content.cloneNode(true);
      const btn = frag.querySelector('.cd-tkb-subject-quick-item');
      const dotEl = frag.querySelector('.cd-tkb-subject-dot');
      const nameEl = frag.querySelector('.cd-tkb-subject-quick-name');
      const metaEl = frag.querySelector('.cd-tkb-subject-quick-meta');
      const badgeEl = frag.querySelector('.cd-tkb-subject-quick-badge');

      const palIdx = getPaletteIndex(row.code, row.subjectCode, dkhpMap);
      if (dotEl) dotEl.dataset.pal = String(palIdx);
      if (nameEl) nameEl.textContent = row.subjectName;

      const metaParts = [row.code];
      if (row.lecturer) metaParts.push(formatLecturerShort(row.lecturer));
      if (metaEl) metaEl.textContent = metaParts.filter(Boolean).join(' · ');
      if (badgeEl) badgeEl.textContent = row.methodCode || (row.credits ? `${row.credits} TC` : '—');

      const filterKey = row.code || row.subjectCode;
      btn.classList.toggle('is-selected', activeSubjectFilter === filterKey);
      btn.title = 'Bấm để lọc môn này trên lịch tuần';
      btn.addEventListener('click', () => {
        activeSubjectFilter = activeSubjectFilter === filterKey ? '' : filterKey;
        if (activeTab !== 'lich-tuan') switchTab('lich-tuan');
        else renderAll();
      });

      listEl.appendChild(frag);
    });
  };

  const formatSlotSchedule = (slot) => {
    const thu = Number(slot.thu);
    const dayLabel = thu >= 2 && thu <= 7 ? `Thứ ${thu}` : (thu === 8 || thu === 1 ? 'Chủ Nhật' : '—');
    const pStart = Number(slot.tietBatDau);
    const pEnd = Number(slot.tietKetThuc || pStart);
    const periodLabel = pStart > 0 ? (pEnd > pStart ? `tiết ${pStart} - ${pEnd}` : `tiết ${pStart}`) : '';
    return [dayLabel, periodLabel].filter(Boolean).join(', ') || '—';
  };

  const formatSlotSummary = (slot) => {
    const base = formatSlotSchedule(slot);
    return [base !== '—' ? base : '', slot.room].filter(Boolean).join(', ');
  };

  const renderDkhpView = () => {
    const tbodyEl = document.getElementById('cd-tkb-dkhp-tbody');
    const emptyEl = document.getElementById('cd-tkb-dkhp-empty');
    if (!tbodyEl || !emptyEl) return;

    tbodyEl.replaceChildren();
    const semesterKey = getSemesterKey(activeSemester);
    const rowsAreCurrent = Boolean(dangKyRowsSemesterKey) && dangKyRowsSemesterKey === semesterKey;
    const rows = rowsAreCurrent ? getVisibleDangKyRows() : [];
    if (rows.length === 0) {
      emptyEl.hidden = false;
      emptyEl.textContent = isDangKyLoading || !rowsAreCurrent
        ? 'Đang tải danh sách lớp học phần đã đăng ký...'
        : 'Không có dữ liệu lớp học phần cho học kỳ đã chọn.';
      return;
    }

    emptyEl.hidden = true;
    const dkhpMap = getDangKyByClassCode();
    rows.forEach((r, idx) => {
      const tr = document.createElement('tr');
      tr.style.cursor = 'pointer';

      // 1. STT
      const tdIdx = document.createElement('td');
      tdIdx.className = 'col-idx';
      tdIdx.textContent = String(idx + 1);
      tr.appendChild(tdIdx);

      // 2. Lớp
      const tdClass = document.createElement('td');
      const classWrap = document.createElement('div');
      classWrap.className = 'cd-tkb-dkhp-class-cell';
      const dot = document.createElement('span');
      dot.className = 'cd-tkb-subject-dot';
      dot.dataset.pal = String(getPaletteIndex(r.code, r.subjectCode, dkhpMap));
      const codeSpan = document.createElement('span');
      codeSpan.className = 'cd-tkb-class-code';
      codeSpan.textContent = r.code || r.subjectCode || '—';
      classWrap.appendChild(dot);
      classWrap.appendChild(codeSpan);
      tdClass.appendChild(classWrap);
      tr.appendChild(tdClass);

      // 3. Môn học
      const tdSubj = document.createElement('td');
      const nameDiv = document.createElement('div');
      nameDiv.className = 'cd-tkb-dkhp-subj-name';
      nameDiv.textContent = r.subjectName || '—';
      tdSubj.appendChild(nameDiv);
      tr.appendChild(tdSubj);

      // 4. HTGD
      const tdHtgd = document.createElement('td');
      const pill = document.createElement('span');
      pill.className = 'cd-tkb-htgd-pill';
      pill.textContent = r.methodCode || '—';
      tdHtgd.appendChild(pill);
      tr.appendChild(tdHtgd);

      // 5. Lịch học (e.g. "Thứ 7, tiết 1 - 3")
      const tdSched = document.createElement('td');
      if (r.slots.length > 0) {
        r.slots.forEach((slot) => {
          const line = document.createElement('div');
          line.textContent = formatSlotSchedule(slot);
          tdSched.appendChild(line);
        });
      } else {
        tdSched.textContent = '—';
      }
      tr.appendChild(tdSched);

      // 6. Phòng học (e.g. "B1.14")
      const tdRoom = document.createElement('td');
      if (r.slots.length > 0) {
        r.slots.forEach((slot) => {
          const line = document.createElement('div');
          line.textContent = slot.room || '—';
          tdRoom.appendChild(line);
        });
      } else {
        tdRoom.textContent = '—';
      }
      tr.appendChild(tdRoom);

      // 7. Giảng viên
      const tdLec = document.createElement('td');
      tdLec.textContent = r.lecturer || '—';
      tr.appendChild(tdLec);

      tr.addEventListener('click', () => {
        openDkhpDetailModal(r);
      });

      tbodyEl.appendChild(tr);
    });
  };

  // Modals
  const closeModals = () => {
    const detail = document.getElementById('cd-tkb-detail-modal');
    const guide = document.getElementById('cd-tkb-guide-modal');
    if (detail) detail.hidden = true;
    if (guide) guide.hidden = true;
  };

  const appendModalRow = (container, label, value) => {
    if (!value) return;
    const row = document.createElement('div');
    row.className = 'cd-tkb-modal-row';
    const lbl = document.createElement('span');
    lbl.className = 'cd-tkb-modal-row-label';
    lbl.textContent = label;
    const val = document.createElement('span');
    val.className = 'cd-tkb-modal-row-val';
    val.textContent = value;
    row.appendChild(lbl);
    row.appendChild(val);
    container.appendChild(row);
  };

  const downloadSyllabusFile = async (url, fallbackName) => {
    const res = await fetch(url, {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: '*/*' }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('text/html')) throw new Error('Unexpected HTML response');

    const blob = await res.blob();
    const disposition = res.headers.get('content-disposition') || '';
    const filenameMatch = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition);
    let filename = fallbackName || 'de_cuong_mon_hoc';
    if (filenameMatch?.[1]) {
      const rawName = filenameMatch[1].trim();
      try {
        filename = decodeURIComponent(rawName);
      } catch {
        filename = rawName;
      }
    }

    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  };

  const createSyllabusDownloadButton = (row) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cd-tkb-action-btn';
    const label = 'Tải đề cương';
    button.textContent = label;

    if (!row.syllabusUrl || row.hasSyllabus === false) {
      button.disabled = true;
      button.textContent = 'Chưa có đề cương';
      button.title = 'Môn học chưa có file đề cương trên hệ thống';
      return button;
    }

    button.title = 'Tải đề cương môn học';
    button.addEventListener('click', async () => {
      button.disabled = true;
      button.textContent = 'Đang tải…';
      try {
        await downloadSyllabusFile(row.syllabusUrl, `de_cuong_${row.subjectCode || row.code || 'mon_hoc'}`);
        button.textContent = 'Đã tải';
      } catch {
        button.textContent = 'Không tải được';
      }
      setTimeout(() => {
        button.disabled = false;
        button.textContent = label;
      }, 1800);
    });
    return button;
  };

  const openDetailModal = (ev) => {
    const modal = document.getElementById('cd-tkb-detail-modal');
    const badgesEl = document.getElementById('cd-tkb-detail-badges');
    const titleEl = document.getElementById('cd-tkb-detail-title');
    const codeEl = document.getElementById('cd-tkb-detail-code');
    const rowsEl = document.getElementById('cd-tkb-detail-rows');
    const footerEl = document.getElementById('cd-tkb-detail-footer');
    if (!modal || !rowsEl) return;

    const live = evaluateLiveStatus(ev, new Date());
    badgesEl.replaceChildren();
    const addBadge = (text, extraClass = '') => {
      const s = document.createElement('span');
      s.className = `cd-tkb-event-badge ${extraClass}`.trim();
      s.textContent = text;
      badgesEl.appendChild(s);
    };
    if (ev.methodCode) addBadge(ev.methodLabel || ev.methodCode);
    if (ev.cancelled) addBadge('Nghỉ học', 'is-danger');
    else if (ev.makeup) addBadge('Học bù', 'is-makeup');
    else addBadge(live.label);

    if (titleEl) titleEl.textContent = ev.subjectName;
    if (codeEl) codeEl.textContent = [ev.classCode, ev.subjectCode].filter(Boolean).join(' · ');

    rowsEl.replaceChildren();
    appendModalRow(rowsEl, 'Thời gian', `${DAY_FULL_VI[ev.dayIdx]}, ${formatDdMmYyyy(ev.dateYmd)}`);
    appendModalRow(rowsEl, 'Giờ / Tiết', `${ev.timeRange} (${ev.periodLabel})`);
    appendModalRow(rowsEl, 'Phòng học', ev.room || 'Chưa cập nhật');
    appendModalRow(rowsEl, 'Giảng viên', ev.rawLecturer || 'Chưa cập nhật');
    if (ev.credits !== null) appendModalRow(rowsEl, 'Số tín chỉ', `${ev.credits} TC`);
    if (ev.siSo) appendModalRow(rowsEl, 'Sĩ số lớp', ev.siSo);
    if (ev.dateSpan) appendModalRow(rowsEl, 'Thời gian khóa', ev.dateSpan);
    if (ev.weekly2 === 2) appendModalRow(rowsEl, 'Chu kỳ', 'Cách tuần (2 tuần/buổi)');
    if (ev.note) appendModalRow(rowsEl, 'Ghi chú', ev.note);

    footerEl.replaceChildren();
    if (ev.syllabusUrl || ev.hasSyllabus === false) {
      footerEl.appendChild(createSyllabusDownloadButton({
        syllabusUrl: ev.syllabusUrl,
        hasSyllabus: ev.hasSyllabus,
        subjectCode: ev.subjectCode,
        code: ev.classCode
      }));
    }

    const filterKey = ev.classCode || ev.subjectCode;
    if (filterKey) {
      const filterBtn = document.createElement('button');
      filterBtn.type = 'button';
      filterBtn.className = 'cd-tkb-action-btn cd-tkb-action-primary';
      filterBtn.textContent = activeSubjectFilter === filterKey ? 'Bỏ lọc môn này' : 'Lọc riêng môn này';
      filterBtn.addEventListener('click', () => {
        activeSubjectFilter = activeSubjectFilter === filterKey ? '' : filterKey;
        closeModals();
        renderAll();
      });
      footerEl.appendChild(filterBtn);
    }

    modal.hidden = false;
  };

  const openDkhpDetailModal = (row) => {
    const modal = document.getElementById('cd-tkb-detail-modal');
    const badgesEl = document.getElementById('cd-tkb-detail-badges');
    const titleEl = document.getElementById('cd-tkb-detail-title');
    const codeEl = document.getElementById('cd-tkb-detail-code');
    const rowsEl = document.getElementById('cd-tkb-detail-rows');
    const footerEl = document.getElementById('cd-tkb-detail-footer');
    if (!modal || !rowsEl) return;

    badgesEl.replaceChildren();
    if (row.methodCode) {
      const s = document.createElement('span');
      s.className = 'cd-tkb-event-badge';
      s.textContent = formatMethodLabel(row.methodCode);
      badgesEl.appendChild(s);
    }
    if (row.weekly2 === 2) {
      const s = document.createElement('span');
      s.className = 'cd-tkb-event-badge is-makeup';
      s.textContent = 'Cách tuần';
      badgesEl.appendChild(s);
    }

    if (titleEl) titleEl.textContent = row.subjectName;
    if (codeEl) codeEl.textContent = [row.code, row.subjectCode].filter(Boolean).join(' · ');

    rowsEl.replaceChildren();
    const schedStr = row.slots.length > 0 ? row.slots.map(formatSlotSummary).join(' | ') : 'Chưa xếp lịch cố định';
    appendModalRow(rowsEl, 'Lịch học', schedStr);
    appendModalRow(rowsEl, 'Giảng viên', row.lecturer || 'Chưa cập nhật');
    if (row.credits !== null) appendModalRow(rowsEl, 'Số tín chỉ', `${row.credits} TC`);
    if (row.siSo) appendModalRow(rowsEl, 'Sĩ số', row.siSo);
    if (row.startDate || row.endDate) {
      appendModalRow(rowsEl, 'Thời gian học', `${formatDdMmYyyy(row.startDate)} – ${formatDdMmYyyy(row.endDate)}`);
    }

    footerEl.replaceChildren();
    footerEl.appendChild(createSyllabusDownloadButton(row));

    const viewWeekBtn = document.createElement('button');
    viewWeekBtn.type = 'button';
    viewWeekBtn.className = 'cd-tkb-action-btn cd-tkb-action-primary';
    viewWeekBtn.textContent = 'Xem trên lịch tuần';
    viewWeekBtn.addEventListener('click', () => {
      activeSubjectFilter = row.code || row.subjectCode;
      closeModals();
      if (row.startDate && (!activeWeekPayload || currentWeekStart < row.startDate || currentWeekStart > row.endDate)) {
        const dt = parseLocalYmd(row.startDate);
        if (dt) {
          switchTab('lich-tuan');
          selectCalendarDate(toLocalYmd(dt));
          return;
        }
      }
      switchTab('lich-tuan');
    });
    footerEl.appendChild(viewWeekBtn);

    modal.hidden = false;
  };

  const openGuideModal = () => {
    const modal = document.getElementById('cd-tkb-guide-modal');
    const bodyEl = document.getElementById('cd-tkb-guide-modal-body');
    if (!modal || !bodyEl) return;
    if (bodyEl.children.length === 0) {
      const guideSource = document.querySelector('#cd-tkb-panel-list .cd-tkb-guide-content');
      if (guideSource) bodyEl.appendChild(guideSource.cloneNode(true));
    }
    modal.hidden = false;
  };

  // Fallback .ics export when native Google Calendar button is unavailable
  const downloadIcsFallback = () => {
    const events = activeWeekPayload ? buildWeekEvents(activeWeekPayload, currentWeekStart) : [];
    if (events.length === 0) return;

    const toIcsStamp = (ymd, hhmm) => `${ymd.replace(/-/g, '')}T${hhmm.replace(':', '')}00`;
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//UIT Portal Wrapper//TKB//VI'];
    events.forEach((ev) => {
      if (ev.cancelled) return;
      lines.push(
        'BEGIN:VEVENT',
        `UID:${ev.id}@portal.uit.edu.vn`,
        `SUMMARY:${ev.subjectName} (${ev.classCode || ev.subjectCode})`,
        `DTSTART:${toIcsStamp(ev.dateYmd, ev.startTimeStr)}`,
        `DTEND:${toIcsStamp(ev.dateYmd, ev.endTimeStr)}`,
        `LOCATION:${ev.room || 'UIT'}`,
        `DESCRIPTION:${[ev.methodLabel, ev.periodLabel, ev.rawLecturer].filter(Boolean).join(' - ')}`,
        'END:VEVENT'
      );
    });
    lines.push('END:VCALENDAR');

    const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `UIT-TKB-${currentWeekStart}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const triggerNativePortalButton = (matchText, fallbackFn) => {
    const normMatch = normalizeText(matchText);
    const btns = Array.from(document.querySelectorAll('main#main-content button'));
    const nativeBtn = btns.find((b) => normalizeText(b.textContent).includes(normMatch));
    if (nativeBtn) {
      nativeBtn.click();
      return;
    }
    if (typeof fallbackFn === 'function') fallbackFn();
  };

  const renderAll = () => {
    if (!document.getElementById('cd-tkb-view')) return;
    applySubjectPaletteStyles();
    rebuildSubjectPalette();
    renderToolbar();
    renderWeeklyGrid();
    renderMiniCalendar();
    renderAsideSubjects();
    renderDkhpView();
  };

  const loadSemesterAndWeek = async ({ jumpSmartOnEmpty = false, forceDangKy = false } = {}) => {
    const seq = ++renderSeq;
    const sem = activeSemester;
    const weekStart = currentWeekStart;

    const cachedWeek = weekCache.get(getWeekKey(sem, weekStart)) || null;
    const cachedDk = dangKyCache.get(getSemesterKey(sem)) || null;

    if (cachedWeek) {
      activeWeekPayload = cachedWeek;
      isWeekLoading = false;
      weekLoadError = '';
    } else {
      activeWeekPayload = null;
      isWeekLoading = true;
      weekLoadError = '';
    }
    if (cachedDk) {
      activeDangKyRows = cachedDk;
      dangKyRowsSemesterKey = getSemesterKey(sem);
      isDangKyLoading = false;
    } else {
      activeDangKyRows = [];
      dangKyRowsSemesterKey = '';
      isDangKyLoading = true;
    }

    renderAll();

    const dkTask = fetchDangKyForSemester(sem, forceDangKy)
      .then((rows) => {
        if (seq !== renderSeq) return rows;
        isDangKyLoading = false;
        activeDangKyRows = rows;
        dangKyRowsSemesterKey = getSemesterKey(sem);
        const visibleRows = rows.filter((row) => !isDraftDangKyRow(row));
        if (jumpSmartOnEmpty && visibleRows.length > 0) {
          const starts = visibleRows.map((r) => r.startDate).filter(Boolean).sort();
          const ends = visibleRows.map((r) => r.endDate).filter(Boolean).sort();
          const minStart = starts[0];
          const maxEnd = ends[ends.length - 1];
          const todayYmd = toLocalYmd(new Date());
          const inRange = (!minStart || todayYmd >= minStart) && (!maxEnd || todayYmd <= maxEnd);
          if (!inRange && minStart && (currentWeekStart < minStart || (maxEnd && currentWeekStart > maxEnd))) {
            const targetDt = parseLocalYmd(minStart);
            if (targetDt) {
              selectedDate = toLocalYmd(targetDt);
              currentWeekStart = getWeekStartYmd(targetDt);
              miniCalMonth = { year: targetDt.getFullYear(), month: targetDt.getMonth() };
              loadSemesterAndWeek({ jumpSmartOnEmpty: false });
              return rows;
            }
          }
        }
        renderAll();
        return rows;
      })
      .catch(() => {
        if (seq === renderSeq) {
          isDangKyLoading = false;
          renderAll();
        }
        return [];
      });

    const markPopulated = () => {
      if (seq !== renderSeq) return;
      window.__tkbPopulated = true;
      window.__scheduleBootCurtainCheck?.();
    };

    const weekTask = fetchTkbWeek(sem, weekStart)
      .catch(async (err) => {
        if (err?.code === 'invalid_hocKy' && !jumpSmartOnEmpty && seq === renderSeq) {
          const fallback = deriveDefaultSemesterParams(new Date());
          const candidates = [fallback.hocKy, '1', '2', '3'].filter(
            (hk, idx, arr) => hk !== sem.hocKy && arr.indexOf(hk) === idx
          );
          for (const altHocKy of candidates) {
            try {
              const altSem = { hocKy: altHocKy, namHoc: fallback.namHoc, yearId: fallback.yearId };
              const payload = await fetchTkbWeek(altSem, weekStart);
              activeSemester = altSem;
              fetchDangKyForSemester(altSem).then((rows) => {
                if (seq === renderSeq) {
                  activeDangKyRows = rows;
                  dangKyRowsSemesterKey = getSemesterKey(altSem);
                  renderAll();
                }
              }).catch(() => {});
              return payload;
            } catch {}
          }
        }
        throw err;
      })
      .then((payload) => {
        if (seq !== renderSeq) return payload;
        activeWeekPayload = payload;
        isWeekLoading = false;
        weekLoadError = '';
        renderAll();
        markPopulated();
        return payload;
      })
      .catch((err) => {
        if (seq !== renderSeq) return null;
        isWeekLoading = false;
        weekLoadError = err?.message || 'Không thể kết nối tới cổng sinh viên.';
        renderAll();
        markPopulated();
        return null;
      });

    await Promise.allSettled([dkTask, weekTask]);
    markPopulated();
  };

  const selectCalendarDate = (ymd) => {
    const dt = parseLocalYmd(ymd);
    if (!dt) return;
    selectedDate = ymd;
    miniCalMonth = { year: dt.getFullYear(), month: dt.getMonth() };
    const nextWeekStart = getWeekStartYmd(dt);
    if (nextWeekStart !== currentWeekStart) {
      currentWeekStart = nextWeekStart;
      loadSemesterAndWeek();
    } else {
      renderAll();
    }
  };

  const shiftWeek = (deltaWeeks) => {
    const nextWeekStart = addDaysYmd(currentWeekStart, deltaWeeks * 7);
    const dt = parseLocalYmd(nextWeekStart);
    if (!dt) return;
    currentWeekStart = nextWeekStart;
    selectedDate = nextWeekStart;
    miniCalMonth = { year: dt.getFullYear(), month: dt.getMonth() };
    loadSemesterAndWeek();
  };

  const switchTab = (tabName) => {
    const norm = normalizeText(tabName);
    if (norm.includes('dang ky') || norm.includes('dang-ky') || norm.includes('dkhp')) {
      activeTab = 'dang-ky';
    } else {
      activeTab = 'lich-tuan';
    }

    const semesterKey = activeSemester ? getSemesterKey(activeSemester) : '';
    const rowsAreCurrent = Boolean(semesterKey) && dangKyRowsSemesterKey === semesterKey;
    if (activeTab === 'dang-ky' && activeSemester && (!rowsAreCurrent || activeDangKyRows.length === 0)) {
      isDangKyLoading = true;
      if (!rowsAreCurrent) activeDangKyRows = [];
      renderAll();
      triggerNativeDkhpTabFetch();
      fetchDangKyForSemester(activeSemester, true)
        .then((rows) => {
          if (getSemesterKey(activeSemester) !== semesterKey) return;
          isDangKyLoading = false;
          activeDangKyRows = rows;
          dangKyRowsSemesterKey = semesterKey;
          renderAll();
        })
        .catch(() => {
          if (getSemesterKey(activeSemester) !== semesterKey) return;
          isDangKyLoading = false;
          renderAll();
        });
      return;
    }

    renderAll();
  };

  const bindTkbEvents = (viewEl) => {
    if (!viewEl || viewEl.dataset.tkbBound === '1') return;
    viewEl.dataset.tkbBound = '1';

    document.getElementById('cd-tkb-prev-week')?.addEventListener('click', () => shiftWeek(-1));
    document.getElementById('cd-tkb-next-week')?.addEventListener('click', () => shiftWeek(1));
    document.getElementById('cd-tkb-today-btn')?.addEventListener('click', () => {
      selectCalendarDate(toLocalYmd(new Date()));
    });

    viewEl.addEventListener('click', (e) => {
      const tabBtn = e.target instanceof Element ? e.target.closest('[role="tab"][data-tab]') : null;
      if (tabBtn) {
        switchTab(tabBtn.dataset.tab || tabBtn.textContent);
      }
    });

    document.getElementById('cd-tkb-semester-select')?.addEventListener('change', (e) => {
      activeSemester = { ...activeSemester, hocKy: String(e.target.value) };
      activeSubjectFilter = '';
      syncNativeSemesterFilter(activeSemester);
      loadSemesterAndWeek({ jumpSmartOnEmpty: true, forceDangKy: true });
    });

    document.getElementById('cd-tkb-year-select')?.addEventListener('change', (e) => {
      const namHoc = String(e.target.value);
      activeSemester = { ...activeSemester, namHoc, yearId: resolveYearId(namHoc) };
      activeSubjectFilter = '';
      syncNativeSemesterFilter(activeSemester);
      loadSemesterAndWeek({ jumpSmartOnEmpty: true, forceDangKy: true });
    });

    document.getElementById('cd-tkb-mini-prev')?.addEventListener('click', () => {
      const d = new Date(miniCalMonth.year, miniCalMonth.month - 1, 1);
      miniCalMonth = { year: d.getFullYear(), month: d.getMonth() };
      renderMiniCalendar();
    });

    document.getElementById('cd-tkb-mini-next')?.addEventListener('click', () => {
      const d = new Date(miniCalMonth.year, miniCalMonth.month + 1, 1);
      miniCalMonth = { year: d.getFullYear(), month: d.getMonth() };
      renderMiniCalendar();
    });

    document.getElementById('cd-tkb-gcal-btn')?.addEventListener('click', () => {
      triggerNativePortalButton('google calendar', downloadIcsFallback);
    });

    document.getElementById('cd-tkb-guide-btn')?.addEventListener('click', openGuideModal);
    document.getElementById('cd-tkb-detail-close')?.addEventListener('click', closeModals);
    document.getElementById('cd-tkb-guide-close')?.addEventListener('click', closeModals);

    [document.getElementById('cd-tkb-detail-modal'), document.getElementById('cd-tkb-guide-modal')].forEach((overlay) => {
      overlay?.addEventListener('click', (e) => {
        if (e.target === overlay) closeModals();
      });
    });

    if (!window.__uitTkbEscapeBound) {
      window.__uitTkbEscapeBound = true;
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeModals();
      });
    }

    if (statusTickerId) clearInterval(statusTickerId);
    statusTickerId = setInterval(() => {
      if (!document.getElementById('cd-tkb-view')) {
        clearInterval(statusTickerId);
        statusTickerId = null;
        return;
      }
      if (document.body.classList.contains('is-tkb') && activeTab === 'lich-tuan') {
        renderWeeklyGrid();
      }
    }, 30000);
  };

  window.__setTkbActiveTab = (tabLabel) => {
    switchTab(tabLabel);
  };

  window.__onTkbPageNativeFetched = (data, searchParams) => {
    if (!data || !Array.isArray(data.tiets)) return;
    const sem = {
      hocKy: searchParams?.get('hocKy') || activeSemester?.hocKy || '1',
      namHoc: searchParams?.get('namHoc') || activeSemester?.namHoc || String(deriveDefaultSemesterParams().namHoc),
      yearId: searchParams?.get('yearId') || activeSemester?.yearId || '47'
    };
    const rawStartDate = searchParams?.get('startDate') || data.startOfWeek || getWeekStartYmd(new Date());
    const normalizedStartDate = parseLocalYmd(rawStartDate);
    const startDate = normalizedStartDate ? toLocalYmd(normalizedStartDate) : rawStartDate;
    const key = getWeekKey(sem, startDate);
    weekCache.set(key, data);
    if (
      document.getElementById('cd-tkb-view') &&
      getSemesterKey(sem) === getSemesterKey(activeSemester) &&
      startDate === currentWeekStart
    ) {
      activeWeekPayload = data;
      isWeekLoading = false;
      weekLoadError = '';
      renderAll();
    }
  };

  window.__onTkbDangKyNativeFetched = (data, searchParams) => {
    const rawRows = extractDangKyArray(data);
    if (rawRows.length === 0) return;
    const responseHocKy = data && data.hocKy !== null && data.hocKy !== undefined ? String(data.hocKy) : '';
    const responseYearId = data && data.yearId !== null && data.yearId !== undefined ? String(data.yearId) : '';
    const paramHocKy = searchParams?.get('hocKy') || '';
    const paramYearId = searchParams?.get('yearId') || '';
    let namHoc = searchParams?.get('namHoc') || '';
    if (!namHoc) {
      const targetYearId = responseYearId || paramYearId;
      if (targetYearId) {
        const yearMatch = availableYears.find((y) => resolveYearId(y.value) === targetYearId);
        if (yearMatch) namHoc = yearMatch.value;
      }
    }
    const sem = {
      hocKy: responseHocKy || paramHocKy || activeSemester?.hocKy || '1',
      namHoc: namHoc || activeSemester?.namHoc || String(deriveDefaultSemesterParams().namHoc),
      yearId: responseYearId || paramYearId || activeSemester?.yearId || ''
    };
    const key = getSemesterKey(sem);
    const nativeMap = extractNativeDkhpTableMap();
    const normalized = rawRows.map((r) => normalizeDangKyRow(r, nativeMap)).filter(Boolean);
    if (normalized.length === 0) return;
    dangKyCache.set(key, normalized);
    if (
      activeSemester &&
      document.getElementById('cd-tkb-view') &&
      getSemesterKey(activeSemester) === key
    ) {
      activeDangKyRows = normalized;
      dangKyRowsSemesterKey = key;
      isDangKyLoading = false;
      renderAll();
    }
  };

  // Preserve trang-chu cache clearer while clearing TKB view caches too
  const prevClearCache = window.__clearTkbDangKyCache;
  window.__clearTkbDangKyCache = () => {
    weekCache.clear();
    weekInFlight.clear();
    dangKyCache.clear();
    dangKyInFlight.clear();
    activeWeekPayload = null;
    activeDangKyRows = [];
    dangKyRowsSemesterKey = '';
    if (typeof prevClearCache === 'function') prevClearCache();
  };

  window.__syncTkbFromNativeDom = () => {
    if (!document.getElementById('cd-tkb-view')) return;
    const nativeInfo = readNativeSemesterAndYears();
    if (nativeInfo.years.length > 0) {
      availableYears = nativeInfo.years;
    }
    extractNativeSyllabusLinks();
    const activeKey = getSemesterKey(activeSemester);
    const rowsAreCurrent = Boolean(dangKyRowsSemesterKey) && dangKyRowsSemesterKey === activeKey;
    const nativeSemesterMatchesActive =
      Boolean(activeSemester) &&
      nativeInfo.hocKy === String(activeSemester.hocKy) &&
      nativeInfo.namHoc === String(activeSemester.namHoc);
    if (!isDangKyLoading && !rowsAreCurrent && activeDangKyRows.length === 0 && nativeSemesterMatchesActive) {
      // Only scrape the native table when it is known to belong to the active
      // semester; otherwise a lagging native render would leak old-semester rows.
      const fallbackRows = parseNativeDkhpRowsFallback();
      if (fallbackRows.length > 0) {
        activeDangKyRows = fallbackRows;
        dangKyRowsSemesterKey = activeKey;
        renderAll();
        return;
      }
    }
    if (rowsAreCurrent && activeDangKyRows.length > 0) {
      const nativeMap = extractNativeDkhpTableMap();
      let enriched = false;
      activeDangKyRows.forEach((r) => {
        const extra = nativeMap.get(r.code);
        if (!extra) return;
        if (r.credits === null && extra.tc) {
          const parsedTc = Number.parseFloat(extra.tc);
          if (!Number.isNaN(parsedTc)) {
            r.credits = parsedTc;
            enriched = true;
          }
        }
        if (!r.siSo && extra.siSo) {
          r.siSo = extra.siSo;
          enriched = true;
        }
        if (!r.syllabusUrl && r.hasSyllabus !== false && extra.syllabusUrl) {
          r.syllabusUrl = extra.syllabusUrl;
          enriched = true;
        }
      });
      if (enriched) renderAll();
      else renderToolbar();
    } else {
      renderToolbar();
    }
  };

  window.__renderTkbView = () => {
    const reactRightColumn = document.querySelector('body > div.flex.min-h-screen > div.flex.min-w-0.flex-1');
    if (!reactRightColumn || !window.__UIT_TKB_HTML__) return;

    let customView = document.getElementById('cd-tkb-view');
    const isFreshMount = !customView;
    if (!customView) {
      window.__tkbPopulated = false;
      customView = document.createElement('div');
      customView.id = 'cd-tkb-view';
      customView.innerHTML = window.__UIT_TKB_HTML__;
      reactRightColumn.appendChild(customView);
    }

    if (!activeSemester) {
      activeSemester = resolveInitialSemester();
    }

    bindTkbEvents(customView);
    extractNativeSyllabusLinks();

    // Seed from the in-memory / session cache so cached weeks paint immediately,
    // but only when the cached payload is known to belong to the selected semester.
    const readCachedSemesterParams = () => {
      if (window.__uitTkbSemesterParams) return window.__uitTkbSemesterParams;
      try {
        const raw = localStorage.getItem('uit_tkb_semester_params');
        return raw ? JSON.parse(raw) : null;
      } catch {
        return null;
      }
    };
    const cachedSemester = readCachedSemesterParams();
    const cachedSemesterMatchesActive =
      Boolean(cachedSemester) &&
      String(cachedSemester.hocKy || '') === String(activeSemester?.hocKy || '') &&
      String(cachedSemester.namHoc || '') === String(activeSemester?.namHoc || '');

    const seedWeekCache = (payload) => {
      if (!cachedSemesterMatchesActive) return;
      if (!payload || !Array.isArray(payload.tiets)) return;
      const rawWk = payload._requestedStartDate || payload.startOfWeek;
      const wkDt = parseLocalYmd(rawWk);
      if (!wkDt) return;
      weekCache.set(getWeekKey(activeSemester, toLocalYmd(wkDt)), payload);
    };

    seedWeekCache(window.__uitTkbCache);
    try {
      const cachedTodayRaw = sessionStorage.getItem('uit_tkb_cache');
      if (cachedTodayRaw) seedWeekCache(JSON.parse(cachedTodayRaw));

      const cachedDangKyRaw = sessionStorage.getItem('uit_tkb_dang_ky_cache');
      if (cachedDangKyRaw) {
        const parsedDangKy = JSON.parse(cachedDangKyRaw);
        if (
          parsedDangKy?.v === DANG_KY_CACHE_VERSION &&
          parsedDangKy?.key === getSemesterKey(activeSemester) &&
          Array.isArray(parsedDangKy.rows)
        ) {
          const isCurrentSchema = parsedDangKy.rows.length === 0
            || parsedDangKy.rows.every((row) => Object.prototype.hasOwnProperty.call(row, 'hasSyllabus')
              && Object.prototype.hasOwnProperty.call(row, 'subjectId'));
          if (isCurrentSchema) dangKyCache.set(parsedDangKy.key, parsedDangKy.rows);
        }
      }
    } catch {}

    if (isFreshMount || !activeWeekPayload) {
      loadSemesterAndWeek();
    } else {
      renderAll();
      window.__tkbPopulated = true;
      window.__scheduleBootCurtainCheck?.();
    }
  };

  if (window.location.pathname.replace(/\/+$/, '') === '/sinh-vien/tkb' && window.__updateCustomRouteState) {
    window.__updateCustomRouteState();
  }
})();