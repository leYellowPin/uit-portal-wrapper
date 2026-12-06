(() => {
  if (window.__uitConfigModuleInitialized) return;
  window.__uitConfigModuleInitialized = true;

  const STORAGE_KEYS = {
    semiAnon: 'uit_cfg_semi_anon',
    anonLocked: 'uit_cfg_anon_locked',
    anonOverrides: 'uit_cfg_anon_overrides',
    maskStats: 'uit_cfg_mask_stats',
    contentProtection: 'uit_cfg_content_protection',
    funLootbox: 'uit_cfg_fun_lootbox',
    funLootboxLens: 'uit_cfg_fun_lootbox_lens'
  };

  const getDefaultSettings = () => {
    const raw = window.__UIT_DEFAULT_SETTINGS__;
    return {
      appearance: {
        colorScheme: ['light', 'dark', 'system'].includes(raw?.appearance?.colorScheme)
          ? raw.appearance.colorScheme
          : 'system',
        hideSidebar: Boolean(raw?.appearance?.hideSidebar)
      },
      privacy: {
        semiAnon: Boolean(raw?.privacy?.semiAnon),
        anonLocked: Boolean(raw?.privacy?.anonLocked),
        maskStats: Boolean(raw?.privacy?.maskStats),
        contentProtection: Boolean(raw?.privacy?.contentProtection)
      },
      experimental: {
        funLootbox: Boolean(raw?.experimental?.funLootbox),
        funLootboxLens: ['shader', 'css'].includes(raw?.experimental?.funLootboxLens)
          ? raw.experimental.funLootboxLens
          : 'shader'
      }
    };
  };

  const readBoolSetting = (key, fallbackValue) => {
    const stored = localStorage.getItem(key);
    if (stored === null) return Boolean(fallbackValue);
    return stored === '1';
  };

  const ANON_MAX_LEN = 128;
  const ANON_MAX_PIPES = 4;

  const FOCUSABLE_SELECTOR = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])'
  ].join(', ');

  const readJson = (key, fallback) => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  };

  const writeJson = (key, val) => {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {}
  };

  const sanitizeAnonText = (raw) => String(raw ?? '').slice(0, ANON_MAX_LEN);

  const sanitizeAnonMeta = (raw) => {
    const str = String(raw ?? '').slice(0, ANON_MAX_LEN);
    let pipeCount = 0;
    let out = '';
    for (let i = 0; i < str.length; i += 1) {
      const ch = str[i];
      if (ch === '|') {
        if (pipeCount >= ANON_MAX_PIPES) continue;
        pipeCount += 1;
      }
      out += ch;
    }
    return out;
  };

  const applySanitizedInputValue = (inputEl, sanitizer) => {
    const raw = inputEl.value;
    const selStart = inputEl.selectionStart ?? raw.length;
    const sanitizedPrefix = sanitizer(raw.slice(0, selStart));
    const sanitizedFull = sanitizer(raw);
    if (raw !== sanitizedFull) {
      inputEl.value = sanitizedFull;
      const nextPos = Math.min(sanitizedPrefix.length, sanitizedFull.length);
      try {
        inputEl.setSelectionRange(nextPos, nextPos);
      } catch {}
    }
    return sanitizedFull;
  };

  const isSemiAnonEnabled = () =>
    readBoolSetting(STORAGE_KEYS.semiAnon, getDefaultSettings().privacy.semiAnon);
  const isSemiAnonLocked = () =>
    readBoolSetting(STORAGE_KEYS.anonLocked, getDefaultSettings().privacy.anonLocked);
  const isMaskStatsEnabled = () =>
    readBoolSetting(STORAGE_KEYS.maskStats, getDefaultSettings().privacy.maskStats);
  const isFunLootboxEnabled = () =>
    readBoolSetting(STORAGE_KEYS.funLootbox, getDefaultSettings().experimental.funLootbox);
  const getFunLootboxLens = () => {
    const stored = localStorage.getItem(STORAGE_KEYS.funLootboxLens);
    if (stored === 'shader' || stored === 'css') return stored;
    return getDefaultSettings().experimental.funLootboxLens;
  };
  const isContentProtectionEnabled = () => {
    const stored = localStorage.getItem(STORAGE_KEYS.contentProtection);
    if (stored === null) {
      if (localStorage.getItem(STORAGE_KEYS.maskStats) === '1') {
        localStorage.setItem(STORAGE_KEYS.contentProtection, '1');
        return true;
      }
      return getDefaultSettings().privacy.contentProtection;
    }
    return stored === '1';
  };

  const getAnonOverrides = () => {
    const data = readJson(STORAGE_KEYS.anonOverrides, {});
    if (!data || typeof data !== 'object') return {};
    return {
      ...data,
      ...(typeof data.name === 'string' ? { name: sanitizeAnonText(data.name) } : {}),
      ...(typeof data.meta === 'string' ? { meta: sanitizeAnonMeta(data.meta) } : {}),
      ...(typeof data.greeting === 'string' ? { greeting: sanitizeAnonText(data.greeting) } : {})
    };
  };

  const setAnonOverrides = (patch) => {
    const cleanPatch = { ...patch };
    if (typeof cleanPatch.name === 'string') cleanPatch.name = sanitizeAnonText(cleanPatch.name);
    if (typeof cleanPatch.meta === 'string') cleanPatch.meta = sanitizeAnonMeta(cleanPatch.meta);
    if (typeof cleanPatch.greeting === 'string') cleanPatch.greeting = sanitizeAnonText(cleanPatch.greeting);
    const next = { ...getAnonOverrides(), ...cleanPatch };
    writeJson(STORAGE_KEYS.anonOverrides, next);
    return next;
  };

  const clearAnonOverrides = () => {
    localStorage.removeItem(STORAGE_KEYS.anonOverrides);
  };

  // Screen capture privacy
  let activeDisplayTracks = 0;
  let externalCaptureDetected = false;
  let hasNativeCaptureBridge = false;
  let captureLocked = false;
  let captureLockTimer = null;

  const lockHoverReveal = (durationMs = 1500) => {
    captureLocked = true;
    syncBodyPrivacyClasses();
    clearTimeout(captureLockTimer);
    captureLockTimer = setTimeout(() => {
      if (activeDisplayTracks === 0 && !externalCaptureDetected && document.hasFocus() && !document.hidden) {
        captureLocked = false;
        syncBodyPrivacyClasses();
      }
    }, durationMs);
  };

  const getModifiedProfileFlags = () => {
    if (!isSemiAnonEnabled()) {
      return { nameModified: false, avatarModified: false, metaModified: false };
    }
    const overrides = getAnonOverrides();
    return {
      nameModified: typeof overrides.name === 'string' && overrides.name.trim().length > 0,
      avatarModified: typeof overrides.avatar === 'string' && overrides.avatar.trim().length > 0,
      metaModified: typeof overrides.meta === 'string' && overrides.meta.trim().length > 0
    };
  };

  const syncNativeContentProtection = (enabled) => {
    if (typeof window.uitConfig?.setContentProtection === 'function') {
      window.uitConfig.setContentProtection(Boolean(enabled)).catch(() => {});
    }
  };

  const syncBodyPrivacyClasses = () => {
    if (!document.body) return;
    const semiAnon = isSemiAnonEnabled();
    const anonLocked = semiAnon && isSemiAnonLocked();
    const maskEnabled = isMaskStatsEnabled();
    const isLocked = maskEnabled && (
      captureLocked ||
      activeDisplayTracks > 0 ||
      externalCaptureDetected ||
      document.hidden ||
      !document.hasFocus()
    );
    const { nameModified, avatarModified, metaModified } = getModifiedProfileFlags();

    document.body.classList.toggle('cd-semi-anon-active', semiAnon);
    document.body.classList.toggle('cd-semi-anon-locked', anonLocked);
    document.body.classList.toggle('cd-mask-feature-enabled', maskEnabled);
    document.body.classList.toggle('cd-mask-stats-active', maskEnabled);
    document.body.classList.toggle('cd-capture-locked', isLocked);
    document.body.classList.toggle('cd-mask-unmodified-name', maskEnabled && !nameModified);
    document.body.classList.toggle('cd-mask-unmodified-avatar', maskEnabled && !avatarModified);
    document.body.classList.toggle('cd-mask-unmodified-meta', maskEnabled && !metaModified);
    document.body.classList.toggle('cd-fun-lootbox-enabled', isFunLootboxEnabled());
  };

  // Hook navigator.mediaDevices.getDisplayMedia in renderer
  if (navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === 'function') {
    const origGetDisplayMedia = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getDisplayMedia = async (...args) => {
      const stream = await origGetDisplayMedia(...args);
      const tracks = stream.getVideoTracks();
      if (tracks.length > 0) {
        activeDisplayTracks += tracks.length;
        syncBodyPrivacyClasses();
        tracks.forEach((track) => {
          track.addEventListener('ended', () => {
            activeDisplayTracks = Math.max(0, activeDisplayTracks - 1);
            syncBodyPrivacyClasses();
          }, { once: true });
        });
      }
      return stream;
    };
  }

  // Subscribe to Electron main-process OS capture detection if exposed in preload
  const bindNativeCaptureBridge = () => {
    if (typeof window.uitConfig?.getCaptureState === 'function') {
      hasNativeCaptureBridge = true;
      window.uitConfig.getCaptureState()
        .then((res) => {
          externalCaptureDetected = Boolean(res?.capturing);
          syncBodyPrivacyClasses();
        })
        .catch(() => {});
    }
    if (typeof window.uitConfig?.onCaptureStateChange === 'function') {
      hasNativeCaptureBridge = true;
      window.uitConfig.onCaptureStateChange((res) => {
        externalCaptureDetected = Boolean(res?.capturing);
        syncBodyPrivacyClasses();
      });
    }
  };

  const getEffectiveProfile = (baseProfile) => {
    if (!baseProfile || !isSemiAnonEnabled()) return baseProfile;
    const overrides = getAnonOverrides();
    return {
      name: typeof overrides.name === 'string' && overrides.name.trim() ? overrides.name : baseProfile.name,
      meta: typeof overrides.meta === 'string' ? overrides.meta : baseProfile.meta,
      avatar: typeof overrides.avatar === 'string' && overrides.avatar ? overrides.avatar : baseProfile.avatar,
      greeting: typeof overrides.greeting === 'string' ? overrides.greeting : ''
    };
  };

  const makeElementEditable = (el, onCommit) => {
    if (!el || el.dataset.anonBound === '1') return;
    el.dataset.anonBound = '1';

    el.addEventListener('click', (e) => {
      if (!isSemiAnonEnabled() || isSemiAnonLocked()) return;
      e.preventDefault();
      e.stopPropagation();
      el.setAttribute('contenteditable', 'plaintext-only');
      el.focus();
    });

    el.addEventListener('input', () => {
      if (!isSemiAnonEnabled() || isSemiAnonLocked()) return;
      const raw = el.textContent || '';
      if (raw.length > ANON_MAX_LEN) {
        el.textContent = raw.slice(0, ANON_MAX_LEN);
      }
    });

    el.addEventListener('keydown', (e) => {
      if (!isSemiAnonEnabled()) return;
      if (e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault();
        el.blur();
      }
    });

    el.addEventListener('blur', () => {
      el.removeAttribute('contenteditable');
      if (!isSemiAnonEnabled() || isSemiAnonLocked()) return;
      const cleaned = sanitizeAnonText(el.textContent.trim());
      el.textContent = cleaned;
      onCommit(cleaned);
      syncBodyPrivacyClasses();
    });
  };

  const bindTrangChuAnonEditor = () => {
    syncBodyPrivacyClasses();

    const nameEl = document.getElementById('cd-user-name');
    const greetingEl = document.getElementById('cd-user-greeting');
    const avatarEl = document.getElementById('cd-user-avatar');
    const metaEl = document.getElementById('cd-user-meta');

    if (isSemiAnonEnabled()) {
      const overrides = getAnonOverrides();
      if (greetingEl && overrides.greeting) {
        greetingEl.textContent = overrides.greeting;
      }
    }

    makeElementEditable(nameEl, (val) => {
      setAnonOverrides({ name: val });
    });

    makeElementEditable(greetingEl, (val) => {
      setAnonOverrides({ greeting: val });
    });

    if (metaEl) {
      metaEl.querySelectorAll('.cd-user-meta-pill').forEach((pill) => {
        makeElementEditable(pill, () => {
          const allPills = Array.from(metaEl.querySelectorAll('.cd-user-meta-pill'))
            .map((p) => p.textContent.replace(/\|/g, '').trim())
            .filter(Boolean)
            .slice(0, ANON_MAX_PIPES + 1);
          setAnonOverrides({ meta: sanitizeAnonMeta(allPills.join(' | ')) });
        });
      });
    }

    if (avatarEl && avatarEl.dataset.anonBound !== '1') {
      avatarEl.dataset.anonBound = '1';
      avatarEl.title = 'Bấm để đổi ảnh đại diện khi bật chế độ bán ẩn danh';
      avatarEl.addEventListener('click', () => {
        if (!isSemiAnonEnabled() || isSemiAnonLocked()) return;
        const fileInput = document.getElementById('cd-cfg-anon-avatar-input');
        fileInput?.click();
      });
    }
  };

  const formatBytes = (bytes) => {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  };

  const getModalFocusableElements = (modal) => {
    if (!modal) return [];
    return Array.from(modal.querySelectorAll(FOCUSABLE_SELECTOR)).filter(
      (el) => el.tabIndex >= 0 && !el.hidden && !el.closest('[hidden]') && el.offsetParent !== null
    );
  };

  const syncThemeWidget = async () => {
    const overlay = document.getElementById('cd-config-modal-overlay');
    if (!overlay) return;

    let state = typeof window.__getThemeState === 'function'
      ? window.__getThemeState()
      : window.__UIT_THEME_STATE__;

    if (!state && typeof window.uitTheme?.getState === 'function') {
      state = await window.uitTheme.getState().catch(() => null);
    }

    const themeState = state || {
      hasTheme: false,
      enabled: false,
      themeDir: '',
      metadata: null,
      compatibility: null
    };

    const schemeSelect = document.getElementById('cd-cfg-color-scheme');
    if (schemeSelect) {
      schemeSelect.value =
        localStorage.getItem('uit_theme_mode') || getDefaultSettings().appearance.colorScheme;
    }

    const iconWrapEl = document.getElementById('cd-cfg-theme-icon-wrap');
    const iconEl = document.getElementById('cd-cfg-theme-icon');
    const fallbackIconEl = document.getElementById('cd-cfg-theme-fallback-icon');
    const nameEl = document.getElementById('cd-cfg-theme-name');
    const versionEl = document.getElementById('cd-cfg-theme-version');
    const authorEl = document.getElementById('cd-cfg-theme-author');
    const descEl = document.getElementById('cd-cfg-theme-desc');
    const pathEl = document.getElementById('cd-cfg-theme-path');
    const warnEl = document.getElementById('cd-cfg-theme-warn');

    const toggleBtn = document.getElementById('cd-cfg-theme-toggle-btn');
    const reloadBtn = document.getElementById('cd-cfg-theme-reload-btn');
    const selectBtn = document.getElementById('cd-cfg-theme-select-btn');
    const removeBtn = document.getElementById('cd-cfg-theme-remove-btn');

    const meta = themeState.metadata;
    const hasTheme = Boolean(themeState.hasTheme && meta);
    const hasPackIcon = Boolean(hasTheme && meta.iconUrl);

    if (iconWrapEl) {
      iconWrapEl.classList.toggle('has-pack-icon', hasPackIcon);
    }

    if (hasTheme) {
      if (iconEl && fallbackIconEl) {
        if (hasPackIcon) {
          iconEl.src = meta.iconUrl;
          iconEl.hidden = false;
          fallbackIconEl.hidden = true;
        } else {
          iconEl.removeAttribute('src');
          iconEl.hidden = true;
          fallbackIconEl.hidden = false;
        }
      }

      if (nameEl) {
        nameEl.textContent = meta.name || 'Gói giao diện tùy chỉnh';
      }

      if (versionEl) {
        if (meta.version) {
          versionEl.textContent = `v${meta.version.replace(/^v/i, '')}`;
          versionEl.hidden = false;
        } else {
          versionEl.textContent = '';
          versionEl.hidden = true;
        }
      }

      if (authorEl) {
        if (meta.author) {
          authorEl.textContent = `Tác giả: ${meta.author}`;
          authorEl.hidden = false;
        } else {
          authorEl.textContent = '';
          authorEl.hidden = true;
        }
      }

      if (descEl) {
        descEl.textContent = meta.description
          ? meta.description
          : 'Gói giao diện này không có mô tả.';
      }

      if (pathEl) {
        if (themeState.themeDir) {
          pathEl.textContent = themeState.themeDir;
          pathEl.title = themeState.themeDir;
          pathEl.hidden = false;
        } else {
          pathEl.textContent = '';
          pathEl.removeAttribute('title');
          pathEl.hidden = true;
        }
      }

      if (warnEl) {
        if (themeState.compatibility && !themeState.compatibility.compatible) {
          warnEl.textContent = `Cảnh báo: Gói giao diện yêu cầu phiên bản ${themeState.compatibility.requiredVersion} (hiện tại: ${themeState.compatibility.appVersion}).`;
          warnEl.hidden = false;
        } else {
          warnEl.textContent = '';
          warnEl.hidden = true;
        }
      }
    } else {
      if (iconEl && fallbackIconEl) {
        iconEl.removeAttribute('src');
        iconEl.hidden = true;
        fallbackIconEl.hidden = false;
      }
      if (nameEl) nameEl.textContent = 'Giao diện mặc định';
      if (versionEl) {
        versionEl.textContent = '';
        versionEl.hidden = true;
      }
      if (authorEl) {
        authorEl.textContent = '';
        authorEl.hidden = true;
      }
      if (descEl) {
        descEl.textContent = 'Giao diện mặc định của ứng dụng.';
      }
      if (pathEl) {
        pathEl.textContent = '';
        pathEl.removeAttribute('title');
        pathEl.hidden = true;
      }
      if (warnEl) {
        warnEl.textContent = '';
        warnEl.hidden = true;
      }
    }

    if (toggleBtn) {
      toggleBtn.hidden = !hasTheme;
      toggleBtn.textContent = themeState.enabled ? 'Tắt giao diện' : 'Bật giao diện';
    }
    if (reloadBtn) {
      reloadBtn.hidden = !hasTheme;
    }
    if (selectBtn) {
      selectBtn.textContent = hasTheme ? 'Đổi thư mục giao diện' : 'Chọn thư mục giao diện';
      selectBtn.classList.toggle('cd-config-btn-primary', !hasTheme);
    }
    if (removeBtn) {
      removeBtn.hidden = !hasTheme;
    }

    overlay.__recomputeSectionOffsets?.();
  };

  let initialHardwareAccel = null;
  let lastFocusedElement = null;

  const syncAnonLockState = () => {
    const locked = isSemiAnonLocked();
    const anonNameInput = document.getElementById('cd-cfg-anon-name');
    const anonMetaInput = document.getElementById('cd-cfg-anon-meta');
    const anonAvatarBtn = document.getElementById('cd-cfg-anon-avatar-btn');
    const anonResetBtn = document.getElementById('cd-cfg-anon-reset-btn');
    const anonLockBtn = document.getElementById('cd-cfg-anon-lock-btn');

    if (anonNameInput) anonNameInput.disabled = locked;
    if (anonMetaInput) anonMetaInput.disabled = locked;
    if (anonAvatarBtn) anonAvatarBtn.disabled = locked;
    if (anonResetBtn) anonResetBtn.disabled = locked;

    if (anonLockBtn) {
      const actionText = locked ? 'Mở khóa chỉnh sửa' : 'Khóa chỉnh sửa';
      anonLockBtn.setAttribute('aria-pressed', locked ? 'true' : 'false');
      anonLockBtn.setAttribute('aria-label', actionText);
      anonLockBtn.title = actionText;
      anonLockBtn.classList.toggle('is-locked', locked);
    }

    syncBodyPrivacyClasses();
  };

  const ensureModalMounted = () => {
    let overlay = document.getElementById('cd-config-modal-overlay');
    if (!overlay && window.__UIT_CONFIG_MODAL_HTML__ && document.documentElement) {
      document.documentElement.insertAdjacentHTML('beforeend', window.__UIT_CONFIG_MODAL_HTML__);
      overlay = document.getElementById('cd-config-modal-overlay');
    }
    if (!overlay || overlay.dataset.bound === '1') return overlay;
    overlay.dataset.bound = '1';

    const scrollEl = document.getElementById('cd-config-main') || document.getElementById('cd-config-content');
    const navEl = document.getElementById('cd-config-nav');
    const tabs = Array.from(overlay.querySelectorAll('.cd-config-tab'));
    const sections = Array.from(overlay.querySelectorAll('.cd-config-section'));

    const setActiveTab = (targetId) => {
      tabs.forEach((tab) => {
        const isActive = tab.dataset.target === targetId;
        tab.classList.toggle('is-active', isActive);
        tab.setAttribute('aria-selected', isActive ? 'true' : 'false');
        tab.tabIndex = isActive ? 0 : -1;
      });
    };

    if (tabs.length > 0) {
      const initialTab = tabs.find((t) => t.classList.contains('is-active')) || tabs[0];
      if (initialTab?.dataset.target) {
        setActiveTab(initialTab.dataset.target);
      }
    }

    let sectionOffsets = [];
    const recomputeSectionOffsets = () => {
      if (!scrollEl) return;
      const baseTop = scrollEl.getBoundingClientRect().top;
      const currentScroll = scrollEl.scrollTop;
      sectionOffsets = sections.map((sec) => ({
        id: sec.dataset.section || sec.id,
        top: Math.round(sec.getBoundingClientRect().top - baseTop + currentScroll)
      }));
    };

    const funLootboxInput = document.getElementById('cd-cfg-fun-lootbox');
    const lootboxLensBox = document.getElementById('cd-cfg-lootbox-lens-box');
    const funLootboxLensSelect = document.getElementById('cd-cfg-fun-lootbox-lens');

    funLootboxInput?.addEventListener('change', () => {
      const enabled = funLootboxInput.checked;
      localStorage.setItem(STORAGE_KEYS.funLootbox, enabled ? '1' : '0');
      if (lootboxLensBox) lootboxLensBox.hidden = !enabled;
      syncBodyPrivacyClasses();
      recomputeSectionOffsets();
      window.__syncGradeLootboxButton?.();
    });

    funLootboxLensSelect?.addEventListener('change', () => {
      const mode = funLootboxLensSelect.value === 'css' ? 'css' : 'shader';
      localStorage.setItem(STORAGE_KEYS.funLootboxLens, mode);
      window.__syncGradeLootboxButton?.();
    });

    let programmaticTargetId = '';
    let programmaticTimer = null;

    tabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        const targetId = tab.dataset.target;
        const targetEl = targetId ? document.getElementById(targetId) : null;
        if (!targetEl || !scrollEl) return;
        recomputeSectionOffsets();
        setActiveTab(targetId);
        programmaticTargetId = targetId;
        clearTimeout(programmaticTimer);
        programmaticTimer = setTimeout(() => {
          programmaticTargetId = '';
        }, 550);
        const match = sectionOffsets.find((s) => s.id === targetId);
        const topOffset = match ? match.top - 22 : 0;
        scrollEl.scrollTo({ top: Math.max(0, topOffset), behavior: 'smooth' });
      });
    });

    navEl?.addEventListener('keydown', (e) => {
      if (tabs.length === 0) return;
      const currentIndex = tabs.indexOf(document.activeElement);
      if (currentIndex === -1) return;

      let nextIndex = -1;
      if (e.key === 'ArrowDown') {
        nextIndex = (currentIndex + 1) % tabs.length;
      } else if (e.key === 'ArrowUp') {
        nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
      } else if (e.key === 'Home') {
        nextIndex = 0;
      } else if (e.key === 'End') {
        nextIndex = tabs.length - 1;
      }

      if (nextIndex === -1) return;
      e.preventDefault();
      const nextTab = tabs[nextIndex];
      nextTab.focus();
      nextTab.click();
    });

    let scrollRafPending = false;
    const syncActiveTabFromScroll = () => {
      scrollRafPending = false;
      if (!scrollEl || sectionOffsets.length === 0) return;
      if (programmaticTargetId) {
        setActiveTab(programmaticTargetId);
        return;
      }
      const atBottom = scrollEl.scrollTop + scrollEl.clientHeight >= scrollEl.scrollHeight - 6;
      if (atBottom) {
        setActiveTab(sectionOffsets[sectionOffsets.length - 1].id);
        return;
      }
      const scrollPos = scrollEl.scrollTop + 56;
      let activeId = sectionOffsets[0].id;
      for (let i = 0; i < sectionOffsets.length; i += 1) {
        if (sectionOffsets[i].top <= scrollPos) {
          activeId = sectionOffsets[i].id;
        }
      }
      setActiveTab(activeId);
    };

    scrollEl?.addEventListener('scroll', () => {
      if (!scrollRafPending) {
        scrollRafPending = true;
        requestAnimationFrame(syncActiveTabFromScroll);
      }
    }, { passive: true });

    window.addEventListener('resize', () => {
      if (!overlay.hidden) {
        recomputeSectionOffsets();
        syncActiveTabFromScroll();
      }
    });

    overlay.__recomputeSectionOffsets = recomputeSectionOffsets;
    overlay.__syncActiveTabFromScroll = syncActiveTabFromScroll;

    document.getElementById('cd-config-close-btn')?.addEventListener('click', closeConfigModal);
    overlay.addEventListener('mousedown', (e) => {
      if (e.target === overlay) closeConfigModal();
    });

    // Privacy controls
    const semiAnonInput = document.getElementById('cd-cfg-semi-anon');
    const anonEditorBox = document.getElementById('cd-cfg-anon-editor-box');
    const anonNameInput = document.getElementById('cd-cfg-anon-name');
    const anonMetaInput = document.getElementById('cd-cfg-anon-meta');
    const anonLockBtn = document.getElementById('cd-cfg-anon-lock-btn');
    const anonAvatarBtn = document.getElementById('cd-cfg-anon-avatar-btn');
    const anonAvatarInput = document.getElementById('cd-cfg-anon-avatar-input');
    const anonResetBtn = document.getElementById('cd-cfg-anon-reset-btn');
    const maskStatsInput = document.getElementById('cd-cfg-mask-stats');
    const contentProtectionInput = document.getElementById('cd-cfg-content-protection');

    const refreshProfileView = () => {
      syncBodyPrivacyClasses();
      if (typeof window.__bindTrangChuControls === 'function') {
        window.__bindTrangChuControls();
      }
    };

    semiAnonInput?.addEventListener('change', () => {
      const enabled = semiAnonInput.checked;
      localStorage.setItem(STORAGE_KEYS.semiAnon, enabled ? '1' : '0');
      if (anonEditorBox) anonEditorBox.hidden = !enabled;
      syncAnonLockState();
      recomputeSectionOffsets();
      refreshProfileView();
    });

    anonNameInput?.addEventListener('input', () => {
      if (isSemiAnonLocked()) return;
      const cleaned = applySanitizedInputValue(anonNameInput, sanitizeAnonText);
      setAnonOverrides({ name: cleaned });
      refreshProfileView();
    });

    anonMetaInput?.addEventListener('input', () => {
      if (isSemiAnonLocked()) return;
      const cleaned = applySanitizedInputValue(anonMetaInput, sanitizeAnonMeta);
      setAnonOverrides({ meta: cleaned });
      refreshProfileView();
    });

    anonLockBtn?.addEventListener('click', () => {
      const nextLocked = !isSemiAnonLocked();
      localStorage.setItem(STORAGE_KEYS.anonLocked, nextLocked ? '1' : '0');
      syncAnonLockState();
    });

    anonAvatarBtn?.addEventListener('click', () => {
      if (isSemiAnonLocked()) return;
      anonAvatarInput?.click();
    });

    anonAvatarInput?.addEventListener('change', () => {
      if (isSemiAnonLocked()) return;
      const file = anonAvatarInput.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setAnonOverrides({ avatar: reader.result });
          refreshProfileView();
        }
      };
      reader.readAsDataURL(file);
      anonAvatarInput.value = '';
    });

    anonResetBtn?.addEventListener('click', () => {
      if (isSemiAnonLocked()) return;
      clearAnonOverrides();
      if (anonNameInput) anonNameInput.value = '';
      if (anonMetaInput) anonMetaInput.value = '';
      refreshProfileView();
    });

    maskStatsInput?.addEventListener('change', () => {
      const enabled = maskStatsInput.checked;
      localStorage.setItem(STORAGE_KEYS.maskStats, enabled ? '1' : '0');
      syncBodyPrivacyClasses();
    });

    contentProtectionInput?.addEventListener('change', () => {
      const enabled = contentProtectionInput.checked;
      localStorage.setItem(STORAGE_KEYS.contentProtection, enabled ? '1' : '0');
      syncNativeContentProtection(enabled);
    });

    // Appearance controls
    const schemeSelect = document.getElementById('cd-cfg-color-scheme');
    schemeSelect?.addEventListener('change', async () => {
      if (typeof window.__setThemeColorScheme === 'function') {
        await window.__setThemeColorScheme(schemeSelect.value);
      } else {
        localStorage.setItem('uit_theme_mode', schemeSelect.value);
        window.__applySavedCustomTheme?.();
      }
      await syncThemeWidget();
    });

    const hideSidebarInput = document.getElementById('cd-cfg-hide-sidebar');
    hideSidebarInput?.addEventListener('change', () => {
      document.getElementById('cd-toggle-sidebar-btn')?.click();
    });

    const applyUpdatedThemePackState = async (nextState) => {
      if (!nextState) return;
      window.__UIT_THEME_STATE__ = nextState;
      if (typeof window.__applyThemeState === 'function') {
        window.__applyThemeState(nextState);
      }
      await syncThemeWidget();
    };

    const themeToggleBtn = document.getElementById('cd-cfg-theme-toggle-btn');
    const themeReloadBtn = document.getElementById('cd-cfg-theme-reload-btn');
    const themeSelectBtn = document.getElementById('cd-cfg-theme-select-btn');
    const themeRemoveBtn = document.getElementById('cd-cfg-theme-remove-btn');

    themeToggleBtn?.addEventListener('click', async () => {
      if (typeof window.uitTheme?.setEnabled !== 'function') return;
      const current = typeof window.__getThemeState === 'function'
        ? window.__getThemeState()
        : window.__UIT_THEME_STATE__;
      const updated = await window.uitTheme.setEnabled(!current?.enabled);
      if (updated) {
        await applyUpdatedThemePackState(updated);
      }
    });

    themeReloadBtn?.addEventListener('click', async () => {
      if (typeof window.uitTheme?.reload !== 'function') return;
      themeReloadBtn.disabled = true;
      try {
        const updated = await window.uitTheme.reload();
        if (updated) {
          await applyUpdatedThemePackState(updated);
        }
      } finally {
        themeReloadBtn.disabled = false;
      }
    });

    themeSelectBtn?.addEventListener('click', async () => {
      if (typeof window.uitTheme?.selectFolder !== 'function') return;
      const res = await window.uitTheme.selectFolder();
      if (res && !res.canceled && res.state) {
        const suggestedScheme = res.state.metadata?.defaultScheme;
        if (res.newlyApplied && ['light', 'dark', 'system'].includes(suggestedScheme)) {
          localStorage.setItem('uit_theme_mode', suggestedScheme);
        }
        await applyUpdatedThemePackState(res.state);
      }
    });

    themeRemoveBtn?.addEventListener('click', async () => {
      if (typeof window.uitTheme?.clear !== 'function') return;
      const updated = await window.uitTheme.clear();
      if (updated) {
        await applyUpdatedThemePackState(updated);
      }
    });

    // System & Startup controls
    const startupInput = document.getElementById('cd-cfg-open-startup');
    const trayInput = document.getElementById('cd-cfg-minimize-tray');
    const hwAccelInput = document.getElementById('cd-cfg-hw-accel');
    const restartBanner = document.getElementById('cd-cfg-restart-banner');
    const restartBtn = document.getElementById('cd-cfg-restart-btn');

    startupInput?.addEventListener('change', async () => {
      if (window.uitConfig?.update) {
        await window.uitConfig.update({ openAtLogin: startupInput.checked });
      }
    });

    trayInput?.addEventListener('change', async () => {
      if (window.uitConfig?.update) {
        await window.uitConfig.update({ minimizeToTray: trayInput.checked });
      }
    });

    hwAccelInput?.addEventListener('change', async () => {
      if (window.uitConfig?.update) {
        await window.uitConfig.update({ hardwareAcceleration: hwAccelInput.checked });
      }
      if (restartBanner && initialHardwareAccel !== null) {
        restartBanner.hidden = hwAccelInput.checked === initialHardwareAccel;
        recomputeSectionOffsets();
      }
    });

    restartBtn?.addEventListener('click', () => {
      window.uitConfig?.relaunch?.();
    });

    // Clear Cache control
    const clearCacheBtn = document.getElementById('cd-cfg-clear-cache-btn');
    const cacheDescEl = document.getElementById('cd-cfg-cache-desc');
    clearCacheBtn?.addEventListener('click', async () => {
      if (!window.uitConfig?.clearCache) return;
      clearCacheBtn.disabled = true;
      clearCacheBtn.textContent = 'Đang xóa...';
      window.__clearHoSoRscCache?.();
      window.__clearTkbDangKyCache?.();
      const res = await window.uitConfig.clearCache();
      clearCacheBtn.textContent = 'Đã xóa bộ nhớ đệm';
      if (cacheDescEl && res) {
        cacheDescEl.textContent = `Dung lượng bộ nhớ đệm hiện tại: ${formatBytes(res.cacheSize)}.`;
      }
      setTimeout(() => {
        clearCacheBtn.disabled = false;
        clearCacheBtn.textContent = 'Xóa bộ nhớ đệm';
      }, 1600);
    });

    // Reset to Defaults control
    const resetDefaultsBtn = document.getElementById('cd-cfg-reset-defaults-btn');
    let resetConfirmPending = false;
    let resetConfirmTimer = null;

    resetDefaultsBtn?.addEventListener('click', async () => {
      if (!resetConfirmPending) {
        resetConfirmPending = true;
        resetDefaultsBtn.textContent = 'Xác nhận khôi phục?';
        clearTimeout(resetConfirmTimer);
        resetConfirmTimer = setTimeout(() => {
          resetConfirmPending = false;
          if (!resetDefaultsBtn.disabled) {
            resetDefaultsBtn.textContent = 'Khôi phục mặc định';
          }
        }, 3000);
        return;
      }

      resetConfirmPending = false;
      clearTimeout(resetConfirmTimer);
      resetDefaultsBtn.disabled = true;
      resetDefaultsBtn.textContent = 'Đang khôi phục...';

      try {
        const res = typeof window.uitConfig?.resetDefaults === 'function'
          ? await window.uitConfig.resetDefaults()
          : null;

        if (res?.defaultSettings) {
          window.__UIT_DEFAULT_SETTINGS__ = res.defaultSettings;
        }

        const defaults = getDefaultSettings();

        Object.values(STORAGE_KEYS).forEach((key) => localStorage.removeItem(key));
        localStorage.removeItem('uit_theme_mode');
        localStorage.removeItem('uit_sidebar_hidden');

        if (defaults.appearance.hideSidebar) {
          localStorage.setItem('uit_sidebar_hidden', '1');
        }

        if (typeof window.__setThemeColorScheme === 'function') {
          await window.__setThemeColorScheme(defaults.appearance.colorScheme);
        } else {
          const mode = defaults.appearance.colorScheme;
          const effective = (mode === 'light' || mode === 'dark')
            ? mode
            : (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
          document.documentElement?.setAttribute('data-theme', effective);
        }

        if (res?.themeState) {
          window.__UIT_THEME_STATE__ = res.themeState;
          if (typeof window.__applyThemeState === 'function') {
            window.__applyThemeState(res.themeState);
          }
        }

        const currentlyHidden = document.body?.classList.contains('cd-sidebar-hidden') ||
          document.documentElement?.classList.contains('cd-sidebar-hidden');
        if (typeof currentlyHidden === 'boolean' && currentlyHidden !== defaults.appearance.hideSidebar) {
          document.getElementById('cd-toggle-sidebar-btn')?.click();
        }

        syncNativeContentProtection(isContentProtectionEnabled());
        refreshProfileView();
        window.__syncGradeLootboxButton?.();
        await syncModalValues();

        if (restartBanner && initialHardwareAccel !== null && res?.appConfig) {
          restartBanner.hidden = Boolean(res.appConfig.hardwareAcceleration) === initialHardwareAccel;
        }
        recomputeSectionOffsets();

        resetDefaultsBtn.textContent = 'Đã khôi phục mặc định';
      } catch {
        resetDefaultsBtn.textContent = 'Khôi phục thất bại';
      }

      setTimeout(() => {
        resetDefaultsBtn.disabled = false;
        resetDefaultsBtn.textContent = 'Khôi phục mặc định';
      }, 1600);
    });

    return overlay;
  };

  const syncModalValues = async () => {
    const semiEnabled = isSemiAnonEnabled();
    const overrides = getAnonOverrides();
    const funLootboxEnabled = isFunLootboxEnabled();

    const semiAnonInput = document.getElementById('cd-cfg-semi-anon');
    const anonEditorBox = document.getElementById('cd-cfg-anon-editor-box');
    const anonNameInput = document.getElementById('cd-cfg-anon-name');
    const anonMetaInput = document.getElementById('cd-cfg-anon-meta');
    const maskStatsInput = document.getElementById('cd-cfg-mask-stats');
    const contentProtectionInput = document.getElementById('cd-cfg-content-protection');
    const funLootboxInput = document.getElementById('cd-cfg-fun-lootbox');
    const lootboxLensBox = document.getElementById('cd-cfg-lootbox-lens-box');
    const funLootboxLensSelect = document.getElementById('cd-cfg-fun-lootbox-lens');

    if (semiAnonInput) semiAnonInput.checked = semiEnabled;
    if (anonEditorBox) anonEditorBox.hidden = !semiEnabled;
    if (anonNameInput) anonNameInput.value = sanitizeAnonText(overrides.name || '');
    if (anonMetaInput) anonMetaInput.value = sanitizeAnonMeta(overrides.meta || '');
    if (maskStatsInput) maskStatsInput.checked = isMaskStatsEnabled();
    if (contentProtectionInput) contentProtectionInput.checked = isContentProtectionEnabled();
    if (funLootboxInput) funLootboxInput.checked = funLootboxEnabled;
    if (lootboxLensBox) lootboxLensBox.hidden = !funLootboxEnabled;
    if (funLootboxLensSelect) funLootboxLensSelect.value = getFunLootboxLens();
    syncAnonLockState();

    const hideSidebarInput = document.getElementById('cd-cfg-hide-sidebar');
    if (hideSidebarInput) {
      hideSidebarInput.checked = readBoolSetting(
        'uit_sidebar_hidden',
        getDefaultSettings().appearance.hideSidebar
      );
    }

    await syncThemeWidget();

    if (window.uitConfig?.getState) {
      const state = await window.uitConfig.getState();
      if (state) {
        const startupInput = document.getElementById('cd-cfg-open-startup');
        const trayInput = document.getElementById('cd-cfg-minimize-tray');
        const hwAccelInput = document.getElementById('cd-cfg-hw-accel');
        const cacheDescEl = document.getElementById('cd-cfg-cache-desc');
        const verEl = document.getElementById('cd-cfg-about-version');
        const runtimeEl = document.getElementById('cd-cfg-about-runtime');

        if (startupInput) startupInput.checked = Boolean(state.openAtLogin);
        if (trayInput) trayInput.checked = Boolean(state.minimizeToTray);
        if (hwAccelInput) {
          hwAccelInput.checked = Boolean(state.hardwareAcceleration);
          if (initialHardwareAccel === null) {
            initialHardwareAccel = Boolean(state.hardwareAcceleration);
          }
        }
        if (cacheDescEl && typeof state.cacheSize === 'number') {
          cacheDescEl.textContent = `Dung lượng bộ nhớ đệm hiện tại: ${formatBytes(state.cacheSize)} (không làm đăng xuất tài khoản).`;
        }
        if (verEl) verEl.textContent = `v${state.appVersion || window.__UIT_APP_VERSION__ || '1.0.0'}`;
        if (runtimeEl && state.versions) {
          runtimeEl.textContent = `Electron ${state.versions.electron} / Chromium ${state.versions.chrome}`;
        }
      }
    }
  };

  const openConfigModal = async () => {
    const overlay = ensureModalMounted();
    if (!overlay) return;

    if (document.activeElement instanceof HTMLElement && !overlay.contains(document.activeElement)) {
      lastFocusedElement = document.activeElement;
    }

    await syncModalValues();
    overlay.hidden = false;
    document.documentElement?.classList.add('uit-config-modal-open');

    const searchInput = document.getElementById('cd-search-input');
    const searchResults = document.getElementById('cd-search-results');
    const titlebar = document.getElementById('cd-titlebar');
    if (searchInput) searchInput.blur();
    if (searchResults) searchResults.hidden = true;
    if (titlebar) titlebar.classList.remove('is-compact-search-open');
    document.getElementById('cd-search-toggle-btn')?.setAttribute('aria-expanded', 'false');

    const themeDropdown = document.getElementById('cd-theme-dropdown');
    if (themeDropdown) themeDropdown.hidden = true;
    document.getElementById('cd-import-theme-btn')?.setAttribute('aria-expanded', 'false');

    const moreDropdown = document.getElementById('cd-more-dropdown');
    if (moreDropdown) moreDropdown.hidden = true;
    document.getElementById('cd-more-menu-btn')?.setAttribute('aria-expanded', 'false');

    requestAnimationFrame(() => {
      overlay.__recomputeSectionOffsets?.();
      overlay.__syncActiveTabFromScroll?.();

      const modal = document.getElementById('cd-config-modal');
      const initialTarget =
        overlay.querySelector('.cd-config-tab.is-active') || getModalFocusableElements(modal)[0];
      initialTarget?.focus();
    });
  };

  const closeConfigModal = () => {
    const overlay = document.getElementById('cd-config-modal-overlay');
    if (overlay) overlay.hidden = true;
    document.documentElement?.classList.remove('uit-config-modal-open');

    if (lastFocusedElement && document.contains(lastFocusedElement)) {
      lastFocusedElement.focus();
    }
    lastFocusedElement = null;
  };

  window.__uitConfig = {
    isSemiAnonEnabled,
    isSemiAnonLocked,
    getEffectiveProfile,
    bindTrangChuAnonEditor,
    syncBodyPrivacyClasses,
    syncThemeWidget,
    setCaptureDetected: (capturing) => {
      hasNativeCaptureBridge = true;
      externalCaptureDetected = Boolean(capturing);
      syncBodyPrivacyClasses();
    },
    openModal: () => openConfigModal(),
    closeModal: () => closeConfigModal()
  };

  window.__openConfigModal = openConfigModal;
  window.__closeConfigModal = closeConfigModal;

  document.addEventListener('keydown', (e) => {
    const overlay = document.getElementById('cd-config-modal-overlay');
    if (!overlay || overlay.hidden) return;

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeConfigModal();
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      e.stopPropagation();
      return;
    }

    if (e.key === 'Tab') {
      const modal = document.getElementById('cd-config-modal');
      const focusables = getModalFocusableElements(modal);
      if (focusables.length === 0) {
        e.preventDefault();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;

      if (!modal || !modal.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
        return;
      }

      if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }, true);

  document.addEventListener('focusin', (e) => {
    const overlay = document.getElementById('cd-config-modal-overlay');
    if (!overlay || overlay.hidden) return;
    const modal = document.getElementById('cd-config-modal');
    if (!modal || modal.contains(e.target)) return;
    const focusables = getModalFocusableElements(modal);
    if (focusables.length > 0) {
      focusables[0].focus();
    }
  }, true);

  bindNativeCaptureBridge();

  if (typeof window.uitConfig?.onCaptureLock === 'function') {
    window.uitConfig.onCaptureLock(() => {
      lockHoverReveal(2000);
    });
  }

  document.documentElement?.addEventListener('mouseleave', () => {
    lockHoverReveal(1500);
  });

  window.addEventListener('blur', () => {
    lockHoverReveal(2000);
  }, true);

  window.addEventListener('focus', () => {
    captureLocked = false;
    clearTimeout(captureLockTimer);
    if (typeof window.uitConfig?.getCaptureState === 'function') {
      window.uitConfig.getCaptureState()
        .then((res) => {
          externalCaptureDetected = Boolean(res?.capturing);
          syncBodyPrivacyClasses();
        })
        .catch(() => {});
    }
    syncBodyPrivacyClasses();
  }, true);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      lockHoverReveal(2000);
    } else {
      syncBodyPrivacyClasses();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (
      e.key === 'PrintScreen' ||
      e.key === 'Meta' ||
      e.key === 'OS' ||
      e.key === 'Shift'
    ) {
      lockHoverReveal(2000);
    }
  }, true);

  syncNativeContentProtection(isContentProtectionEnabled());
  syncBodyPrivacyClasses();
})();