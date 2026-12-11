(() => {
  if (window.__uitDrlModuleInitialized) return;
  window.__uitDrlModuleInitialized = true;

  const SESSION_CACHE_KEY = 'uit_drl_html_cache_v2';
  const RETURN_ROUTE_KEY = 'uit_post_login_redirect';
  const CHEVRON_SVG =
    '<svg class="cd-drl-chevron" viewBox="0 0 24 24" width="16" height="16" fill="none" ' +
    'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="m9 18 6-6-6-6"></path></svg>';

  let isFetching = false;
  let hasVisibleContent = false;
  let isFilterBusy = false;
  let optionsRequestId = 0;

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
      if (currentMssv && parsed.mssv && currentMssv !== parsed.mssv) return null;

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
    } catch {}
  };

  const sanitizeRawDrlHtml = (rawHtml) => {
    // Escape raw "<Khoa/Phòng/Ban..." text from DRL HTML so DOMParser does not parse it as an element.
    return String(rawHtml || '').replace(/<(?=[A-ZÀ-Ỹ][^<>]{0,120}\/)/g, '&lt;');
  };

  const cleanLegacyMarkup = (root) => {
    root
      .querySelectorAll('script, style, link, iframe, object, embed, meta, br, input[type="hidden"], #user-login-form, #search-block-form')
      .forEach((el) => el.remove());

    root.querySelectorAll('*').forEach((el) => {
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        if (name.startsWith('on') || ['bgcolor', 'border', 'cellpadding', 'cellspacing'].includes(name)) {
          el.removeAttribute(attr.name);
        }
      }

      if (el.tagName === 'TABLE') {
        el.removeAttribute('width');
        el.style.removeProperty('width');
      }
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
    const semesterSelect = root.querySelector('select[name="xemdiem_bangdiem"]');
    if (!semesterSelect) return;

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
    neutralizeLinks(fragment);
    normalizeSummaryParagraphs(fragment);
    convertFieldsetsToCollapsibles(fragment);
    enhanceFilterControls(fragment);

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
    const contentWrapEl = document.getElementById('cd-drl-content-wrap');

    if (loadingEl) loadingEl.hidden = !loading;
    if (errorEl) errorEl.hidden = !error;
    if (errorTitleEl) {
      errorTitleEl.textContent = missingCredentials
        ? 'Chưa có thông tin đồng bộ DRL'
        : 'Không thể tải dữ liệu điểm rèn luyện';
    }
    if (errorMsgEl && error) errorMsgEl.textContent = error;
    if (reloginBtn) reloginBtn.hidden = !(missingCredentials || reauth);
    if (retryBtn) retryBtn.hidden = missingCredentials;
    if (contentWrapEl) contentWrapEl.hidden = !showContent;
  };

  const hideErrorPanel = () => {
    const errorEl = document.getElementById('cd-drl-error-panel');
    if (errorEl) errorEl.hidden = true;
  };

  const setFilterNote = (message, kind = '') => {
    const noteEl = document.getElementById('cd-drl-filter-note');
    if (!noteEl) return;

    noteEl.textContent = message || '';
    noteEl.hidden = !message;
    noteEl.classList.toggle('is-error', kind === 'error');
    noteEl.classList.toggle('is-loading', kind === 'loading');
    noteEl.classList.toggle('is-success', kind === 'success');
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
      return;
    }

    select.disabled = false;
    select.value = items.some((option) => option.value === preferredValue)
      ? preferredValue
      : items[0].value;
  };

  const getFilterForm = () =>
    document.querySelector('#cd-drl-content form#renluyensinhvien-xemdiem');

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

  const renderHtmlIntoView = (payload) => {
    const contentEl = document.getElementById('cd-drl-content');
    const subtitleEl = document.getElementById('cd-drl-subtitle');
    if (!contentEl) return;

    renderDrlHtml(contentEl, payload.html);

    if (subtitleEl) {
      const timeStr = payload.fetchedAt
        ? new Date(payload.fetchedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
        : '';
      subtitleEl.textContent = timeStr
        ? `Thông tin điểm rèn luyện theo từng học kỳ · Cập nhật lúc ${timeStr}`
        : 'Thông tin điểm rèn luyện theo từng học kỳ.';
    }

    hasVisibleContent = true;
    window.__drlPopulated = true;
    setViewState({ showContent: true });
    window.__scheduleBootCurtainCheck?.();
  };

  const handleFilterFailure = (result) => {
    const message = result?.error || 'Không thể xử lý yêu cầu xem điểm.';
    setFilterNote(message, 'error');

    if (!isAuthErrorCode(result?.code)) return;

    const missingCredentials = result.code === 'MISSING_CREDENTIALS';
    setViewState({
      error: message,
      missingCredentials,
      reauth: !missingCredentials,
      showContent: hasVisibleContent
    });
  };

  const handleFilterSubmit = async (event) => {
    const form =
      event.target instanceof Element
        ? event.target.closest('form#renluyensinhvien-xemdiem')
        : null;
    if (!form) return;

    event.preventDefault();
    if (isFilterBusy) return;

    if (!window.uitDrl || typeof window.uitDrl.submitFilters !== 'function') {
      setFilterNote('API xem điểm Điểm rèn luyện chưa sẵn sàng.', 'error');
      return;
    }

    const type = form.querySelector('select[name="xemdiem_loaibangdiem"]')?.value || '';
    const semester = form.querySelector('select[name="xemdiem_bangdiem"]')?.value || '';
    const action = event.submitter?.id === 'edit-pdf' ? 'pdf' : 'view';

    isFilterBusy = true;
    hideErrorPanel();
    setFilterBusy(form, true);
    setFilterNote(action === 'pdf' ? 'Đang tạo tệp PDF...' : 'Đang tải bảng điểm...', 'loading');

    try {
      const result = await window.uitDrl.submitFilters({
        mssv: getCurrentProfileMssv(),
        type,
        semester,
        action
      });

      if (!result || !result.ok) {
        handleFilterFailure(result);
        return;
      }

      if (action === 'pdf') {
        downloadPdf(result);
        setFilterNote('Đã tải tệp PDF.', 'success');
        return;
      }

      writeCachedDrl(result);
      renderHtmlIntoView(result);
      setFilterNote('');
    } catch (err) {
      setFilterNote(err?.message || 'Không thể xử lý yêu cầu xem điểm.', 'error');
    } finally {
      isFilterBusy = false;
      setFilterBusy(getFilterForm(), false);
    }
  };

  const handleTypeChange = async (event) => {
    const typeSelect =
      event.target instanceof Element
        ? event.target.closest('select[name="xemdiem_loaibangdiem"]')
        : null;
    if (!typeSelect) return;

    const form = typeSelect.closest('form#renluyensinhvien-xemdiem');
    if (!form || form.dataset.drlBusy === '1') return;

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
    hideErrorPanel();
    setFilterBusy(form, true);
    setFilterNote('Đang tải danh sách bảng điểm...', 'loading');

    try {
      if (!window.uitDrl || typeof window.uitDrl.fetchOptions !== 'function') {
        throw new Error('API danh sách bảng điểm chưa sẵn sàng.');
      }

      const result = await window.uitDrl.fetchOptions({
        mssv: getCurrentProfileMssv(),
        type
      });

      if (requestId !== optionsRequestId) return;

      if (!result || !result.ok) {
        renderSemesterOptions(previousOptions, previousValue);
        handleFilterFailure(result);
        return;
      }

      renderSemesterOptions(result.options || [], previousValue);
      setFilterNote('');
    } catch (err) {
      if (requestId === optionsRequestId) {
        renderSemesterOptions(previousOptions, previousValue);
        setFilterNote(err?.message || 'Không thể tải danh sách bảng điểm.', 'error');
      }
    } finally {
      if (requestId === optionsRequestId) {
        setFilterBusy(form, false);
      }
    }
  };

  const loadDrlData = async ({ force = false } = {}) => {
    if (isFetching) return;
    if (!window.uitDrl || typeof window.uitDrl.fetchPage !== 'function') {
      setViewState({ error: 'API đồng bộ Điểm rèn luyện chưa sẵn sàng.' });
      return;
    }

    const mssv = getCurrentProfileMssv();
    const cached = !force ? readCachedDrl() : null;

    if (cached && cached.html) {
      renderHtmlIntoView(cached);
    } else if (!hasVisibleContent) {
      setViewState({ loading: true });
    }

    isFetching = true;
    try {
      const result = await window.uitDrl.fetchPage({ mssv });

      if (result && result.ok && result.html) {
        writeCachedDrl(result);
        renderHtmlIntoView(result);
        hideErrorPanel();
        return;
      }

      const message = result?.error || 'Không thể tải dữ liệu từ drl.uit.edu.vn.';
      if (hasVisibleContent) {
        setFilterNote(message, 'error');
        if (isAuthErrorCode(result?.code)) {
          const missingCredentials = result.code === 'MISSING_CREDENTIALS';
          setViewState({
            error: message,
            missingCredentials,
            reauth: !missingCredentials,
            showContent: true
          });
        }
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
        setFilterNote(message, 'error');
      } else {
        setViewState({ error: message });
      }
    } finally {
      isFetching = false;
      window.__drlPopulated = true;
      window.__scheduleBootCurtainCheck?.();
    }
  };

  const bindDrlEvents = (viewEl) => {
    if (!viewEl || viewEl.dataset.drlBound === '1') return;
    viewEl.dataset.drlBound = '1';

    document.getElementById('cd-drl-retry-btn')?.addEventListener('click', () => {
      loadDrlData({ force: true });
    });

    document.getElementById('cd-drl-relogin-btn')?.addEventListener('click', () => {
      clearCachedDrl();
      try {
        localStorage.setItem(RETURN_ROUTE_KEY, '/sinh-vien/diem-ren-luyen');
      } catch {}
      window.location.href = '/api/auth/logout';
    });

    const contentEl = document.getElementById('cd-drl-content');
    contentEl?.addEventListener('submit', handleFilterSubmit);
    contentEl?.addEventListener('change', handleTypeChange);
  };

  window.__renderDrlView = () => {
    const reactRightColumn = document.querySelector('body > div.flex.min-h-screen > div.flex.min-w-0.flex-1');
    if (!reactRightColumn || !window.__UIT_DIEM_REN_LUYEN_HTML__) return;

    let customView = document.getElementById('cd-drl-view');
    const isFreshMount = !customView;
    if (!customView) {
      window.__drlPopulated = false;
      customView = document.createElement('div');
      customView.id = 'cd-drl-view';
      customView.innerHTML = window.__UIT_DIEM_REN_LUYEN_HTML__;
      reactRightColumn.appendChild(customView);
    }

    bindDrlEvents(customView);

    if (isFreshMount || !hasVisibleContent) {
      loadDrlData({ force: isFreshMount && isReloadNavigation() });
    } else {
      window.__drlPopulated = true;
      window.__scheduleBootCurtainCheck?.();
    }
  };

  try {
    const pendingRoute = localStorage.getItem(RETURN_ROUTE_KEY);
    const currentPath = window.location.pathname.replace(/\/+$/, '');
    if (pendingRoute && currentPath !== pendingRoute && currentPath !== '/login') {
      localStorage.removeItem(RETURN_ROUTE_KEY);
      window.history.replaceState({}, '', pendingRoute);
    }
  } catch {}

  if (window.location.pathname.replace(/\/+$/, '') === '/sinh-vien/diem-ren-luyen' && window.__updateCustomRouteState) {
    window.__updateCustomRouteState();
  }
})();
