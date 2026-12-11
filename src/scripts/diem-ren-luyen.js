(() => {
  if (window.__uitDrlModuleInitialized) return;
  window.__uitDrlModuleInitialized = true;

  const SESSION_CACHE_KEY = 'uit_drl_html_cache_v1';
  const RETURN_ROUTE_KEY = 'uit_post_login_redirect';
  const CHEVRON_SVG =
    '<svg class="cd-drl-chevron" viewBox="0 0 24 24" width="16" height="16" fill="none" ' +
    'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="m9 18 6-6-6-6"></path></svg>';

  let isFetching = false;
  let hasLoadedOnce = false;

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

  const readCachedDrl = () => {
    try {
      const raw = sessionStorage.getItem(SESSION_CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed.html === 'string' ? parsed : null;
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
          fetchedAt: payload.fetchedAt || Date.now()
        })
      );
    } catch {}
  };

  const sanitizeRawDrlHtml = (rawHtml) => {
    // Escape raw "<Khoa/Phòng/Ban..." text from DRL HTML so DOMParser does not parse it as an element
    return String(rawHtml || '').replace(/<(?=[A-ZÀ-Ỹ])/g, '<');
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

    containerEl.replaceChildren(fragment);
  };

  window.uitDrlRenderer = {
    renderDrlHtml
  };

  const setViewState = ({ loading = false, error = '', missingCredentials = false, showContent = false }) => {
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
    if (reloginBtn) reloginBtn.hidden = !missingCredentials;
    if (retryBtn) retryBtn.hidden = missingCredentials;
    if (contentWrapEl) contentWrapEl.hidden = !showContent;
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

    hasLoadedOnce = true;
    setViewState({ showContent: true });
  };

  const loadDrlData = async ({ force = false } = {}) => {
    if (isFetching) return;
    if (!window.uitDrl || typeof window.uitDrl.fetchPage !== 'function') {
      setViewState({ error: 'API đồng bộ Điểm rèn luyện chưa sẵn sàng.' });
      return;
    }

    const cached = !force ? readCachedDrl() : null;
    if (cached && cached.html) {
      renderHtmlIntoView(cached);
    } else {
      setViewState({ loading: true });
    }

    isFetching = true;
    try {
      const mssv = getCurrentProfileMssv();
      const result = await window.uitDrl.fetchPage({ mssv, force });

      if (result && result.ok && result.html) {
        writeCachedDrl(result);
        renderHtmlIntoView(result);
        return;
      }

      if (!hasLoadedOnce) {
        setViewState({
          error: result?.error || 'Không thể tải dữ liệu từ drl.uit.edu.vn.',
          missingCredentials: result?.code === 'MISSING_CREDENTIALS'
        });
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
      try {
        localStorage.setItem(RETURN_ROUTE_KEY, '/sinh-vien/diem-ren-luyen');
      } catch {}
      window.location.href = '/api/auth/logout';
    });

    document.getElementById('cd-drl-content')?.addEventListener('submit', (e) => {
      e.preventDefault();
    });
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

    if (isFreshMount || !hasLoadedOnce) {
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