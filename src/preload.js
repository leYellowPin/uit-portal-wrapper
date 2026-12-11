const { ipcRenderer, contextBridge } = require('electron');

(() => {
  const protocol = window.location.protocol;
  if (protocol !== 'http:' && protocol !== 'https:') return;

  // Capture credentials on UIT SSO login page (Keycloak #kc-form-login or CAS)
  if (window.location.hostname.toLowerCase() === 'sso.uit.edu.vn') {
    let lastCapturedKey = '';

    const captureSsoForm = (root = document) => {
      const scope =
        (root instanceof Element && root.closest('#kc-form-login, form')) ||
        document.getElementById('kc-form-login') ||
        root;

      const passInput = scope.querySelector('input[type="password"]');
      if (!passInput || !passInput.value) return;

      const form = passInput.form || scope;
      const userInput =
        form.querySelector('input[name="username"]') ||
        form.querySelector('input[name="name"]') ||
        form.querySelector('#username') ||
        Array.from(form.querySelectorAll('input[type="text"], input[type="email"], input:not([type])'))
          .find((el) => el !== passInput && !el.hidden && el.offsetParent !== null);

      const username = String(userInput?.value || '').trim();
      const password = String(passInput.value || '');
      if (!username || !password) return;

      const key = `${username}\n${password}`;
      if (key === lastCapturedKey) return;
      lastCapturedKey = key;

      ipcRenderer.send('uit-drl:store-credentials', { username, password });
    };

    document.addEventListener('change', (e) => {
      if (e.target instanceof Element) captureSsoForm(e.target);
    }, true);

    document.addEventListener('submit', (e) => {
      if (e.target instanceof Element) captureSsoForm(e.target);
    }, true);

    document.addEventListener('click', (e) => {
      const btn = e.target instanceof Element ? e.target.closest('button, input[type="submit"]') : null;
      if (btn) captureSsoForm(btn.form || document);
    }, true);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') captureSsoForm(document);
    }, true);
  }

  contextBridge.exposeInMainWorld('uitConfig', {
    getState:     () => ipcRenderer.invoke('uit-config:get-state'),
    update:       (patch) => ipcRenderer.invoke('uit-config:update', patch),
    clearCache:   () => ipcRenderer.invoke('uit-config:clear-cache'),
    resetDefaults: () => ipcRenderer.invoke('uit-config:reset-defaults'),
    relaunch:     () => ipcRenderer.invoke('uit-config:relaunch'),
    getCaptureState: () => ipcRenderer.invoke('uit-config:get-capture-state'),
    onCaptureStateChange: (callback) => {
      const handler = (_event, state) => callback(state);
      ipcRenderer.on('uit-config:capture-state', handler);
      return () => ipcRenderer.removeListener('uit-config:capture-state', handler);
    },
    setContentProtection: (enabled) =>
    ipcRenderer.invoke('uit-config:set-content-protection', Boolean(enabled)),
    onCaptureLock: (callback) => {
      const handler = () => callback();
      ipcRenderer.on('uit-config:capture-lock', handler);
      return () => ipcRenderer.removeListener('uit-config:capture-lock', handler);
    }
  });
  contextBridge.exposeInMainWorld('uitTheme', {
    getState:     () => ipcRenderer.invoke('uit-theme:get-state'),
    selectFolder: () => ipcRenderer.invoke('uit-theme:select-folder'),
    setEnabled:   (enabled) => ipcRenderer.invoke('uit-theme:set-enabled', Boolean(enabled)),
    reload:       () => ipcRenderer.invoke('uit-theme:reload'),
    clear:        () => ipcRenderer.invoke('uit-theme:clear')
  });
  contextBridge.exposeInMainWorld('uitDrl', {
    fetchPage: (options) => ipcRenderer.invoke('uit-drl:fetch-page', options),
    fetchOptions: (options) => ipcRenderer.invoke('uit-drl:fetch-options', options),
    submitFilters: (options) => ipcRenderer.invoke('uit-drl:submit-filters', options)
  });

  const data = ipcRenderer.sendSync('uit:get-bootstrap-data', window.location.href);
  if (!data) return;

  const pathname = window.location.pathname || '';
  const useCustomShell =
    Boolean(data.useCustomShell) &&
    window.location.hostname === 'portal.uit.edu.vn' &&
    (pathname.startsWith('/trang-chu') || pathname.startsWith('/sinh-vien'));

  const injectIntoRoot = (root) => {
    if (!root || root.dataset.uitBootstrapped === '1') return;
    root.dataset.uitBootstrapped = '1';

    if (useCustomShell) {
      root.classList.add('uit-custom-shell');
    }

    if (data.combinedCss && !document.getElementById('cd-early-css')) {
      const cssEl = document.createElement('style');
      cssEl.id = 'cd-early-css';
      cssEl.textContent = data.combinedCss;
      root.appendChild(cssEl);
    }

    if (useCustomShell) {
      try {
        localStorage.removeItem('uit_custom_theme_css');
        localStorage.removeItem('uit_custom_theme_name');
        localStorage.removeItem('uit_custom_theme_path');
        localStorage.removeItem('uit_custom_theme_active');

        const themeState = data.themeState;
        if (
          themeState &&
          themeState.hasTheme &&
          themeState.enabled &&
          themeState.compiledCss &&
          !document.getElementById('cd-custom-theme-style')
        ) {
          const themeEl = document.createElement('style');
          themeEl.id = 'cd-custom-theme-style';
          themeEl.textContent = themeState.compiledCss;
          root.appendChild(themeEl);
        }
      } catch {}

      if (data.bootCurtainHtml && !document.getElementById('cd-boot-curtain')) {
        root.insertAdjacentHTML('beforeend', data.bootCurtainHtml);
        const curtain = document.getElementById('cd-boot-curtain');
        if (curtain) {
          curtain.style.cssText =
            'position:fixed;inset:0;z-index:2147483646;background-color:var(--col-pri-bg, #0d1117);' +
            'opacity:1;display:flex;align-items:center;justify-content:center;' +
            'transition:opacity 0.65s cubic-bezier(0.22, 1, 0.36, 1);pointer-events:none;';
        }
        const logo = document.getElementById('cd-boot-curtain-logo');
        if (logo) {
          if (data.brandWhite) logo.src = data.brandWhite;
          else logo.remove();
        }
      }
    }

    if (data.earlyBootstrapScript) {
      const scriptEl = document.createElement('script');
      scriptEl.textContent = data.earlyBootstrapScript;
      root.appendChild(scriptEl);
      scriptEl.remove();
    }
  };

  if (document.documentElement) {
    injectIntoRoot(document.documentElement);
  } else {
    const rootObserver = new MutationObserver(() => {
      if (document.documentElement) {
        rootObserver.disconnect();
        injectIntoRoot(document.documentElement);
      }
    });
    rootObserver.observe(document, { childList: true });
  }

  console.log("%cDừng lại!", "color: red; font-size:4em;");
  console.log("%cViệc sử dụng console chỉ nên được dùng để debug", "color: white; font-size:2em;");
  console.log("%cKhông nên dán mã lạ vào console nếu bạn không biết bạn đang làm gì", "color: white; font-size:2em;");
})();