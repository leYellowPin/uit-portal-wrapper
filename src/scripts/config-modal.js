(() => {
  if (window.__uitConfigModuleInitialized) return;
  window.__uitConfigModuleInitialized = true;

  const STORAGE_KEYS = {
    semiAnon: 'uit_cfg_semi_anon',
    anonOverrides: 'uit_cfg_anon_overrides',
    maskStats: 'uit_cfg_mask_stats'
  };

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

  const isSemiAnonEnabled = () => localStorage.getItem(STORAGE_KEYS.semiAnon) === '1';
  const isMaskStatsEnabled = () => localStorage.getItem(STORAGE_KEYS.maskStats) === '1';

  const getAnonOverrides = () => {
    const data = readJson(STORAGE_KEYS.anonOverrides, {});
    return data && typeof data === 'object' ? data : {};
  };

  const setAnonOverrides = (patch) => {
    const next = { ...getAnonOverrides(), ...patch };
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
    document.body.classList.toggle('cd-mask-feature-enabled', maskEnabled);
    document.body.classList.toggle('cd-mask-stats-active', maskEnabled);
    document.body.classList.toggle('cd-capture-locked', isLocked);
    document.body.classList.toggle('cd-mask-unmodified-name', maskEnabled && !nameModified);
    document.body.classList.toggle('cd-mask-unmodified-avatar', maskEnabled && !avatarModified);
    document.body.classList.toggle('cd-mask-unmodified-meta', maskEnabled && !metaModified);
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
      if (!isSemiAnonEnabled()) return;
      e.preventDefault();
      e.stopPropagation();
      el.setAttribute('contenteditable', 'plaintext-only');
      el.focus();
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
      if (!isSemiAnonEnabled()) return;
      onCommit(el.textContent.trim());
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
            .map((p) => p.textContent.trim())
            .filter(Boolean);
          setAnonOverrides({ meta: allPills.join(' | ') });
        });
      });
    }

    if (avatarEl && avatarEl.dataset.anonBound !== '1') {
      avatarEl.dataset.anonBound = '1';
      avatarEl.title = 'Bấm để đổi ảnh đại diện khi bật chế độ bán ẩn danh';
      avatarEl.addEventListener('click', () => {
        if (!isSemiAnonEnabled()) return;
        const fileInput = document.getElementById('cd-cfg-anon-avatar-input');
        fileInput?.click();
      });
    }
  };

  window.__uitConfig = {
    isSemiAnonEnabled,
    getEffectiveProfile,
    bindTrangChuAnonEditor,
    syncBodyPrivacyClasses,
    setCaptureDetected: (capturing) => {
      hasNativeCaptureBridge = true;
      externalCaptureDetected = Boolean(capturing);
      syncBodyPrivacyClasses();
    },
    openModal: () => openConfigModal(),
    closeModal: () => closeConfigModal()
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

  let initialHardwareAccel = null;
  let lastFocusedElement = null;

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
    const anonAvatarBtn = document.getElementById('cd-cfg-anon-avatar-btn');
    const anonAvatarInput = document.getElementById('cd-cfg-anon-avatar-input');
    const anonResetBtn = document.getElementById('cd-cfg-anon-reset-btn');
    const maskStatsInput = document.getElementById('cd-cfg-mask-stats');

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
      recomputeSectionOffsets();
      refreshProfileView();
    });

    anonNameInput?.addEventListener('input', () => {
      setAnonOverrides({ name: anonNameInput.value });
      refreshProfileView();
    });

    anonMetaInput?.addEventListener('input', () => {
      setAnonOverrides({ meta: anonMetaInput.value });
      refreshProfileView();
    });

    anonAvatarBtn?.addEventListener('click', () => anonAvatarInput?.click());
    anonAvatarInput?.addEventListener('change', () => {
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
      clearAnonOverrides();
      if (anonNameInput) anonNameInput.value = '';
      if (anonMetaInput) anonMetaInput.value = '';
      refreshProfileView();
    });

    maskStatsInput?.addEventListener('change', () => {
      const enabled = maskStatsInput.checked;
      localStorage.setItem(STORAGE_KEYS.maskStats, enabled ? '1' : '0');
      syncNativeContentProtection(enabled);
      syncBodyPrivacyClasses();
    });

    // Appearance controls
    const schemeSelect = document.getElementById('cd-cfg-color-scheme');
    schemeSelect?.addEventListener('change', () => {
      localStorage.setItem('uit_theme_mode', schemeSelect.value);
      window.__applySavedCustomTheme?.();
    });

    const hideSidebarInput = document.getElementById('cd-cfg-hide-sidebar');
    hideSidebarInput?.addEventListener('change', () => {
      document.getElementById('cd-toggle-sidebar-btn')?.click();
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

    return overlay;
  };

  const syncModalValues = async () => {
    const semiEnabled = isSemiAnonEnabled();
    const overrides = getAnonOverrides();

    const semiAnonInput = document.getElementById('cd-cfg-semi-anon');
    const anonEditorBox = document.getElementById('cd-cfg-anon-editor-box');
    const anonNameInput = document.getElementById('cd-cfg-anon-name');
    const anonMetaInput = document.getElementById('cd-cfg-anon-meta');
    const maskStatsInput = document.getElementById('cd-cfg-mask-stats');

    if (semiAnonInput) semiAnonInput.checked = semiEnabled;
    if (anonEditorBox) anonEditorBox.hidden = !semiEnabled;
    if (anonNameInput) anonNameInput.value = overrides.name || '';
    if (anonMetaInput) anonMetaInput.value = overrides.meta || '';
    if (maskStatsInput) maskStatsInput.checked = isMaskStatsEnabled();

    const schemeSelect = document.getElementById('cd-cfg-color-scheme');
    if (schemeSelect) {
      schemeSelect.value = localStorage.getItem('uit_theme_mode') || 'system';
    }

    const hideSidebarInput = document.getElementById('cd-cfg-hide-sidebar');
    if (hideSidebarInput) {
      hideSidebarInput.checked = localStorage.getItem('uit_sidebar_hidden') === '1';
    }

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

  syncNativeContentProtection(isMaskStatsEnabled());
  syncBodyPrivacyClasses();
})();