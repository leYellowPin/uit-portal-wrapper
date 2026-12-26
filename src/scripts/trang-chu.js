(() => {
  const normalizeText = (str) =>
    (str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/\s+/g, ' ')
      .trim();

  const navigateToPortalTarget = (href, tabMatch = null) => {
    if (!href) return;
    if (typeof window.__navigateAndSelectTab === 'function') {
      window.__navigateAndSelectTab(href, tabMatch);
    } else {
      window.location.href = href;
    }
  };

const resolveUserStatLink = (normTitle) => {
    if (
      normTitle.includes('gpa tich luy') ||
      normTitle.includes('gpa hoc ky truoc') ||
      normTitle.includes('gpa hk truoc')
    ) {
      return { href: '/sinh-vien/bang-diem', tabMatch: null };
    }
    if (
      normTitle.includes('tc tich luy') ||
      normTitle.includes('tin chi tich luy')
    ) {
      return { href: '/sinh-vien/bang-diem', tabMatch: 'Theo CTĐT' };
    }
    if (normTitle.includes('diem ren luyen')) {
      return { href: '/sinh-vien/diem-ren-luyen', tabMatch: null };
    }
    if (
      normTitle.includes('dich vu dang xu ly') ||
      normTitle.includes('dich vu')
    ) {
      return { href: '/sinh-vien/ho-tro', tabMatch: null };
    }
    return null;
  };

  const extractProgressPercent = (statBlock, descText) => {
    if (statBlock) {
      const bar = statBlock.querySelector('[role="progressbar"] > div, [style*="width:"]');
      if (bar) {
        const inlineWidth = bar.style?.width || '';
        const pctMatch = inlineWidth.match(/([0-9]+(?:\.[0-9]+)?)%/);
        if (pctMatch) {
          const val = Number(pctMatch[1]);
          if (!Number.isNaN(val)) return Math.max(0, Math.min(100, val));
        }
      }
      const progressEl = statBlock.querySelector('[role="progressbar"]');
      if (progressEl) {
        const ariaNow = Number(progressEl.getAttribute('aria-valuenow'));
        const ariaMax = Number(progressEl.getAttribute('aria-valuemax') || '100');
        if (!Number.isNaN(ariaNow) && ariaMax > 0) {
          return Math.max(0, Math.min(100, (ariaNow / ariaMax) * 100));
        }
      }
    }
    const descMatch = (descText || '').match(/([0-9]+(?:\.[0-9]+)?)%/);
    if (descMatch) {
      const val = Number(descMatch[1]);
      if (!Number.isNaN(val)) return Math.max(0, Math.min(100, val));
    }
    return null;
  };

  const sanitizeStatItem = (item) => {
    if (!item) return null;
    const title = String(item.title || 'Chỉ số').replace(/\s+/g, ' ').trim();
    let value = String(item.value ?? '').replace(/\s+/g, ' ').trim();
    let desc = String(item.desc ?? '').replace(/\s+/g, ' ').trim();
    let progress = typeof item.progress === 'number' && !Number.isNaN(item.progress) ? item.progress : null;

    const normTitle = normalizeText(title);
    const normVal = normalizeText(value);
    const normDesc = normalizeText(desc);

    const isPlaceholderValue =
      !value ||
      value === '-' ||
      value === '--' ||
      value === '\u2014' ||
      normVal === 'n/a' ||
      normVal === 'null' ||
      normVal === 'undefined' ||
      normVal.includes('chua co du lieu') ||
      normVal === 'chua co';

    let isUnavailable = isPlaceholderValue;

    if (!isUnavailable && normTitle.includes('gpa')) {
      const numericGpa = Number.parseFloat(value.replace(',', '.'));
      if (!Number.isNaN(numericGpa) && numericGpa <= 0) {
        isUnavailable = true;
      }
    }

    if (!isUnavailable && normTitle.includes('diem ren luyen')) {
      const numericDrl = Number.parseFloat(value.replace(',', '.'));
      if (!Number.isNaN(numericDrl) && numericDrl <= 0 && (!desc || normDesc.includes('chua co'))) {
        isUnavailable = true;
      }
    }

    if (!isUnavailable && (normTitle.includes('tc tich luy') || normTitle.includes('tin chi tich luy'))) {
      const fractionMatch = value.match(/^([0-9]+(?:\.[0-9]+)?)\s*\/\s*([0-9]+(?:\.[0-9]+)?)$/);
      if (fractionMatch && Number.parseFloat(fractionMatch[1]) <= 0) {
        isUnavailable = true;
      }
    }

    if (isUnavailable) {
      value = '--';
      desc = 'Chưa có dữ liệu';
      progress = null;
    } else if (!desc && normTitle.includes('dich vu')) {
      desc = 'Chưa có yêu cầu đang xử lý';
    }

    return { title, value, desc, progress };
  };

const GPA_SCALE_STORAGE_KEY = 'uit_gpa_scale';
  const GPA_PREV_SCALE_STORAGE_KEY = 'uit_gpa_scale_prev';
  const GPA_SCALE_OPTIONS = [
    { value: '10', label: 'Thang điểm 10' },
    { value: '100', label: 'Thang điểm 100' },
    { value: '4', label: 'Thang điểm 4' },
    { value: 'letter', label: 'Thang điểm chữ' }
  ];

  // Bảng xếp loại và thang điểm tương ứng (cận dưới bao gồm, cận trên không bao gồm)
  const GPA_CONVERSION_TABLE = [
    { min: 9.0, gpa4: 4.0, letter: 'A+' }, // Xuất sắc (9,0 đến 10,0)
    { min: 8.0, gpa4: 3.5, letter: 'A' },  // Giỏi (8,0 đến cận 9,0)
    { min: 7.0, gpa4: 3.0, letter: 'B+' }, // Khá (7,0 đến cận 8,0)
    { min: 6.0, gpa4: 2.5, letter: 'B' },  // Trung bình khá (6,0 đến cận 7,0)
    { min: 5.0, gpa4: 2.0, letter: 'C' },  // Trung bình (5,0 đến cận 6,0)
    { min: 4.0, gpa4: 1.5, letter: 'D+' }, // Yếu (4,0 đến cận 5,0)
    { min: 3.0, gpa4: 1.0, letter: 'D' },  // Kém (3,0 đến cận 4,0)
    { min: 0.0, gpa4: 0.0, letter: 'F' }   // Dưới 3,0
  ];

  const getSavedGpaScale = (storageKey = GPA_SCALE_STORAGE_KEY) => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (GPA_SCALE_OPTIONS.some((opt) => opt.value === saved)) {
        return saved;
      }
    } catch {}
    return '10';
  };

  const saveGpaScale = (scale, storageKey = GPA_SCALE_STORAGE_KEY) => {
    if (!GPA_SCALE_OPTIONS.some((opt) => opt.value === scale)) return;
    try {
      localStorage.setItem(storageKey, scale);
    } catch {}
  };

  const parseGpa10 = (rawValue) => {
    const cleaned = String(rawValue ?? '')
      .replace(/\u00A0/g, ' ')
      .trim()
      .replace(',', '.');
    if (
      !cleaned ||
      cleaned === '-' ||
      cleaned === '--' ||
      cleaned === '\u2014'
    ) {
      return null;
    }
    const match = cleaned.match(
      /^([0-9]+(?:\.[0-9]+)?)(?:\s*\/\s*10(?:\.0+)?)?$/
    );
    if (!match) return null;
    const num = Number.parseFloat(match[1]);
    if (!Number.isFinite(num) || num <= 0 || num > 10) return null;
    return num;
  };

  const convertGpaFrom10 = (gpa10, scale) => {
    if (gpa10 === null) return null;
    const score = Math.round(gpa10 * 100) / 100;
    if (scale === '10') return score.toFixed(2);
    if (scale === '100') return (score * 10).toFixed(1);
    const tier =
      GPA_CONVERSION_TABLE.find((row) => score >= row.min) ||
      GPA_CONVERSION_TABLE[GPA_CONVERSION_TABLE.length - 1];
    if (scale === '4') return tier.gpa4.toFixed(2);
    return tier.letter;
  };

  const formatGpaDisplay = (rawValue, scale) => {
    const gpa10 = parseGpa10(rawValue);
    const converted = convertGpaFrom10(gpa10, scale);
    const scaleHint =
      scale === '10'
        ? '/10.00'
        : scale === '100'
          ? '/100'
          : scale === '4'
            ? '/4.00'
            : '';
    return {
      valueText: converted ?? '--',
      scaleHint
    };
  };

  const parseDrlScore = (rawValue) => {
    const cleaned = String(rawValue ?? '')
      .replace(/\u00A0/g, ' ')
      .trim()
      .replace(',', '.');
    if (
      !cleaned ||
      cleaned === '-' ||
      cleaned === '--' ||
      cleaned === '\u2014'
    ) {
      return null;
    }
    const match = cleaned.match(
      /^([0-9]+(?:\.[0-9]+)?)(?:\s*\/\s*100(?:\.0+)?)?$/
    );
    if (!match) return null;
    const num = Number.parseFloat(match[1]);
    if (!Number.isFinite(num) || num < 0 || num > 100) return null;
    return num;
  };

  const resolveStatProgress = (item, normTitle) => {
    if (typeof item.progress === 'number' && Number.isFinite(item.progress)) {
      return Math.max(0, Math.min(100, item.progress));
    }

    if (normTitle.includes('gpa')) {
      const gpa10 = parseGpa10(item.value);
      return gpa10 !== null ? Math.max(0, Math.min(100, (gpa10 / 10) * 100)) : 0;
    }

    if (normTitle.includes('diem ren luyen')) {
      const drl = parseDrlScore(item.value);
      return drl !== null ? Math.max(0, Math.min(100, drl)) : 0;
    }

    if (
      normTitle.includes('tc tich luy') ||
      normTitle.includes('tin chi tich luy')
    ) {
      const match = String(item.value || '').match(
        /^([0-9]+(?:\.[0-9]+)?)\s*\/\s*([0-9]+(?:\.[0-9]+)?)$/
      );
      if (match) {
        const current = Number.parseFloat(match[1]);
        const total = Number.parseFloat(match[2]);
        if (Number.isFinite(current) && Number.isFinite(total) && total > 0) {
          return Math.max(0, Math.min(100, (current / total) * 100));
        }
      }
      return 0;
    }

    return 0;
  };

  const createGpaIconSvg = (type) => {
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    if (type === 'swap') {
      ['M8 3 4 7l4 4', 'M4 7h16', 'm16 21 4-4-4-4', 'M20 17H4'].forEach((d) => {
        const path = document.createElementNS(svgNS, 'path');
        path.setAttribute('d', d);
        svg.appendChild(path);
      });
    } else {
      svg.classList.add('cd-gpa-option-check');
      const path = document.createElementNS(svgNS, 'path');
      path.setAttribute('d', 'M5 13l4 4L19 7');
      svg.appendChild(path);
    }

    return svg;
  };

  const closeAllGpaDropdowns = () => {
    document
      .querySelectorAll('.cd-user-stat-card-wrap.is-menu-open')
      .forEach((wrap) => {
        wrap.classList.remove('is-menu-open');
        wrap.querySelector('.cd-gpa-dropdown')?.classList.remove('is-open');
        wrap
          .querySelector('.cd-gpa-convert-btn')
          ?.setAttribute('aria-expanded', 'false');
      });
  };

  const ensureGpaDropdownGlobalListeners = () => {
    if (window.__uitGpaDropdownGlobalBound) return;
    window.__uitGpaDropdownGlobalBound = true;

    document.addEventListener('click', (e) => {
      if (e.target instanceof Element && e.target.closest('.cd-gpa-converter'))
        return;
      closeAllGpaDropdowns();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const openWrap = document.querySelector(
        '.cd-user-stat-card-wrap.is-menu-open'
      );
      if (!openWrap) return;
      closeAllGpaDropdowns();
      openWrap.querySelector('.cd-gpa-convert-btn')?.focus();
    });
  };

  const wrapGpaStatCard = (card, item, valueEl, options = {}) => {
    const {
      menuId = 'cd-gpa-scale-menu',
      storageKey = GPA_SCALE_STORAGE_KEY
    } = options;
    const shortTitle = String(item.title || 'GPA')
      .replace(/^điểm\s+/i, '')
      .trim();
    ensureGpaDropdownGlobalListeners();

    const wrap = document.createElement('div');
    wrap.className = 'cd-user-stat-card-wrap';

    const valueRowEl = document.createElement('div');
    valueRowEl.className = 'cd-gpa-value-row';

    const scaleHintEl = document.createElement('span');
    scaleHintEl.className = 'cd-gpa-scale-hint';

    if (valueEl && valueEl.parentNode) {
      valueEl.parentNode.insertBefore(valueRowEl, valueEl);
      valueRowEl.appendChild(valueEl);
      valueRowEl.appendChild(scaleHintEl);
    }

    const converter = document.createElement('div');
    converter.className = 'cd-gpa-converter';

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'cd-gpa-convert-btn';
    toggleBtn.setAttribute('aria-haspopup', 'listbox');
    toggleBtn.setAttribute('aria-expanded', 'false');
    toggleBtn.setAttribute('aria-controls', menuId);
    toggleBtn.setAttribute('aria-label', `Đổi thang điểm ${shortTitle}`);
    toggleBtn.title = `Đổi thang điểm ${shortTitle}`;
    toggleBtn.appendChild(createGpaIconSvg('swap'));

    const menu = document.createElement('div');
    menu.id = menuId;
    menu.className = 'cd-gpa-dropdown';
    menu.setAttribute('role', 'listbox');
    menu.setAttribute('aria-label', `Chọn thang điểm ${shortTitle}`);

    const optionButtons = [];

    const setOpen = (open) => {
      wrap.classList.toggle('is-menu-open', open);
      menu.classList.toggle('is-open', open);
      toggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    };

    const applyScale = (scale) => {
      const { valueText, scaleHint } = formatGpaDisplay(item.value, scale);
      if (valueEl) valueEl.textContent = valueText;

      if (scaleHint) {
        scaleHintEl.textContent = scaleHint;
        scaleHintEl.hidden = false;
        scaleHintEl.title =
          scale === '10'
            ? 'GPA trên thang điểm 10'
            : scale === '100'
              ? 'Quy đổi từ GPA thang 10 sang thang 100'
              : 'Quy đổi tham khảo từ GPA thang 10';
      } else {
        scaleHintEl.textContent = '';
        scaleHintEl.hidden = true;
        scaleHintEl.removeAttribute('title');
      }

      optionButtons.forEach((btn) => {
        const isActive = btn.dataset.scale === scale;
        btn.classList.toggle('is-active', isActive);
        btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
      });
    };

    GPA_SCALE_OPTIONS.forEach((opt) => {
      const optBtn = document.createElement('button');
      optBtn.type = 'button';
      optBtn.className = 'cd-gpa-option';
      optBtn.dataset.scale = opt.value;
      optBtn.setAttribute('role', 'option');
      optBtn.setAttribute('aria-selected', 'false');

      const labelSpan = document.createElement('span');
      labelSpan.textContent = opt.label;

      optBtn.appendChild(labelSpan);
      optBtn.appendChild(createGpaIconSvg('check'));

      optBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        saveGpaScale(opt.value, storageKey);
        applyScale(opt.value);
        setOpen(false);
        toggleBtn.focus();
      });

      optionButtons.push(optBtn);
      menu.appendChild(optBtn);
    });

    toggleBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const willOpen = !menu.classList.contains('is-open');
      closeAllGpaDropdowns();
      setOpen(willOpen);
    });

    converter.appendChild(toggleBtn);
    converter.appendChild(menu);

    wrap.appendChild(card);
    wrap.appendChild(converter);

    applyScale(getSavedGpaScale(storageKey));
    return wrap;
  };

  const renderUserStats = (statsList) => {
    const container = document.getElementById('cd-user-stats');
    const template = document.getElementById('cd-user-stat-card-template');
    if (!container || !template) return;
    container.replaceChildren();

    (statsList || []).forEach((rawItem) => {
      const item = sanitizeStatItem(rawItem);
      if (!item) return;

      const fragment = template.content.cloneNode(true);
      const card = fragment.querySelector('.cd-user-stat-card');
      const labelTextEl = fragment.querySelector('.cd-user-stat-label-text');
      const valueEl = fragment.querySelector('.cd-user-stat-value');
      const descEl = fragment.querySelector('.cd-user-stat-desc');
      const progressTrackEl = fragment.querySelector('.cd-user-stat-progress');
      const progressBarEl = fragment.querySelector('.cd-user-stat-progress-bar');

      const normTitle = normalizeText(item.title);

      if (labelTextEl) labelTextEl.textContent = item.title;
      if (valueEl) valueEl.textContent = item.value;

      if (descEl) {
        if (item.desc) {
          descEl.textContent = item.desc;
        } else {
          descEl.remove();
        }
      }

      if (progressTrackEl && progressBarEl) {
        const progress = resolveStatProgress(item, normTitle);
        progressBarEl.style.width = `${progress}%`;
      }

      const isGpaTichLuy = normTitle.includes('gpa tich luy');
      const isGpaHocKyTruoc =
        normTitle.includes('gpa hoc ky truoc') ||
        normTitle.includes('gpa hk truoc');
      const isGpaCard = isGpaTichLuy || isGpaHocKyTruoc;
      const isDrlCard = normTitle.includes('diem ren luyen');
      const linkConfig = resolveUserStatLink(normTitle);

      if (card && linkConfig) {
        card.classList.add('is-link');
        card.href = linkConfig.href;
        card.dataset.href = linkConfig.href;
        if (linkConfig.tabMatch) {
          card.dataset.tabMatch = linkConfig.tabMatch;
        }
        card.addEventListener('click', (e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          e.preventDefault();
          navigateToPortalTarget(linkConfig.href, linkConfig.tabMatch);
        });
      } else if (card) {
        card.removeAttribute('href');
        card.querySelector('.cd-link-arrow')?.remove();
      }

      if (card && isGpaCard) {
        const menuId = isGpaTichLuy
          ? 'cd-gpa-scale-menu-cumulative'
          : 'cd-gpa-scale-menu-prev';
        const storageKey = isGpaTichLuy
          ? GPA_SCALE_STORAGE_KEY
          : GPA_PREV_SCALE_STORAGE_KEY;
        container.appendChild(
          wrapGpaStatCard(card, item, valueEl, { menuId, storageKey })
        );
      } else {
        if (isDrlCard && valueEl && valueEl.parentNode) {
          const drlMatch = String(item.value ?? '')
            .replace(/\u00A0/g, ' ')
            .trim()
            .match(/^([0-9]+(?:[.,][0-9]+)?)(?:\s*\/\s*100(?:\.0+)?)?$/);
          if (drlMatch) {
            valueEl.textContent = drlMatch[1];
          }

          const valueRowEl = document.createElement('div');
          valueRowEl.className = 'cd-gpa-value-row';

          const scaleHintEl = document.createElement('span');
          scaleHintEl.className = 'cd-gpa-scale-hint';
          scaleHintEl.textContent = '/100';
          scaleHintEl.title = 'Điểm rèn luyện trên thang điểm 100';

          valueEl.parentNode.insertBefore(valueRowEl, valueEl);
          valueRowEl.appendChild(valueEl);
          valueRowEl.appendChild(scaleHintEl);
        }

        container.appendChild(fragment);
      }
    });
  };

  window.__renderCachedUserStats = () => {
    try {
      const cached = JSON.parse(sessionStorage.getItem('uit_user_stats'));
      if (Array.isArray(cached) && cached.length > 0) {
        renderUserStats(cached);
      }
    } catch {}
  };

  const bindScheduleWidgetLink = () => {
    const scheduleWidget = document.getElementById('cd-widget-schedule');
    if (!scheduleWidget || scheduleWidget.dataset.linkBound === '1') return;
    scheduleWidget.dataset.linkBound = '1';

    const href = scheduleWidget.dataset.href || '/sinh-vien/tkb';
    const tabMatch = scheduleWidget.dataset.tabMatch || 'Lịch tuần';

    scheduleWidget.addEventListener('click', (e) => {
      if (e.defaultPrevented) return;
      if (e.target instanceof Element && e.target.closest('a, button')) return;
      const selected = window.getSelection?.().toString().trim();
      if (selected) return;
      navigateToPortalTarget(href, tabMatch);
    });

    scheduleWidget.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        navigateToPortalTarget(href, tabMatch);
      }
    });
  };
  const copyTextToClipboard = async (text) => {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // Fallback bên dưới nếu trình duyệt chặn quyền clipboard
      }
    }

    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;';
    document.body.appendChild(textarea);
    textarea.select();

    try {
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      textarea.remove();
    }
  };

  const createMssvIconContainer = () => {
    const svgNS = 'http://www.w3.org/2000/svg';
    const wrap = document.createElement('span');
    wrap.className = 'cd-mssv-icon';
    wrap.setAttribute('aria-hidden', 'true');

    const copySvg = document.createElementNS(svgNS, 'svg');
    copySvg.setAttribute('viewBox', '0 0 24 24');
    copySvg.setAttribute('fill', 'none');
    copySvg.setAttribute('stroke', 'currentColor');
    copySvg.setAttribute('stroke-width', '2');
    copySvg.setAttribute('stroke-linecap', 'square');
    copySvg.setAttribute('stroke-linejoin', 'miter');
    copySvg.setAttribute('aria-hidden', 'true');
    copySvg.classList.add('cd-mssv-icon-copy');

    const frontRect = document.createElementNS(svgNS, 'rect');
    frontRect.setAttribute('x', '8');
    frontRect.setAttribute('y', '3');
    frontRect.setAttribute('width', '12');
    frontRect.setAttribute('height', '14');

    const backSheet = document.createElementNS(svgNS, 'path');
    backSheet.setAttribute('d', 'M4 8v13h12');

    copySvg.appendChild(frontRect);
    copySvg.appendChild(backSheet);

    const checkSvg = document.createElementNS(svgNS, 'svg');
    checkSvg.setAttribute('viewBox', '0 0 24 24');
    checkSvg.setAttribute('fill', 'none');
    checkSvg.setAttribute('stroke', 'currentColor');
    checkSvg.setAttribute('stroke-width', '2.2');
    checkSvg.setAttribute('stroke-linecap', 'square');
    checkSvg.setAttribute('stroke-linejoin', 'miter');
    checkSvg.setAttribute('aria-hidden', 'true');
    checkSvg.classList.add('cd-mssv-icon-check');

    const checkPath = document.createElementNS(svgNS, 'path');
    checkPath.setAttribute('d', 'M5 13l4.5 4.5L19 7');

    checkSvg.appendChild(checkPath);

    wrap.appendChild(copySvg);
    wrap.appendChild(checkSvg);
    return wrap;
  };

  const bindCopyMssv = () => {
    const metaContainer = document.getElementById('cd-user-meta');
    if (!metaContainer || metaContainer.dataset.copyMssvBound === '1') return;
    metaContainer.dataset.copyMssvBound = '1';

    const MSSV_REGEX = /^\d{7,10}$/;
    const copiedTimers = new WeakMap();

    const getMssvPill = (target) => {
      if (!(target instanceof Element)) return null;
      const pill = target.closest('.cd-user-meta-pill');
      if (!pill || !metaContainer.contains(pill)) return null;
      const text = (pill.dataset.mssv || pill.textContent || '').trim();
      return MSSV_REGEX.test(text) ? pill : null;
    };

    const syncMssvPills = () => {
      metaContainer.querySelectorAll('.cd-user-meta-pill').forEach((pill) => {
        const text = (pill.textContent || '').trim();
        const isMssv = MSSV_REGEX.test(text);
        const isFaculty = normalizeText(text).startsWith('khoa ');

        pill.classList.toggle('is-meta-hidden', isFaculty);
        if (isFaculty) {
          pill.setAttribute('aria-hidden', 'true');
        } else {
          pill.removeAttribute('aria-hidden');
        }

        if (isMssv) {
          const alreadyReady =
            pill.classList.contains('is-copyable') &&
            pill.dataset.mssv === text &&
            pill.querySelector('.cd-mssv-icon');
          if (alreadyReady) return;

          pill.classList.add('is-copyable');
          pill.dataset.mssv = text;
          pill.setAttribute('role', 'button');
          pill.setAttribute('tabindex', '0');
          pill.setAttribute('title', 'Nhấp để sao chép MSSV');
          pill.setAttribute('aria-label', `Sao chép mã số sinh viên ${text}`);

          if (!pill.querySelector('.cd-mssv-icon')) {
            pill.appendChild(createMssvIconContainer());
          }
        } else if (pill.classList.contains('is-copyable')) {
          pill.classList.remove('is-copyable', 'is-copied');
          pill.querySelector('.cd-mssv-icon')?.remove();
          delete pill.dataset.mssv;
          pill.removeAttribute('role');
          pill.removeAttribute('tabindex');
          pill.removeAttribute('title');
          pill.removeAttribute('aria-label');
        }
      });
    };

    const triggerCopy = async (pill) => {
      const mssv = (pill.dataset.mssv || pill.textContent || '').trim();
      if (!MSSV_REGEX.test(mssv)) return;

      const ok = await copyTextToClipboard(mssv);
      if (!ok) return;

      pill.classList.add('is-copied');

      const prevTimer = copiedTimers.get(pill);
      if (prevTimer) clearTimeout(prevTimer);
      copiedTimers.set(
        pill,
        setTimeout(() => {
          pill.classList.remove('is-copied');
        }, 1500)
      );
    };

    metaContainer.addEventListener('click', (e) => {
      const pill = getMssvPill(e.target);
      if (!pill) return;
      e.preventDefault();
      triggerCopy(pill);
    });

    metaContainer.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const pill = getMssvPill(e.target);
      if (!pill) return;
      e.preventDefault();
      triggerCopy(pill);
    });

    syncMssvPills();

    if (window.__uitMssvMetaObserver) {
      window.__uitMssvMetaObserver.disconnect();
    }
    const observer = new MutationObserver(() => syncMssvPills());
    observer.observe(metaContainer, {
      childList: true,
      subtree: true,
      characterData: true
    });
    window.__uitMssvMetaObserver = observer;
  };

  const WEEKDAYS_VI = [
    'Chủ Nhật',
    'Thứ Hai',
    'Thứ Ba',
    'Thứ Tư',
    'Thứ Năm',
    'Thứ Sáu',
    'Thứ Bảy'
  ];

  const formatVietnameseDate = (date = new Date()) => {
    const weekday = WEEKDAYS_VI[date.getDay()] || '';
    const dd = String(date.getDate()).padStart(2, '0');
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const yyyy = date.getFullYear();
    return `${weekday} \u00B7 ${dd}/${mm}/${yyyy}`;
  };

  const parseTimeRangeSeconds = (text) => {
    if (!text) return null;
    const match = String(text).match(
      /(\d{1,2})\s*[:hH]\s*(\d{2})\s*(?:-|–|\u2014|to|đến)\s*(\d{1,2})\s*[:hH]\s*(\d{2})/i
    );
    if (!match) return null;

    const startH = Number.parseInt(match[1], 10);
    const startM = Number.parseInt(match[2], 10);
    const endH = Number.parseInt(match[3], 10);
    const endM = Number.parseInt(match[4], 10);

    if (
      Number.isNaN(startH) || Number.isNaN(startM) ||
      Number.isNaN(endH) || Number.isNaN(endM) ||
      startH < 0 || startH > 23 || startM < 0 || startM > 59 ||
      endH < 0 || endH > 23 || endM < 0 || endM > 59
    ) {
      return null;
    }

    const startSeconds = startH * 3600 + startM * 60;
    const endSeconds = endH * 3600 + endM * 60;
    if (endSeconds <= startSeconds) return null;

    return { startSeconds, endSeconds };
  };

  const evaluateScheduleStatus = (range, now = new Date()) => {
    const nowSeconds = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
    if (nowSeconds < range.startSeconds) {
      return { status: 'upcoming', label: 'Chưa học' };
    }
    if (nowSeconds < range.endSeconds) {
      return { status: 'ongoing', label: 'Đang học' };
    }
    return { status: 'completed', label: 'Đã học' };
  };

  const findScheduleDotAnchor = (li) => {
    const leafCandidates = Array.from(li.querySelectorAll('p, span, div, code, strong')).filter(
      (el) => el.children.length === 0 && (el.textContent || '').trim().length > 0
    );

    const fullClassCodeEl = leafCandidates.find((el) =>
      /^[A-Z]{2,6}\d{2,4}(?:\.[A-Z0-9]+)+$/i.test((el.textContent || '').trim())
    );
    if (fullClassCodeEl) return fullClassCodeEl;

    const shortClassCodeEl = leafCandidates.find((el) =>
      /^[A-Z]{2,6}\d{2,4}$/i.test((el.textContent || '').trim())
    );
    if (shortClassCodeEl) return shortClassCodeEl;

    return leafCandidates[0] || null;
  };

  const applyScheduleStatusToItem = (li, now) => {
    li.querySelectorAll('.cd-tkb-status-dot').forEach((dot) => dot.remove());
    li.querySelectorAll('.cd-tkb-code-with-dot').forEach((el) => el.classList.remove('cd-tkb-code-with-dot'));

    const range = parseTimeRangeSeconds(li.textContent || '');
    if (!range) {
      li.removeAttribute('data-tkb-status');
      return;
    }

    const { status, label } = evaluateScheduleStatus(range, now);
    li.dataset.tkbStatus = status;
    li.title = label;

    li.querySelectorAll('span[class*="rounded-full"], div[class*="rounded-full"]').forEach((el) => {
      if ((el.textContent || '').trim() === '' && el.children.length === 0) {
        el.style.display = 'none';
      }
    });

    const anchor = findScheduleDotAnchor(li);
    if (anchor) {
      anchor.classList.add('cd-tkb-code-with-dot');
      const dot = document.createElement('span');
      dot.className = 'cd-tkb-status-dot';
      dot.dataset.status = status;
      dot.title = label;
      dot.setAttribute('aria-label', label);
      anchor.appendChild(dot);
    }
  };

  const updateScheduleStatuses = () => {
    const now = new Date();
    const dateEl = document.getElementById('cd-schedule-date');
    if (dateEl) {
      dateEl.textContent = formatVietnameseDate(now);
    }

    const scheduleContainer = document.getElementById('cd-schedule-content');
    if (!scheduleContainer) return;

    scheduleContainer.querySelectorAll('li').forEach((li) => {
      applyScheduleStatusToItem(li, now);
    });
  };

  const startScheduleStatusTicker = () => {
    if (window.__uitScheduleStatusTimer) {
      clearInterval(window.__uitScheduleStatusTimer);
      window.__uitScheduleStatusTimer = null;
    }
    updateScheduleStatuses();
    window.__uitScheduleStatusTimer = setInterval(() => {
      if (!document.getElementById('cd-schedule-content')) {
        clearInterval(window.__uitScheduleStatusTimer);
        window.__uitScheduleStatusTimer = null;
        return;
      }
      updateScheduleStatuses();
    }, 15000);
  };

  const ensureMakeupBadgeStyles = () => {
    if (document.getElementById('cd-tkb-makeup-style')) return;
    const style = document.createElement('style');
    style.id = 'cd-tkb-makeup-style';
    style.textContent = `
      .cd-tkb-makeup-badge {
        background: rgba(245, 158, 11, 0.14);
        color: #b45309;
        border-color: rgba(245, 158, 11, 0.34);
      }
      html.dark .cd-tkb-makeup-badge,
      [data-theme="dark"] .cd-tkb-makeup-badge {
        background: rgba(251, 191, 36, 0.16);
        color: #fbbf24;
        border-color: rgba(251, 191, 36, 0.36);
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  };

  const isMakeupTiet = (tiet) => {
    if (!tiet || typeof tiet !== 'object') return false;
    if (tiet.hocBu === true || tiet.isHocBu === true || tiet.hocBu === 1 || tiet.isHocBu === 1) {
      return true;
    }
    const candidates = [tiet.loai, tiet.loaiLich, tiet.trangThai, tiet.ghiChu];
    return candidates.some((val) => {
      const norm = normalizeText(val);
      return norm === 'hoc_bu' || norm === 'hoc bu' || norm.includes('hoc bu') || norm.includes('hoc_bu');
    });
  };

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
    11: { start: '16:55', end: '17:40' },
    12: { start: '17:45', end: '18:30' },
    13: { start: '18:30', end: '19:15' }
  };

  const TKB_METHOD_LABELS = {
    LT: 'LÝ THUYẾT',
    HT1: 'THỰC HÀNH 1',
    HT2: 'THỰC HÀNH 2',
    TH: 'THỰC HÀNH',
    TT: 'TRỰC TUYẾN',
    ONLINE: 'TRỰC TUYẾN',
    DA: 'ĐỒ ÁN',
    KLTN: 'KHÓA LUẬN TỐT NGHIỆP',
    TTTN: 'THỰC TẬP TỐT NGHIỆP'
  };

  const CANCELLED_TKB_STATUSES = new Set([
    'nghi',
    'cancelled',
    'canceled',
    'off',
    'holiday'
  ]);

  const formatMethodCodeLabel = (methodCode) => {
    const code = String(methodCode || '').replace(/[\s\u00A0]+/g, '').toUpperCase();
    if (!code) return '';
    return TKB_METHOD_LABELS[code] || code;
  };

  const formatLecturerName = (raw) => {
    const cleaned = String(raw || '').replace(/[\s\u00A0]+/g, ' ').trim();
    if (!cleaned) return '';
    return cleaned.replace(/^(?:(?:PGS|GS)\.?\s*)?(?:TS|ThS|CN|KS|GV)\.?\s+/i, '').trim() || cleaned;
  };

  const parseLocalYmd = (ymd) => {
    const match = String(ymd || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return null;
    const year = Number.parseInt(match[1], 10);
    const month = Number.parseInt(match[2], 10);
    const day = Number.parseInt(match[3], 10);
    if (Number.isNaN(year) || Number.isNaN(month) || Number.isNaN(day)) return null;
    return new Date(year, month - 1, day);
  };

  const toLocalYmdString = (date) => {
    const yyyy = date.getFullYear();
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const dd = String(date.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  };

  const getWeekStartYmd = (date = new Date()) => {
    const local = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const day = local.getDay();
    const diffToMonday = day === 0 ? -6 : 1 - day;
    local.setDate(local.getDate() + diffToMonday);
    return toLocalYmdString(local);
  };

  const isHolidayDate = (payload, todayStr) => {
    const holidays = Array.isArray(payload?.ngayLe) ? payload.ngayLe : [];
    return holidays.some((entry) => {
      if (typeof entry === 'string') return entry.slice(0, 10) === todayStr;
      if (entry && typeof entry === 'object') {
        const rawDate = entry.ngay || entry.date || entry.ngayLe || '';
        return String(rawDate).slice(0, 10) === todayStr;
      }
      return false;
    });
  };

  const isCachedTkbFreshForDate = (payload, now = new Date()) => {
    if (!payload || !Array.isArray(payload.tiets)) return false;
    const startOfWeekStr = String(payload.startOfWeek || payload._requestedStartDate || '').trim();
    if (!startOfWeekStr) return true;
    const weekStart = parseLocalYmd(startOfWeekStr);
    if (!weekStart) return true;
    const todayLocal = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diffDays = Math.floor((todayLocal.getTime() - weekStart.getTime()) / 86400000);
    return diffDays >= 0 && diffDays < 7;
  };

  const buildTodayScheduleItems = (payload, now = new Date()) => {
    const tiets = Array.isArray(payload?.tiets) ? payload.tiets : [];
    if (tiets.length === 0) return [];

    const todayStr = toLocalYmdString(now);
    if (isHolidayDate(payload, todayStr)) return [];

    const jsDay = now.getDay();
    const todayThuList = jsDay === 0 ? [8, 1] : [jsDay + 1];
    const seenIds = new Set();
    const items = [];

    tiets.forEach((tiet) => {
      if (!tiet || typeof tiet !== 'object') return;

      const status = String(tiet.trangThai || '').trim().toLowerCase();
      if (status && CANCELLED_TKB_STATUSES.has(status)) return;

      const rawNgay = String(tiet.ngay || '').trim();
      if (rawNgay) {
        if (rawNgay.slice(0, 10) !== todayStr) return;
      } else {
        const thu = Number(tiet.thu);
        if (!todayThuList.includes(thu)) return;
      }

      const id = String(tiet.id || '').trim();
      if (id) {
        if (seenIds.has(id)) return;
        seenIds.add(id);
      }

      const startPeriod = Number(tiet.tietBatDau);
      const endPeriod = Number(tiet.tietKetThuc || startPeriod);
      if (!Number.isFinite(startPeriod) || startPeriod <= 0) return;

      const startInfo = TKB_PERIOD_TIMES[startPeriod];
      const endInfo = TKB_PERIOD_TIMES[endPeriod] || startInfo;
      const timeRange = startInfo && endInfo ? `${startInfo.start} – ${endInfo.end}` : '';
      const periodLabel = endPeriod > startPeriod
        ? `Tiết ${startPeriod}–${endPeriod}`
        : `Tiết ${startPeriod}`;

      const subjectName = String(tiet.tenMonHoc || tiet.maLop || tiet.maMonHoc || 'Môn học')
        .replace(/[\s\u00A0]+/g, ' ')
        .trim();
      const classCode = String(tiet.maLop || '')
        .replace(/[\s\u00A0]+/g, '')
        .trim();
      const methodLabel = formatMethodCodeLabel(tiet.hinhThuc);
      const room = String(tiet.phong || '').replace(/[\s\u00A0]+/g, ' ').trim();
      const lecturer = formatLecturerName(tiet.tenGiangVien);
      const isMakeup = isMakeupTiet(tiet);

      items.push({
        startPeriod,
        endPeriod,
        timeRange,
        periodLabel,
        subjectName,
        classCode,
        methodLabel,
        isMakeup,
        room,
        lecturer
      });
    });

    items.sort((a, b) => {
      if (a.startPeriod !== b.startPeriod) return a.startPeriod - b.startPeriod;
      if (a.endPeriod !== b.endPeriod) return a.endPeriod - b.endPeriod;
      return a.classCode.localeCompare(b.classCode);
    });

    return items;
  };

  const renderScheduleEmptyMessage = (container, text) => {
    const emptyTemplate = document.getElementById('cd-tkb-empty-template');
    container.replaceChildren();
    if (emptyTemplate) {
      const fragment = emptyTemplate.content.cloneNode(true);
      const p = fragment.querySelector('.cd-tkb-empty');
      if (p) p.textContent = text;
      container.appendChild(fragment);
    } else {
      const p = document.createElement('p');
      p.className = 'cd-tkb-empty';
      p.textContent = text;
      container.appendChild(p);
    }
  };

  const renderTodayScheduleFromApi = (payload) => {
    const container = document.getElementById('cd-schedule-content');
    const itemTemplate = document.getElementById('cd-tkb-item-template');
    if (!container) return;

    const now = new Date();
    const items = buildTodayScheduleItems(payload, now);

    if (items.length === 0 || !itemTemplate) {
      renderScheduleEmptyMessage(container, 'Hôm nay bạn không có lịch học.');
      startScheduleStatusTicker();
      return;
    }

    container.replaceChildren();
    const listEl = document.createElement('ul');
    listEl.className = 'cd-tkb-list';

    items.forEach((item) => {
      const fragment = itemTemplate.content.cloneNode(true);
      const liEl = fragment.querySelector('.cd-tkb-item');
      const timeRangeEl = fragment.querySelector('.cd-tkb-time-range');
      const timeTextEl = fragment.querySelector('.cd-tkb-time-text');
      const periodEl = fragment.querySelector('.cd-tkb-period-text');
      const subjectEl = fragment.querySelector('.cd-tkb-subject-name');
      const codeEl = fragment.querySelector('.cd-tkb-class-code');
      const metaRow = fragment.querySelector('.cd-tkb-item-meta-row');
      const badgeEl = fragment.querySelector('.cd-tkb-method-badge');
      const roomEl = fragment.querySelector('.cd-tkb-meta-room');
      const lecturerEl = fragment.querySelector('.cd-tkb-meta-lecturer');

      if (item.timeRange && timeTextEl) {
        timeTextEl.textContent = item.timeRange;
      } else {
        timeRangeEl?.remove();
      }

      if (periodEl) periodEl.textContent = item.periodLabel;
      if (subjectEl) subjectEl.textContent = item.subjectName;

      if (item.classCode && codeEl) {
        codeEl.textContent = item.classCode;
      } else {
        codeEl?.remove();
      }

      if (item.methodLabel && badgeEl) {
        badgeEl.textContent = item.methodLabel;
      } else {
        badgeEl?.remove();
      }

      if (item.isMakeup && metaRow) {
        ensureMakeupBadgeStyles();
        if (liEl) liEl.dataset.tkbMakeup = '1';
        const makeupBadge = document.createElement('span');
        makeupBadge.className = 'cd-tkb-method-badge cd-tkb-makeup-badge';
        makeupBadge.textContent = 'HỌC BÙ';
        const activeMethodBadge = metaRow.querySelector('.cd-tkb-method-badge');
        if (activeMethodBadge) {
          activeMethodBadge.insertAdjacentElement('afterend', makeupBadge);
        } else {
          metaRow.prepend(makeupBadge);
        }
      }

      if (item.room && roomEl) {
        const roomText = roomEl.querySelector('.cd-tkb-meta-text');
        if (roomText) roomText.textContent = item.room;
      } else {
        roomEl?.remove();
      }

      if (item.lecturer && lecturerEl) {
        const lecturerText = lecturerEl.querySelector('.cd-tkb-meta-text');
        if (lecturerText) lecturerText.textContent = item.lecturer;
      } else {
        lecturerEl?.remove();
      }

      if (metaRow && !item.methodLabel && !item.isMakeup && !item.room && !item.lecturer) {
        metaRow.hidden = true;
      }

      listEl.appendChild(fragment);
    });

    container.appendChild(listEl);
    startScheduleStatusTicker();
  };

  window.__clearTkbCache = () => {
    window.__uitTkbCache = null;
    window.__uitTkbInFlight = null;
    try {
      sessionStorage.removeItem('uit_tkb_cache');
      sessionStorage.removeItem('uit_tkb_dang_ky_cache');
    } catch {}
  };

  window.__clearTkbDangKyCache = window.__clearTkbCache;

  const extractSemesterParamsFromNextFlight = () => {
    if (!Array.isArray(window.__next_f)) return null;
    const flightText = window.__next_f
      .map((entry) => (Array.isArray(entry) && typeof entry[1] === 'string' ? entry[1] : ''))
      .join('\n');
    if (!flightText) return null;

    const yearIdMatch = flightText.match(/"yearId"\s*:\s*(\d+)/);
    const namHocMatch = flightText.match(/"namHoc"\s*:\s*(\d{4})/);
    const hocKyMatch = flightText.match(/"hocKy"\s*:\s*([123])/);
    if (!yearIdMatch || !namHocMatch || !hocKyMatch) return null;

    return {
      hocKy: hocKyMatch[1],
      namHoc: namHocMatch[1],
      yearId: yearIdMatch[1]
    };
  };

  const deriveDefaultSemesterParams = (now = new Date()) => {
    const year = now.getFullYear();
    const month = now.getMonth() + 1;
    const namHoc = month === 1 ? year - 1 : year;
    const hocKy = (month >= 9 || month === 1) ? 1 : (month <= 6 ? 2 : 3);
    const yearId = namHoc - 1979;
    return {
      hocKy: String(hocKy),
      namHoc: String(namHoc),
      yearId: String(yearId)
    };
  };

  const resolveTkbSemesterParams = (now = new Date()) => {
    const maxAgeMs = 21 * 86400000;
    const candidates = [window.__uitTkbSemesterParams];
    try {
      const raw = localStorage.getItem('uit_tkb_semester_params');
      if (raw) candidates.push(JSON.parse(raw));
    } catch {}

    for (const item of candidates) {
      if (
        item &&
        item.hocKy &&
        item.namHoc &&
        item.yearId &&
        (!item.savedAt || Date.now() - item.savedAt < maxAgeMs)
      ) {
        return {
          hocKy: String(item.hocKy),
          namHoc: String(item.namHoc),
          yearId: String(item.yearId)
        };
      }
    }

    const fromFlight = extractSemesterParamsFromNextFlight();
    if (fromFlight) return fromFlight;

    return deriveDefaultSemesterParams(now);
  };

  const requestTkbPayload = async ({ hocKy, namHoc, yearId, startDate }) => {
    const url = new URL('https://portal.uit.edu.vn/api/sinh-vien/tkb');
    url.searchParams.set('hocKy', String(hocKy));
    url.searchParams.set('namHoc', String(namHoc));
    url.searchParams.set('yearId', String(yearId));
    url.searchParams.set('startDate', String(startDate));

    const res = await fetch(url.toString(), {
      method: 'GET',
      credentials: 'include',
      headers: {
        'Accept': 'application/json'
      }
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
      throw new Error('Invalid TKB payload');
    }

    if (!data._requestedStartDate) {
      data._requestedStartDate = startDate;
    }

    const semParams = {
      hocKy: String(hocKy),
      namHoc: String(namHoc),
      yearId: String(yearId),
      savedAt: Date.now()
    };
    window.__uitTkbSemesterParams = semParams;
    window.__uitTkbCache = data;
    try {
      localStorage.setItem('uit_tkb_semester_params', JSON.stringify(semParams));
      sessionStorage.setItem('uit_tkb_cache', JSON.stringify(data));
    } catch {}

    return data;
  };

  const fetchTkb = (forceRefresh = false) => {
    if (window.__uitTkbInFlight) return window.__uitTkbInFlight;
    const now = new Date();
    if (!forceRefresh && isCachedTkbFreshForDate(window.__uitTkbCache, now)) {
      return Promise.resolve(window.__uitTkbCache);
    }

    const startDate = getWeekStartYmd(now);
    const primary = resolveTkbSemesterParams(now);

    const task = (async () => {
      try {
        return await requestTkbPayload({ ...primary, startDate });
      } catch (err) {
        if (err?.code === 'invalid_hocKy') {
          window.__uitTkbSemesterParams = null;
          try { localStorage.removeItem('uit_tkb_semester_params'); } catch {}

          const fallback = deriveDefaultSemesterParams(now);
          const candidateHocKys = [fallback.hocKy, '1', '2', '3'].filter(
            (hk, idx, arr) => hk !== primary.hocKy && arr.indexOf(hk) === idx
          );

          for (const altHocKy of candidateHocKys) {
            try {
              return await requestTkbPayload({
                hocKy: altHocKy,
                namHoc: fallback.namHoc,
                yearId: fallback.yearId,
                startDate
              });
            } catch {}
          }
        }
        throw err;
      }
    })().finally(() => {
      window.__uitTkbInFlight = null;
    });

    window.__uitTkbInFlight = task;
    return task;
  };

  window.__onNativeTkbFetched = (data) => {
    if (window.__uitTkbInFlight) return;
    if (!data || !Array.isArray(data.tiets)) return;
    if (!isCachedTkbFreshForDate(data, new Date())) return;
    if (!document.getElementById('cd-schedule-content')) return;
    renderTodayScheduleFromApi(data);
    window.__trangChuPopulated = true;
    window.__scheduleBootCurtainCheck?.();
  };

  const FALLBACK_SHORTCUTS = [
    { id: 'uit-portal', name: 'Cổng thông tin', url: 'https://portal.uit.edu.vn', icon: 'shortcut-portal.png', iconSrc: '' },
    { id: 'uit-drl', name: 'Điểm rèn luyện', url: 'https://drl.uit.edu.vn', icon: 'shortcut-drl.png', iconSrc: '' },
    { id: 'uit-dkhp', name: 'Đăng ký học phần', url: 'https://dkhp.uit.edu.vn', icon: 'shortcut-dkhp.png', iconSrc: '' },
    { id: 'uit-wecode', name: 'Website chính thức', url: 'https://uit.edu.vn', icon: 'shortcut-uit.png', iconSrc: '' },
    { id: 'uit-moodle', name: 'Moodle', url: 'https://courses.uit.edu.vn', icon: 'shortcut-moodle.png', iconSrc: '' },
    { id: 'uit-forum', name: 'Forum', url: 'https://forum.uit.edu.vn', icon: 'shortcut-forum.png', iconSrc: '' }
  ];

  const createFallbackShortcutIcon = () => {
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('cd-shortcut-fallback-svg');

    const circle = document.createElementNS(svgNS, 'circle');
    circle.setAttribute('cx', '12');
    circle.setAttribute('cy', '12');
    circle.setAttribute('r', '10');

    const line = document.createElementNS(svgNS, 'line');
    line.setAttribute('x1', '2');
    line.setAttribute('y1', '12');
    line.setAttribute('x2', '22');
    line.setAttribute('y2', '12');

    const path = document.createElementNS(svgNS, 'path');
    path.setAttribute('d', 'M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z');

    svg.appendChild(circle);
    svg.appendChild(line);
    svg.appendChild(path);
    return svg;
  };

  const renderWebShortcuts = () => {
    const container = document.getElementById('cd-shortcuts-content');
    const template = document.getElementById('cd-shortcut-item-template');
    if (!container || !template) return;

    const shortcuts = Array.isArray(window.__UIT_WEB_SHORTCUTS__) && window.__UIT_WEB_SHORTCUTS__.length > 0
      ? window.__UIT_WEB_SHORTCUTS__
      : FALLBACK_SHORTCUTS;

    container.replaceChildren();

    shortcuts.forEach((item) => {
      if (!item || !item.url) return;

      const fragment = template.content.cloneNode(true);
      const link = fragment.querySelector('.cd-shortcut-item');
      const iconBox = fragment.querySelector('.cd-shortcut-icon-box');
      const img = fragment.querySelector('.cd-shortcut-icon');
      const fallbackSvg = fragment.querySelector('.cd-shortcut-fallback-svg');
      const nameEl = fragment.querySelector('.cd-shortcut-name');

      if (!link) return;
      fallbackSvg?.remove();
      link.href = item.url;
      if (item.id) link.dataset.shortcutId = item.id;
      link.title = `${item.name || item.url} (${item.url})`;
      if (nameEl) nameEl.textContent = item.name || item.url;

      if (item.iconSrc && img) {
        img.src = item.iconSrc;
        img.addEventListener('error', () => {
          img.remove();
          iconBox?.appendChild(createFallbackShortcutIcon());
        }, { once: true });
      } else {
        img?.remove();
        iconBox?.appendChild(createFallbackShortcutIcon());
      }

      link.addEventListener('click', (e) => {
        if (window.__openInWebview) {
          try {
            const parsed = new URL(item.url);
            const isNative =
              parsed.hostname === 'sso.uit.edu.vn' ||
              (parsed.hostname === 'portal.uit.edu.vn' &&
                (parsed.pathname.startsWith('/trang-chu') ||
                  parsed.pathname.startsWith('/sinh-vien') ||
                  parsed.pathname.startsWith('/login') ||
                  parsed.pathname.startsWith('/api/auth')));
            if (!isNative) {
              e.preventDefault();
              window.__openInWebview(item.url, item.name || item.url);
            }
          } catch {}
        }
      });

      container.appendChild(fragment);
    });
  };

  window.__renderTrangChuView = () => {
    window.__trangChuPopulated = false;

    const reactRightColumn = document.querySelector('body > div.flex.min-h-screen > div.flex.min-w-0.flex-1');
    if (!reactRightColumn || !window.__UIT_TRANG_CHU_HTML__) return;

    let customView = document.getElementById('cd-trang-chu-view');
    if (!customView) {
      customView = document.createElement('div');
      customView.id = 'cd-trang-chu-view';
      reactRightColumn.appendChild(customView);
    }

    const populateFromDom = () => {
      const originalStats = document.querySelectorAll('main#main-content section[aria-label="Chỉ số tổng quan"] > div');
      if (originalStats.length === 0) return false;

      customView.innerHTML = window.__UIT_TRANG_CHU_HTML__;

      if (window.__bindTrangChuControls) {
        window.__bindTrangChuControls();
      }
      window.__syncGradeLootboxButton?.();
      bindScheduleWidgetLink();
      bindCopyMssv();

let gpaTichLuy = null;
      let gpaHocKyTruoc = null;
      let tcTichLuy = null;
      let diemRenLuyen = null;
      const fallbackStats = [];

      originalStats.forEach((statBlock) => {
        const title = (
          statBlock.querySelector('p.uppercase')?.textContent || 'Chỉ số'
        ).trim();
        const value = (
          statBlock.querySelector('.text-2xl, .text-lg')?.textContent || '--'
        ).trim();
        const desc = (
          statBlock.querySelector(
            'p.text-xs.text-muted-foreground:not(.uppercase)'
          )?.textContent || ''
        ).trim();
        const progress = extractProgressPercent(statBlock, desc);
        const normTitle = normalizeText(title);

        if (
          normTitle.includes('dich vu dang xu ly') ||
          normTitle.includes('dich vu')
        ) {
          return;
        }

        const item = sanitizeStatItem({ title, value, desc, progress });

        if (normTitle.includes('gpa tich luy')) {
          gpaTichLuy = { ...item, title: 'Điểm GPA tích lũy' };
        } else if (
          normTitle.includes('gpa hoc ky truoc') ||
          normTitle.includes('gpa hk truoc')
        ) {
          gpaHocKyTruoc = { ...item, title: 'Điểm GPA học kỳ trước' };
        } else if (
          normTitle.includes('tc tich luy') ||
          normTitle.includes('tin chi tich luy')
        ) {
          tcTichLuy = item;
        } else if (normTitle.includes('diem ren luyen')) {
          diemRenLuyen = item;
        } else {
          fallbackStats.push(item);
        }
      });

      if (!gpaHocKyTruoc) {
        gpaHocKyTruoc = sanitizeStatItem({
          title: 'Điểm GPA học kỳ trước',
          value: '--',
          desc: 'Chưa có dữ liệu',
          progress: null
        });
      }

      const userStats = [
        gpaTichLuy,
        gpaHocKyTruoc,
        tcTichLuy,
        diemRenLuyen
      ].filter(Boolean);
      
      try {
        sessionStorage.setItem('uit_user_stats', JSON.stringify(userStats));
      } catch {}
      renderUserStats(userStats);

      const statGrid = document.getElementById('cd-stats-grid');
      const cardTemplate = document.getElementById('cd-stat-card-template');
      if (statGrid && cardTemplate && fallbackStats.length > 0) {
        fallbackStats.forEach((rawFallback) => {
          const { title, value, desc } = sanitizeStatItem(rawFallback);
          const fragment = cardTemplate.content.cloneNode(true);
          fragment.querySelector('h4').textContent = title;
          fragment.querySelector('h2').textContent = value;
          fragment.querySelector('p').textContent = desc;
          statGrid.appendChild(fragment);
        });
      }

      const extractWidgetContent = (titleSubstring, targetId) => {
        const heading = Array.from(document.querySelectorAll('main#main-content .font-heading'))
          .find(h => h.textContent.includes(titleSubstring));
        const section = heading ? heading.closest('.rounded-xl') : null;
        const target = document.getElementById(targetId);

        if (section && target) {
          section.querySelectorAll(':scope > div:not(:first-child)')
            .forEach(part => target.appendChild(part.cloneNode(true)));
        }
      };

      extractWidgetContent('Thông báo từ nhà trường', 'cd-announcements-content');
      renderWebShortcuts();

      const renderToken = (window.__uitTrangChuRenderToken || 0) + 1;
      window.__uitTrangChuRenderToken = renderToken;

      const now = new Date();
      let cachedTkb = isCachedTkbFreshForDate(window.__uitTkbCache, now)
        ? window.__uitTkbCache
        : null;
      if (!cachedTkb) {
        try {
          const rawCachedTkb = sessionStorage.getItem('uit_tkb_cache');
          if (rawCachedTkb) {
            const parsedCachedTkb = JSON.parse(rawCachedTkb);
            if (isCachedTkbFreshForDate(parsedCachedTkb, now)) {
              cachedTkb = parsedCachedTkb;
              window.__uitTkbCache = parsedCachedTkb;
            }
          }
        } catch {}
      }

      const markTrangChuReady = () => {
        if (window.__uitTrangChuRenderToken !== renderToken) return;
        window.__trangChuPopulated = true;
        if (window.__scheduleBootCurtainCheck) {
          window.__scheduleBootCurtainCheck();
        }
      };

      if (cachedTkb) {
        renderTodayScheduleFromApi(cachedTkb);
        markTrangChuReady();
      } else {
        const scheduleEl = document.getElementById('cd-schedule-content');
        if (scheduleEl) {
          renderScheduleEmptyMessage(scheduleEl, 'Đang tải thời khóa biểu...');
        }
        startScheduleStatusTicker();
      }

      fetchTkb()
        .then((freshTkb) => {
          if (window.__uitTrangChuRenderToken !== renderToken) return;
          renderTodayScheduleFromApi(freshTkb);
          markTrangChuReady();
        })
        .catch(() => {
          if (window.__uitTrangChuRenderToken !== renderToken) return;
          if (!cachedTkb) {
            const scheduleEl = document.getElementById('cd-schedule-content');
            if (scheduleEl) scheduleEl.replaceChildren();
            extractWidgetContent('Thời khóa biểu', 'cd-schedule-content');
            startScheduleStatusTicker();
          }
          markTrangChuReady();
        });

      return true;
    };

    if (!populateFromDom()) {
      const targetNode = document.body || document.documentElement;
      const observer = new MutationObserver(() => {
        if (populateFromDom()) observer.disconnect();
      });
      observer.observe(targetNode, { childList: true, subtree: true });
    }
  };

  if (window.__updateCustomRouteState) {
    window.__updateCustomRouteState();
  }
})();