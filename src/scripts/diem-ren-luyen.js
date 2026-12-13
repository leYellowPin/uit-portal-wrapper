(() => {
  if (window.__uitDrlModuleInitialized) return;
  window.__uitDrlModuleInitialized = true;

  const SESSION_CACHE_KEY = 'uit_drl_html_cache_v2';
  const LEGACY_SESSION_CACHE_KEY = 'uit_drl_html_cache_v1';
  const RETURN_ROUTE_KEY = 'uit_post_login_redirect';
  const CACHE_TTL_MS = 5 * 60 * 1000;
  const RETURN_ROUTE_TTL_MS = 10 * 60 * 1000;
  const DRL_ASSET_BASE = 'https://drl.uit.edu.vn';
  const DRL_ROUTE = '/sinh-vien/diem-ren-luyen';
  const CHEVRON_SVG =
    '<svg class="cd-drl-chevron" viewBox="0 0 24 24" width="16" height="16" fill="none" ' +
    'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="m9 18 6-6-6-6"></path></svg>';

  let isFetching = false;
  let hasVisibleContent = false;
  let isFilterBusy = false;
  let optionsRequestId = 0;
  let dataEpoch = 0;
  let lastFetchedAt = 0;

  const normalizeRoutePath = (path) => String(path || '').replace(/\/+$/, '') || '/';

  const isAuthPath = (path) =>
    path.startsWith('/login') || path.startsWith('/api/auth') || path.startsWith('/sso');

  const setReturnRoute = (route) => {
    try {
      sessionStorage.setItem(
        RETURN_ROUTE_KEY,
        JSON.stringify({ route, expiresAt: Date.now() + RETURN_ROUTE_TTL_MS })
      );
    } catch {}
  };

  const consumeReturnRoute = () => {
    try {
      const raw = sessionStorage.getItem(RETURN_ROUTE_KEY);
      if (!raw) return '';
      sessionStorage.removeItem(RETURN_ROUTE_KEY);

      const parsed = JSON.parse(raw);
      if (
        !parsed ||
        typeof parsed.route !== 'string' ||
        !Number.isFinite(Number(parsed.expiresAt)) ||
        Date.now() > Number(parsed.expiresAt)
      ) {
        return '';
      }

      return parsed.route;
    } catch {
      return '';
    }
  };

  const isReloadNavigation = () => {
    try {
      const entries = performance.getEntriesByType?.('navigation');
      return Boolean(entries && entries[0]?.type === 'reload');
    } catch {
      return false;
    }
  };

  const getCurrentProfileMssv = () => {
    try {
      const profile = JSON.parse(sessionStorage.getItem('uit_user_profile') || 'null');
      const meta = String(profile?.meta || '');
      const match = meta.match(/\b(\d{8})\b/);
      if (match) return match[1];
    } catch {}
    return '';
  };

  const isAuthErrorCode = (code) =>
    ['MISSING_CREDENTIALS', 'MISMATCHED_CREDENTIALS', 'AUTH_FAILED'].includes(String(code || ''));

  const readCachedDrl = () => {
    try {
      const raw = sessionStorage.getItem(SESSION_CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.html !== 'string' || !parsed.html) return null;

      const currentMssv = getCurrentProfileMssv();
      if (!currentMssv || !parsed.mssv || currentMssv !== parsed.mssv) return null;

      const fetchedAt = Number(parsed.fetchedAt);
      if (!Number.isFinite(fetchedAt) || Date.now() - fetchedAt > CACHE_TTL_MS) {
        sessionStorage.removeItem(SESSION_CACHE_KEY);
        return null;
      }

      return parsed;
    } catch {
      return null;
    }
  };

  const writeCachedDrl = (payload) => {
    try {
      sessionStorage.setItem(
        SESSION_CACHE_KEY,
        JSON.stringify({
          html: payload.html || '',
          fetchedAt: payload.fetchedAt || Date.now(),
          mssv: payload.mssv || getCurrentProfileMssv() || ''
        })
      );
    } catch {}
  };

  const clearCachedDrl = () => {
    try {
      sessionStorage.removeItem(SESSION_CACHE_KEY);
      sessionStorage.removeItem(LEGACY_SESSION_CACHE_KEY);
    } catch {}
  };

  const sanitizeRawDrlHtml = (rawHtml) => {
    // Escape raw "<Khoa/Phòng/Ban..." text from DRL HTML so DOMParser does not parse it as an element.
    return String(rawHtml || '').replace(/<(?=[A-ZÀ-Ỹ][^<>]{0,120}\/)/g, '&lt;');
  };

  const cleanLegacyMarkup = (root) => {
    root
      .querySelectorAll('base, area, script, style, link, iframe, object, embed, meta, br, input[type="hidden"], #user-login-form, #search-block-form')
      .forEach((el) => el.remove());

    root.querySelectorAll('.messages').forEach((el) => el.classList.add('cd-drl-messages'));

    // Keep the score filter form (its submission is intercepted) but make it inert.
    // Unwrap any other form so imported markup cannot navigate the wrapper window.
    for (const form of Array.from(root.querySelectorAll('form'))) {
      const isFilterForm = Boolean(
        form.querySelector('[name="xemdiem_loaibangdiem"], [name="xemdiem_bangdiem"]')
      );

      if (isFilterForm) {
        form.removeAttribute('action');
        form.removeAttribute('method');
        form.removeAttribute('target');
        form.setAttribute('autocomplete', 'off');
        form.setAttribute('data-drl-filter-form', '1');

        // The list now reloads automatically when a filter changes.
        form.querySelectorAll('input[type="submit"], button[type="submit"]').forEach((button) => {
          const labels = [button.value, button.textContent]
            .map((label) => String(label || '').trim())
            .filter(Boolean);
          if (labels.some((label) => /^xem(?:\s|$)/i.test(label))) button.remove();
        });
        continue;
      }

      const replacement = document.createElement('div');
      while (form.firstChild) replacement.appendChild(form.firstChild);
      form.replaceWith(replacement);
    }

    root.querySelectorAll('*').forEach((el) => {
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        if (
          name.startsWith('on') ||
          [
            'bgcolor',
            'border',
            'cellpadding',
            'cellspacing',
            'target',
            'formaction',
            'action',
            'ping',
            'srcdoc',
            'srcset'
          ].includes(name)
        ) {
          el.removeAttribute(attr.name);
        }
      }

      const styleValue = el.getAttribute('style');
      if (styleValue && /url\s*\(|expression\s*\(|@import|javascript\s*:/i.test(styleValue)) {
        el.removeAttribute('style');
      }

      if (el.tagName === 'TABLE') {
        el.removeAttribute('width');
        el.style.removeProperty('width');
      }
    });
  };

  const rewriteResourceUrls = (root) => {
    const rewriteSrc = (el, attr) => {
      const raw = el.getAttribute(attr);
      if (!raw) return;

      try {
        const url = new URL(raw, DRL_ASSET_BASE);
        if (url.protocol === 'http:' && url.hostname === 'drl.uit.edu.vn') {
          url.protocol = 'https:';
        }
        if (url.protocol !== 'https:') {
          el.removeAttribute(attr);
          return;
        }
        el.setAttribute(attr, url.href);
      } catch {
        el.removeAttribute(attr);
      }
    };

    root
      .querySelectorAll('img[src], source[src], video[src], audio[src], track[src]')
      .forEach((el) => rewriteSrc(el, 'src'));
    root.querySelectorAll('video[poster]').forEach((el) => rewriteSrc(el, 'poster'));
  };

  const prepareAccessibleMarkup = (root) => {
    // Labels point at IDs that are about to be removed; preserve the accessible name first.
    root.querySelectorAll('label[for]').forEach((label) => {
      const forId = label.getAttribute('for');
      let control = null;
      if (forId && typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
        try {
          control = root.querySelector(`#${CSS.escape(forId)}`);
        } catch {}
      }

      if (
        control &&
        !control.getAttribute('aria-label') &&
        !control.getAttribute('aria-labelledby')
      ) {
        const text = label.textContent.replace(/\s+/g, ' ').trim();
        if (text) control.setAttribute('aria-label', text);
      }
      label.removeAttribute('for');
    });

    // The custom shell renders the page title; never duplicate the imported Drupal heading.
    root.querySelectorAll('h1').forEach((heading) => {
      const text = heading.textContent.replace(/\s+/g, ' ').trim().toLowerCase();
      if (text === 'điểm rèn luyện' || text === 'bảng điểm') heading.remove();
    });

    // Drop Drupal classes/IDs after our transformations so global portal CSS cannot collide.
    root.querySelectorAll('[id]').forEach((el) => {
      if (!el.id.startsWith('cd-drl-')) el.removeAttribute('id');
    });

    root.querySelectorAll('[class]').forEach((el) => {
      const kept = Array.from(el.classList).filter((name) => name.startsWith('cd-drl-'));
      if (kept.length) el.setAttribute('class', kept.join(' '));
      else el.removeAttribute('class');
    });
  };

  const neutralizeLinks = (root) => {
    const anchors = Array.from(root.querySelectorAll('a'));
    for (const anchor of anchors) {
      const span = document.createElement('span');
      span.className = 'cd-drl-plain-text';
      while (anchor.firstChild) {
        span.appendChild(anchor.firstChild);
      }
      anchor.replaceWith(span);
    }
  };

  const normalizeSummaryParagraphs = (root) => {
    const paragraphs = Array.from(root.querySelectorAll('p'));
    for (const p of paragraphs) {
      const text = p.textContent.replace(/\s+/g, ' ').trim();
      if (!text) {
        p.remove();
        continue;
      }

      if (/^Tổng điểm rèn luyện\s*:/i.test(text)) {
        const host = p.parentElement?.tagName === 'B' ? p.parentElement : p;
        const bar = document.createElement('div');
        bar.className = 'cd-drl-grand-total';
        bar.textContent = text;
        host.replaceWith(bar);
      } else if (/^Tổng điểm (?:tiêu chí|phong trào)/i.test(text)) {
        p.removeAttribute('style');
        p.className = 'cd-drl-subtotal';
        p.textContent = text;
      }
    }
  };

  const extractSectionScore = (wrapper) => {
    const directSummary = Array.from(wrapper.children).find(
      (el) => el.classList && el.classList.contains('cd-drl-subtotal')
    );
    if (!directSummary) return '';
    const match = directSummary.textContent.match(/:\s*([-\d.]+\s*\/\s*[-\d.]+)/);
    return match ? match[1].replace(/\s+/g, '') : '';
  };

  const convertFieldsetsToCollapsibles = (root) => {
    const mainFieldset = root.querySelector('#edit-main');
    if (mainFieldset) {
      const mainLegend = mainFieldset.querySelector(':scope > legend');
      const mainWrapper = mainFieldset.querySelector(':scope > .fieldset-wrapper');
      if (mainWrapper) {
        const container = document.createElement('div');
        container.className = 'cd-drl-main-section';
        if (mainLegend) {
          const title = document.createElement('h2');
          title.className = 'cd-drl-section-heading';
          title.textContent = mainLegend.textContent.replace(/\s+/g, ' ').trim();
          container.appendChild(title);
        }
        while (mainWrapper.firstChild) {
          container.appendChild(mainWrapper.firstChild);
        }
        mainFieldset.replaceWith(container);
      }
    }

    const fieldsets = Array.from(root.querySelectorAll('fieldset.collapsible')).reverse();
    for (const fieldset of fieldsets) {
      const legend = fieldset.querySelector(':scope > legend');
      const wrapper = fieldset.querySelector(':scope > .fieldset-wrapper');
      if (!legend || !wrapper) continue;

      const isTopCriterion = Boolean(fieldset.parentElement?.classList.contains('cd-drl-main-section'));
      const details = document.createElement('details');
      details.className = isTopCriterion
        ? 'cd-drl-accordion cd-drl-accordion-root'
        : 'cd-drl-accordion cd-drl-accordion-sub';

      const summary = document.createElement('summary');
      summary.className = 'cd-drl-accordion-summary';
      summary.insertAdjacentHTML('afterbegin', CHEVRON_SVG);

      const titleSpan = document.createElement('span');
      titleSpan.className = 'cd-drl-accordion-title';
      titleSpan.textContent = legend.textContent.replace(/\s+/g, ' ').trim();
      summary.appendChild(titleSpan);

      const scoreText = extractSectionScore(wrapper);
      if (scoreText) {
        const badge = document.createElement('span');
        badge.className = 'cd-drl-accordion-score';
        badge.textContent = scoreText;
        summary.appendChild(badge);
      }

      const body = document.createElement('div');
      body.className = 'cd-drl-accordion-body';
      while (wrapper.firstChild) {
        body.appendChild(wrapper.firstChild);
      }

      details.appendChild(summary);
      details.appendChild(body);
      fieldset.replaceWith(details);
    }
  };

  const enhanceFilterControls = (root) => {
    const typeSelect = root.querySelector('select[name="xemdiem_loaibangdiem"]');
    const semesterSelect = root.querySelector('select[name="xemdiem_bangdiem"]');
    if (!semesterSelect) return;

    typeSelect?.closest('.form-item')?.classList.add('cd-drl-filter-item');

    const semesterWrap =
      semesterSelect.closest('#xemdiem_bangdiem_div') ||
      semesterSelect.closest('.form-item')?.parentElement;
    if (semesterWrap) {
      semesterWrap.classList.add('cd-drl-semester-field');
      semesterWrap.querySelector('.form-item')?.classList.add('cd-drl-filter-item');
    }

    if (semesterSelect.options.length === 0) {
      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = 'Không có bảng điểm';
      semesterSelect.appendChild(placeholder);
      semesterSelect.dataset.drlNoOptions = '1';
      semesterSelect.disabled = true;
    } else {
      semesterSelect.dataset.drlNoOptions = '0';
      semesterSelect.disabled = false;
    }
  };

  const renderDrlHtml = (containerEl, rawHtml) => {
    const parser = new DOMParser();
    const doc = parser.parseFromString(sanitizeRawDrlHtml(rawHtml), 'text/html');

    const sourceRoot =
      doc.querySelector('#block-system-main .content') ||
      doc.querySelector('#block-system-main') ||
      doc.querySelector('#renluyensinhvien-xemdiem') ||
      doc.querySelector('#content .section') ||
      doc.querySelector('#content') ||
      doc.querySelector('.region-content') ||
      doc.querySelector('main') ||
      doc.body;

    const fragment = document.createElement('div');
    fragment.className = 'cd-drl-parsed-root';
    fragment.innerHTML = sourceRoot.innerHTML;

    cleanLegacyMarkup(fragment);
    rewriteResourceUrls(fragment);
    neutralizeLinks(fragment);
    normalizeSummaryParagraphs(fragment);
    convertFieldsetsToCollapsibles(fragment);
    enhanceFilterControls(fragment);
    prepareAccessibleMarkup(fragment);

    containerEl.replaceChildren(fragment);
  };

  window.uitDrlRenderer = {
    renderDrlHtml
  };

  const setViewState = ({ loading = false, error = '', missingCredentials = false, reauth = false, showContent = false }) => {
    const loadingEl = document.getElementById('cd-drl-loading-panel');
    const errorEl = document.getElementById('cd-drl-error-panel');
    const errorTitleEl = document.getElementById('cd-drl-error-title');
    const errorMsgEl = document.getElementById('cd-drl-error-message');
    const reloginBtn = document.getElementById('cd-drl-relogin-btn');
    const retryBtn = document.getElementById('cd-drl-retry-btn');
    const refreshBtn = document.getElementById('cd-drl-refresh-btn');
    const contentWrapEl = document.getElementById('cd-drl-content-wrap');

    if (loadingEl) {
      loadingEl.hidden = !loading;
      loadingEl.setAttribute('aria-busy', loading ? 'true' : 'false');
    }
    if (errorEl) errorEl.hidden = !error;
    if (errorTitleEl) {
      errorTitleEl.textContent = missingCredentials
        ? 'Chưa có thông tin đồng bộ DRL'
        : reauth
          ? 'Cần đăng nhập lại drl.uit.edu.vn'
          : 'Không thể tải dữ liệu điểm rèn luyện';
    }
    if (errorMsgEl && error) errorMsgEl.textContent = error;
    if (reloginBtn) {
      reloginBtn.hidden = !(missingCredentials || reauth);
      reloginBtn.textContent = missingCredentials ? 'Đăng nhập để đồng bộ' : 'Đăng nhập lại';
    }
    if (retryBtn) retryBtn.hidden = missingCredentials || reauth;
    if (refreshBtn) refreshBtn.hidden = Boolean(error) && (missingCredentials || reauth);
    if (contentWrapEl) {
      contentWrapEl.hidden = !showContent;
      contentWrapEl.setAttribute('aria-busy', loading ? 'true' : 'false');
    }
  };

  const hideErrorPanel = () => {
    const errorEl = document.getElementById('cd-drl-error-panel');
    if (errorEl) errorEl.hidden = true;
  };

  const positionListOverlay = () => {
    const overlay = document.getElementById('cd-drl-list-overlay');
    const wrap = document.getElementById('cd-drl-content-wrap');
    if (!overlay || !wrap || overlay.hidden) return;

    const form = getFilterForm();
    const wrapRect = wrap.getBoundingClientRect();
    let filtersBottom = 0;

    if (form) {
      const controls = form.querySelectorAll(
        '.cd-drl-filter-item, .cd-drl-semester-field, input[type="submit"], button'
      );
      for (const control of controls) {
        const rect = control.getBoundingClientRect();
        if (rect.height > 0) {
          filtersBottom = Math.max(filtersBottom, rect.bottom - wrapRect.top);
        }
      }
    }

    overlay.style.top = `${Math.max(0, Math.round(filtersBottom ? filtersBottom + 12 : 0))}px`;
  };

  const setListContentDisabled = (disabled) => {
    const contentEl = document.getElementById('cd-drl-content');
    if (!contentEl) return;

    const parts = contentEl.querySelectorAll(
      '.cd-drl-accordion-root, .cd-drl-grand-total, .cd-drl-messages'
    );
    for (const part of parts) {
      part.toggleAttribute('inert', disabled);
    }

    contentEl.classList.toggle('is-concealed', disabled);
    contentEl.setAttribute('aria-busy', disabled ? 'true' : 'false');
  };

  const setListOverlay = ({ loading = false, error = '', empty = '', title = '', desc = '' } = {}) => {
    const overlay = document.getElementById('cd-drl-list-overlay');
    if (!overlay) return;

    const titleEl = document.getElementById('cd-drl-list-overlay-title');
    const descEl = document.getElementById('cd-drl-list-overlay-desc');
    const message = String(loading ? '' : desc || error || empty || '').trim();
    const titleText =
      String(title || '').trim() ||
      (error
        ? 'Không thể tải bảng điểm'
        : empty
          ? 'Không có bảng điểm'
          : loading
            ? 'Đang tải bảng điểm...'
            : '');

    if (!titleText && !message) {
      overlay.hidden = true;
      overlay.classList.remove('is-loading', 'is-error', 'is-empty');
      overlay.setAttribute('aria-busy', 'false');
      setListContentDisabled(false);
      return;
    }

    overlay.hidden = false;
    overlay.classList.toggle('is-loading', Boolean(loading));
    overlay.classList.toggle('is-error', Boolean(error));
    overlay.classList.toggle('is-empty', Boolean(empty));
    overlay.setAttribute('role', error ? 'alert' : 'status');
    overlay.setAttribute('aria-live', error ? 'assertive' : 'polite');
    overlay.setAttribute('aria-busy', loading ? 'true' : 'false');
    setListContentDisabled(true);

    if (titleEl) titleEl.textContent = titleText;
    if (descEl) {
      descEl.textContent = message;
      descEl.hidden = !message || message === titleText;
    }

    positionListOverlay();
  };

  const hideListOverlay = () => setListOverlay({});

  const setRefreshBusy = (busy) => {
    const refreshBtn = document.getElementById('cd-drl-refresh-btn');
    if (refreshBtn) {
      refreshBtn.disabled = Boolean(busy);
      refreshBtn.classList.toggle('is-busy', Boolean(busy));
      refreshBtn.setAttribute('aria-busy', busy ? 'true' : 'false');
    }

    const contentWrapEl = document.getElementById('cd-drl-content-wrap');
    if (contentWrapEl) {
      contentWrapEl.setAttribute('aria-busy', busy ? 'true' : 'false');
    }
  };

  const setFilterBusy = (form, busy) => {
    if (!form) return;

    form.dataset.drlBusy = busy ? '1' : '0';
    const controls = form.querySelectorAll('select, input[type="submit"], button');

    if (busy) {
      for (const control of controls) {
        control.dataset.drlWasDisabled = control.disabled ? '1' : '0';
        control.disabled = true;
      }
      return;
    }

    for (const control of controls) {
      if (!Object.prototype.hasOwnProperty.call(control.dataset, 'drlWasDisabled')) continue;
      control.disabled = control.dataset.drlWasDisabled === '1';
      delete control.dataset.drlWasDisabled;
    }

    const semesterSelect = form.querySelector('select[name="xemdiem_bangdiem"]');
    if (semesterSelect) {
      semesterSelect.disabled =
        semesterSelect.dataset.drlNoOptions === '1' || semesterSelect.options.length === 0;
    }
  };

  const renderSemesterOptions = (options, preferredValue = '') => {
    const select = document.querySelector('#cd-drl-content select[name="xemdiem_bangdiem"]');
    if (!select) return;

    const items = (Array.isArray(options) ? options : []).filter(
      (option) => option && typeof option.value === 'string'
    );
    select.dataset.drlNoOptions = items.length === 0 ? '1' : '0';

    select.replaceChildren(
      ...items.map((option) => {
        const optionEl = document.createElement('option');
        optionEl.value = option.value;
        optionEl.textContent = option.label || option.value || '—';
        return optionEl;
      })
    );

    if (items.length === 0) {
      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = 'Không có bảng điểm';
      select.appendChild(placeholder);
      select.disabled = true;
      positionListOverlay();
      return;
    }

    select.disabled = false;
    select.value = items.some((option) => option.value === preferredValue)
      ? preferredValue
      : items[0].value;
    positionListOverlay();
  };

  const getFilterForm = () =>
    document.querySelector('#cd-drl-content form[data-drl-filter-form]');

  const downloadPdf = (payload) => {
    const binary = window.atob(String(payload.pdfBase64 || ''));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }

    const blob = new Blob([bytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = payload.fileName || 'diem-ren-luyen.pdf';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  };

  const formatFetchedAtLabel = (value) => {
    const fetchedAt = Number(value);
    const date = new Date(fetchedAt);
    if (!Number.isFinite(fetchedAt) || Number.isNaN(date.getTime())) return '';

    const now = new Date();
    const time = date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
    const sameDay =
      date.getFullYear() === now.getFullYear() &&
      date.getMonth() === now.getMonth() &&
      date.getDate() === now.getDate();

    if (sameDay) return `Cập nhật lúc ${time}`;
    return `Cập nhật lúc ${time}, ${date.toLocaleDateString('vi-VN')}`;
  };

  const renderHtmlIntoView = (payload) => {
    const contentEl = document.getElementById('cd-drl-content');
    const subtitleEl = document.getElementById('cd-drl-subtitle');
    if (!contentEl) return;

    renderDrlHtml(contentEl, payload.html);

    if (subtitleEl) {
      const timeStr = formatFetchedAtLabel(payload.fetchedAt);
      subtitleEl.textContent = timeStr
        ? `Thông tin điểm rèn luyện theo từng học kỳ · ${timeStr}`
        : 'Thông tin điểm rèn luyện theo từng học kỳ.';
    }

    hasVisibleContent = true;
    lastFetchedAt = Number(payload.fetchedAt) || Date.now();
    window.__drlPopulated = true;
    hideListOverlay();
    setViewState({ showContent: true });
    window.__scheduleBootCurtainCheck?.();
  };

  const handleFilterFailure = (result) => {
    const message = result?.error || 'Không thể xử lý yêu cầu xem điểm.';

    if (!isAuthErrorCode(result?.code)) {
      setListOverlay({ error: message });
      return;
    }

    clearCachedDrl();
    hasVisibleContent = false;
    hideListOverlay();

    const missingCredentials = result.code === 'MISSING_CREDENTIALS';
    setViewState({
      error: message,
      missingCredentials,
      reauth: !missingCredentials,
      showContent: false
    });
  };

  const runScoreAction = async ({ form = null, action = 'view' } = {}) => {
    const filterForm = form || getFilterForm();
    if (!filterForm || isFilterBusy) return false;

    if (!window.uitDrl || typeof window.uitDrl.submitFilters !== 'function') {
      setListOverlay({ error: 'API xem điểm Điểm rèn luyện chưa sẵn sàng.' });
      return false;
    }

    const type = filterForm.querySelector('select[name="xemdiem_loaibangdiem"]')?.value || '';
    const semester = filterForm.querySelector('select[name="xemdiem_bangdiem"]')?.value || '';
    const isPdf = action === 'pdf';

    if (!type) {
      setListOverlay({ empty: 'Chọn loại bảng điểm để tải danh sách.' });
      return false;
    }

    if (!semester) {
      setListOverlay({ empty: 'Loại bảng điểm này không có bảng điểm để hiển thị.' });
      return false;
    }

    isFilterBusy = true;
    const epoch = ++dataEpoch;
    hideErrorPanel();
    setFilterBusy(filterForm, true);
    setListOverlay({
      loading: true,
      title: isPdf ? 'Đang tạo tệp PDF...' : 'Đang tải bảng điểm...'
    });

    try {
      const result = await window.uitDrl.submitFilters({
        mssv: getCurrentProfileMssv(),
        type,
        semester,
        action
      });

      if (epoch !== dataEpoch) return false;

      if (!result || !result.ok) {
        handleFilterFailure(result);
        return false;
      }

      if (isPdf) {
        downloadPdf(result);
        hideListOverlay();
        return true;
      }

      writeCachedDrl(result);
      renderHtmlIntoView(result);
      return true;
    } catch (err) {
      setListOverlay({
        error: err?.message || (isPdf ? 'Không thể tạo tệp PDF.' : 'Không thể tải bảng điểm.')
      });
      return false;
    } finally {
      isFilterBusy = false;
      setFilterBusy(getFilterForm(), false);
    }
  };

  const handleFilterSubmit = async (event) => {
    const form =
      event.target instanceof Element
        ? event.target.closest('form[data-drl-filter-form]')
        : null;
    if (!form) return;

    event.preventDefault();

    const submitterValue = String(event.submitter?.value || '').trim().toLowerCase();
    const action = submitterValue.includes('pdf') ? 'pdf' : 'view';
    await runScoreAction({ form, action });
  };

  const handleTypeChange = async (event) => {
    const typeSelect =
      event.target instanceof Element
        ? event.target.closest('select[name="xemdiem_loaibangdiem"]')
        : null;
    if (!typeSelect) return;

    const form = typeSelect.closest('form[data-drl-filter-form]');
    if (!form || isFilterBusy || form.dataset.drlBusy === '1') return;

    const type = typeSelect.value;
    const semesterSelect = form.querySelector('select[name="xemdiem_bangdiem"]');
    const previousOptions = semesterSelect
      ? Array.from(semesterSelect.options).map((option) => ({
          value: option.value,
          label: option.textContent
        }))
      : [];
    const previousValue = semesterSelect?.value || '';

    if (semesterSelect) {
      semesterSelect.replaceChildren();
      semesterSelect.disabled = true;
    }

    const requestId = ++optionsRequestId;
    const epoch = ++dataEpoch;
    let shouldLoadList = false;

    isFilterBusy = true;
    hideErrorPanel();
    setFilterBusy(form, true);
    setListOverlay({
      loading: true,
      title: 'Đang tải danh sách bảng điểm...'
    });

    try {
      if (!window.uitDrl || typeof window.uitDrl.fetchOptions !== 'function') {
        throw new Error('API danh sách bảng điểm chưa sẵn sàng.');
      }

      const result = await window.uitDrl.fetchOptions({
        mssv: getCurrentProfileMssv(),
        type
      });

      if (requestId !== optionsRequestId || epoch !== dataEpoch) return;

      if (!result || !result.ok) {
        renderSemesterOptions(previousOptions, previousValue);
        handleFilterFailure(result);
        return;
      }

      renderSemesterOptions(result.options || [], previousValue);

      const currentSemester = form.querySelector('select[name="xemdiem_bangdiem"]');
      shouldLoadList = Boolean(
        currentSemester && !currentSemester.disabled && currentSemester.value
      );

      if (!shouldLoadList) {
        setListOverlay({ empty: 'Loại bảng điểm này không có bảng điểm để hiển thị.' });
      }
    } catch (err) {
      if (requestId === optionsRequestId && epoch === dataEpoch) {
        renderSemesterOptions(previousOptions, previousValue);
        setListOverlay({
          error: err?.message || 'Không thể tải danh sách bảng điểm.'
        });
      }
    } finally {
      isFilterBusy = false;
      setFilterBusy(getFilterForm() || form, false);
    }

    if (shouldLoadList && requestId === optionsRequestId && epoch === dataEpoch) {
      await runScoreAction({ form: getFilterForm() || form, action: 'view' });
    }
  };

  const handleSemesterChange = async (event) => {
    const semesterSelect =
      event.target instanceof Element
        ? event.target.closest('select[name="xemdiem_bangdiem"]')
        : null;
    if (!semesterSelect) return;

    const form = semesterSelect.closest('form[data-drl-filter-form]');
    if (!form || isFilterBusy || form.dataset.drlBusy === '1') return;

    if (!semesterSelect.value) {
      setListOverlay({ empty: 'Chọn học kỳ để tải bảng điểm.' });
      return;
    }

    await runScoreAction({ form, action: 'view' });
  };

  const loadDrlData = async ({ force = false } = {}) => {
    if (isFetching) return false;
    if (!window.uitDrl || typeof window.uitDrl.fetchPage !== 'function') {
      setViewState({ error: 'API đồng bộ Điểm rèn luyện chưa sẵn sàng.' });
      return false;
    }

    const mssv = getCurrentProfileMssv();
    const epoch = ++dataEpoch;
    const cached = !force ? readCachedDrl() : null;

    if (cached && cached.html) {
      renderHtmlIntoView(cached);
    } else if (!hasVisibleContent) {
      setViewState({ loading: true });
    }

    if (force && hasVisibleContent) {
      setListOverlay({
        loading: true,
        title: 'Đang làm mới bảng điểm...'
      });
    }

    isFetching = true;
    setRefreshBusy(true);

    try {
      const result = await window.uitDrl.fetchPage({ mssv });

      if (epoch !== dataEpoch) return false;

      if (result && result.ok && result.html) {
        writeCachedDrl(result);
        renderHtmlIntoView(result);
        hideErrorPanel();
        return true;
      }

      const message = result?.error || 'Không thể tải dữ liệu từ drl.uit.edu.vn.';
      const authError = isAuthErrorCode(result?.code);

      if (authError) {
        clearCachedDrl();
        hasVisibleContent = false;
        hideListOverlay();
      }

      if (hasVisibleContent) {
        if (!authError) setListOverlay({ error: message });
      } else {
        setViewState({
          error: message,
          missingCredentials: result?.code === 'MISSING_CREDENTIALS',
          reauth: result?.code === 'AUTH_FAILED' || result?.code === 'MISMATCHED_CREDENTIALS'
        });
      }
    } catch (err) {
      const message = err?.message || 'Không thể tải dữ liệu từ drl.uit.edu.vn.';
      if (hasVisibleContent) {
        setListOverlay({ error: message });
      } else {
        setViewState({ error: message });
      }
    } finally {
      isFetching = false;
      setRefreshBusy(false);
      window.__drlPopulated = true;
      window.__scheduleBootCurtainCheck?.();
    }

    return false;
  };

  const bindDrlEvents = (viewEl) => {
    if (!viewEl || viewEl.dataset.drlBound === '1') return;
    viewEl.dataset.drlBound = '1';

    document.getElementById('cd-drl-retry-btn')?.addEventListener('click', () => {
      loadDrlData({ force: true });
    });

    document.getElementById('cd-drl-refresh-btn')?.addEventListener('click', async () => {
      if (isFetching || isFilterBusy) return;
      clearCachedDrl();
      await loadDrlData({ force: true });
    });

    document.getElementById('cd-drl-relogin-btn')?.addEventListener('click', () => {
      clearCachedDrl();
      setReturnRoute(DRL_ROUTE);
      window.location.assign('/api/auth/logout');
    });

    const contentEl = document.getElementById('cd-drl-content');
    contentEl?.addEventListener('submit', handleFilterSubmit);
    contentEl?.addEventListener('change', handleTypeChange);
    contentEl?.addEventListener('change', handleSemesterChange);
  };

  window.__renderDrlView = () => {
    const reactRightColumn = document.querySelector('body > div.flex.min-h-screen > div.flex.min-w-0.flex-1');
    if (!reactRightColumn || !window.__UIT_DIEM_REN_LUYEN_HTML__) return;

    let customView = document.getElementById('cd-drl-view');
    const isFreshMount = !customView;
    if (!customView) {
      customView = document.createElement('div');
      customView.id = 'cd-drl-view';
      customView.innerHTML = window.__UIT_DIEM_REN_LUYEN_HTML__;
      reactRightColumn.appendChild(customView);

      // A fresh view starts empty even if a previous instance had content.
      // This lets the loading panel show when the cached HTML has expired.
      hasVisibleContent = false;
      lastFetchedAt = 0;

      // Reveal the shell immediately; the page's own loading panel handles the fetch.
      window.__drlPopulated = true;
      window.__scheduleBootCurtainCheck?.();
    }

    bindDrlEvents(customView);

    if (isFreshMount || !hasVisibleContent) {
      loadDrlData({ force: isFreshMount && isReloadNavigation() });
    } else if (Date.now() - lastFetchedAt > CACHE_TTL_MS) {
      loadDrlData({ force: true });
    } else {
      window.__drlPopulated = true;
      window.__scheduleBootCurtainCheck?.();
    }
  };

  window.addEventListener('resize', positionListOverlay);

  document.addEventListener(
    'click',
    (event) => {
      if (event.target instanceof Element && event.target.closest('#cd-logout-btn')) {
        clearCachedDrl();
      }
    },
    true
  );

  try {
    localStorage.removeItem(RETURN_ROUTE_KEY);
  } catch {}

  const currentPath = normalizeRoutePath(window.location.pathname);
  if (!isAuthPath(currentPath)) {
    const pendingRoute = consumeReturnRoute();
    if (pendingRoute === DRL_ROUTE && currentPath !== DRL_ROUTE) {
      // Real navigation; let the shell route and mount the DRL view.
      window.location.replace(DRL_ROUTE);
      return;
    }
  }

  if (currentPath === DRL_ROUTE && window.__updateCustomRouteState) {
    window.__updateCustomRouteState();
  }
})();
