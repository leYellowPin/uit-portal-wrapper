(() => {
  if (window.__uitGradeLootboxInitialized) return;
  window.__uitGradeLootboxInitialized = true;

  const STORAGE_KEY_ENABLED = 'uit_cfg_fun_lootbox';
  const STORAGE_KEY_LENS_MODE = 'uit_cfg_fun_lootbox_lens';
  const STORAGE_KEY_SOUND = 'uit_cfg_fun_lootbox_sound';
  const STORAGE_KEY_SAVED_DATA = 'uit_grade_lootbox_saved_data_v1';
  const STORAGE_KEY_UNSEEN_KEYS = 'uit_grade_lootbox_unseen_keys_v1';
  const API_URL = 'https://portal.uit.edu.vn/api/sinh-vien/bang-diem';

  const TILE_WIDTH = 148;
  const TILE_GAP = 6;
  const TILE_STEP = TILE_WIDTH + TILE_GAP;
  const TOTAL_TILES = 52;
  const WIN_INDEX = 44;
  const UNLOCK_DURATION_MS = 500;
  const SPIN_DURATION_MS = 5800;
  const CENTER_LERP_DURATION_MS = 280;
  const GOLD_FLIP_DELAY_MS = 320;
  const INSPECT_TRANSITION_DELAY_MS = 620;

  let cachedApiData = null;
  let allRollableItems = [];
  let filteredItems = [];
  const selectedKeys = new Set();
  const unseenNewKeys = new Set();
  let syncInFlight = null;
  let hasSyncedThisSession = false;

  let rollQueue = [];
  let rollResults = [];
  let currentRollIdx = 0;
  let isSpinning = false;
  let spinRafId = null;
  let centerLerpRafId = null;
  let stageTimers = [];
  let skipActiveSpinFn = null;
  let audioCtx = null;
  let cachedNoiseBuffer = null;
  let activeLensController = null;
  let activeReelTiles = [];

  const isFeatureEnabled = () => {
    const stored = localStorage.getItem(STORAGE_KEY_ENABLED);
    if (stored === '1') return true;
    if (stored === '0') return false;
    return Boolean(window.__UIT_DEFAULT_SETTINGS__?.experimental?.funLootbox);
  };

  const isSoundEnabled = () => localStorage.getItem(STORAGE_KEY_SOUND) !== '0';

  const getLensMode = () => {
    const stored = localStorage.getItem(STORAGE_KEY_LENS_MODE);
    if (stored === 'css' || stored === 'shader') return stored;
    const def = window.__UIT_DEFAULT_SETTINGS__?.experimental?.funLootboxLens;
    return def === 'css' ? 'css' : 'shader';
  };

  const hasNonEmptyValue = (val) =>
    val !== null && val !== undefined && String(val).trim() !== '';

  const parseNumericScore = (rawScore) => {
    const num = Number.parseFloat(String(rawScore).replace(',', '.'));
    return Number.isNaN(num) ? null : num;
  };

  const getRarityInfo = (rawScore) => {
    const num = parseNumericScore(rawScore);
    if (num === null) {
      return {
        rarityClass: 'cd-lb-rarity-blue',
        tierLabel: 'Mil-Spec',
        isGold: false
      };
    }
    if (num >= 9.0) {
      return {
        rarityClass: 'cd-lb-rarity-gold',
        tierLabel: 'Exceedingly Rare',
        isGold: true
      };
    }
    if (num >= 8.0) {
      return {
        rarityClass: 'cd-lb-rarity-red',
        tierLabel: 'Covert',
        isGold: false
      };
    }
    if (num >= 7.0) {
      return {
        rarityClass: 'cd-lb-rarity-pink',
        tierLabel: 'Classified',
        isGold: false
      };
    }
    if (num >= 5.5) {
      return {
        rarityClass: 'cd-lb-rarity-purple',
        tierLabel: 'Restricted',
        isGold: false
      };
    }
    if (num >= 5.0) {
      return {
        rarityClass: 'cd-lb-rarity-blue',
        tierLabel: 'Mil-Spec',
        isGold: false
      };
    }
    return {
      rarityClass: 'cd-lb-rarity-gray',
      tierLabel: 'Consumer Grade',
      isGold: false
    };
  };

  const getWearCondition = (rawScore) => {
    const num = parseNumericScore(rawScore);
    if (num === null) return 'Standard Issue';
    if (num >= 9.5) return 'Factory New';
    if (num >= 8.0) return 'Minimal Wear';
    if (num >= 6.5) return 'Field-Tested';
    if (num >= 5.0) return 'Well-Worn';
    return 'Battle-Scarred';
  };

  const readSavedSnapshot = () => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_SAVED_DATA);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return null;
      return {
        savedAt: Number(parsed.savedAt) || 0,
        gradeMap: parsed.gradeMap && typeof parsed.gradeMap === 'object' ? parsed.gradeMap : null
      };
    } catch {
      return null;
    }
  };

  const writeSavedSnapshot = (gradeMap) => {
    try {
      localStorage.setItem(
        STORAGE_KEY_SAVED_DATA,
        JSON.stringify({
          savedAt: Date.now(),
          gradeMap
        })
      );
    } catch (err) {
      console.warn('[GradeLootbox] Failed to save grade snapshot:', err);
    }
  };

  const loadUnseenKeysFromStorage = () => {
    unseenNewKeys.clear();
    try {
      const raw = localStorage.getItem(STORAGE_KEY_UNSEEN_KEYS);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        parsed.forEach((k) => {
          if (typeof k === 'string' && k) unseenNewKeys.add(k);
        });
      }
    } catch {}
  };

  const saveUnseenKeysToStorage = () => {
    try {
      localStorage.setItem(STORAGE_KEY_UNSEEN_KEYS, JSON.stringify(Array.from(unseenNewKeys)));
    } catch {}
  };

  const buildGradeMapFromItems = (items) => {
    const map = {};
    items.forEach((item) => {
      map[item.key] = String(item.score).trim();
    });
    return map;
  };

  const syncTriggerButtonBadge = () => {
    const badgeEl = document.getElementById('cd-grade-lootbox-badge');
    const btn = document.getElementById('cd-grade-lootbox-trigger-btn');
    const count = unseenNewKeys.size;

    if (badgeEl) {
      if (count > 0) {
        badgeEl.textContent = count > 99 ? '99+' : String(count);
        badgeEl.hidden = false;
      } else {
        badgeEl.textContent = '';
        badgeEl.hidden = true;
      }
    }

    if (btn) {
      btn.title = count > 0 ? `Mở hộp điểm (${count} kết quả mới)` : 'Mở hộp điểm';
      btn.setAttribute(
        'aria-label',
        count > 0 ? `Mở hộp điểm (${count} kết quả mới)` : 'Mở hộp điểm'
      );
    }
  };

  const ensureAudioContext = () => {
    if (!isSoundEnabled()) return null;
    try {
      const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextCtor) return null;
      if (!audioCtx) audioCtx = new AudioContextCtor();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      if (!cachedNoiseBuffer) {
        const length = Math.max(1, Math.floor(audioCtx.sampleRate * 0.04));
        const buffer = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < length; i += 1) {
          data[i] = Math.random() * 2 - 1;
        }
        cachedNoiseBuffer = buffer;
      }
      return audioCtx;
    } catch {
      return null;
    }
  };

  const playUnlockSound = (stage = 0) => {
    const ctx = ensureAudioContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      const baseFreq = stage === 0 ? 1280 : 1640;
      osc.frequency.setValueAtTime(baseFreq, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.45, now + 0.025);

      gain.gain.setValueAtTime(0.032, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.028);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.03);
    } catch {}
  };

  const playTickSound = (progress = 0) => {
    const ctx = ensureAudioContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const clamped = Math.max(0, Math.min(1, progress));
      const startFreq = 960 - clamped * 280;

      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(startFreq, now);
      osc.frequency.exponentialRampToValueAtTime(startFreq * 0.48, now + 0.016);

      oscGain.gain.setValueAtTime(0.036, now);
      oscGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.018);

      osc.connect(oscGain);
      oscGain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.02);

      if (cachedNoiseBuffer) {
        const noise = ctx.createBufferSource();
        noise.buffer = cachedNoiseBuffer;

        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(2400 - clamped * 500, now);
        filter.Q.setValueAtTime(2.4, now);

        const noiseGain = ctx.createGain();
        noiseGain.gain.setValueAtTime(0.025, now);
        noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.006);

        noise.connect(filter);
        filter.connect(noiseGain);
        noiseGain.connect(ctx.destination);
        noise.start(now);
        noise.stop(now + 0.008);
      }
    } catch {}
  };

  const playRevealSound = (rawScore) => {
    const ctx = ensureAudioContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const num = parseNumericScore(rawScore);

      if (num !== null && num >= 9.0) {
        const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
        notes.forEach((freq, i) => {
          const offset = i * 0.065;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = i % 2 === 0 ? 'triangle' : 'sine';
          osc.frequency.setValueAtTime(freq, now + offset);

          gain.gain.setValueAtTime(0.055, now + offset);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.48);

          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + offset);
          osc.stop(now + offset + 0.5);
        });
        return;
      }

      if (num !== null && num >= 8.0) {
        const subOsc = ctx.createOscillator();
        const subGain = ctx.createGain();
        subOsc.type = 'sine';
        subOsc.frequency.setValueAtTime(118, now);
        subOsc.frequency.exponentialRampToValueAtTime(48, now + 0.34);
        subGain.gain.setValueAtTime(0.09, now);
        subGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);
        subOsc.connect(subGain);
        subGain.connect(ctx.destination);
        subOsc.start(now);
        subOsc.stop(now + 0.38);

        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(420, now);
        filter.frequency.exponentialRampToValueAtTime(2200, now + 0.36);

        [220, 222.5, 329.63].forEach((freq) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(freq, now);
          gain.gain.setValueAtTime(0.024, now);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
          osc.connect(filter);
          filter.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 0.44);
        });
        return;
      }

      if (num === null || num >= 5.5) {
        [523.25, 783.99].forEach((freq, i) => {
          const offset = i * 0.085;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now + offset);
          gain.gain.setValueAtTime(0.058, now + offset);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.3);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + offset);
          osc.stop(now + offset + 0.32);
        });
        return;
      }

      [349.23, 261.63].forEach((freq, i) => {
        const offset = i * 0.095;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + offset);
        gain.gain.setValueAtTime(0.048, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.24);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + 0.26);
      });
    } catch {}
  };

  const syncSoundButtonUI = () => {
    const enabled = isSoundEnabled();
    const btn = document.getElementById('cd-lb-sound-btn');
    const onIcon = document.getElementById('cd-lb-sound-on-icon');
    const offIcon = document.getElementById('cd-lb-sound-off-icon');
    if (btn) {
      btn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
      btn.classList.toggle('is-muted', !enabled);
      btn.title = enabled ? 'Âm thanh: Bật' : 'Âm thanh: Tắt';
    }
    if (onIcon) {
      onIcon.hidden = !enabled;
      onIcon.style.setProperty('display', enabled ? 'block' : 'none', 'important');
    }
    if (offIcon) {
      offIcon.hidden = enabled;
      offIcon.style.setProperty('display', enabled ? 'none' : 'block', 'important');
    }
  };

  const parseEligibleItems = (payload) => {
    const groups = Array.isArray(payload?.bySemester?.semester_groups)
      ? payload.bySemester.semester_groups
      : [];

    const items = [];
    groups.forEach((group, gIdx) => {
      const semKey = String(group?.semester_key || `sem_${gIdx}`);
      const semLabel = String(group?.semester_label || semKey);
      const subjects = Array.isArray(group?.subjects) ? group.subjects : [];

      subjects.forEach((subj, sIdx) => {
        if (!subj || typeof subj !== 'object') return;
        const statusPoint = String(subj.status_point || '').trim().toLowerCase();
        if (statusPoint === 'exempt') return;

        const hasMidterm = hasNonEmptyValue(subj.midterm_score);
        const rawFinal = hasNonEmptyValue(subj.final_point)
          ? subj.final_point
          : (hasNonEmptyValue(subj.final_score) ? subj.final_score : '');
        const hasFinal = hasNonEmptyValue(rawFinal);

        if (!hasMidterm && !hasFinal) return;

        const code = String(subj.subject_code || '').trim();
        const name = String(subj.subject_name || code || 'Môn học').trim();
        const rawId = hasNonEmptyValue(subj.id) ? String(subj.id).trim() : '';
        const baseId = rawId || code || `${name}-${sIdx}`;
        const rawCredits = subj.credits ?? subj.so_tc ?? subj.tin_chi ?? subj.tc;
        const credits = hasNonEmptyValue(rawCredits) ? String(rawCredits).trim() : '';

        if (hasMidterm) {
          items.push({
            key: `${semKey}::${baseId}::midterm`,
            semesterKey: semKey,
            semesterLabel: semLabel,
            subjectCode: code,
            subjectName: name,
            credits,
            gradeType: 'midterm',
            gradeTypeLabel: 'Giữa kỳ',
            score: String(subj.midterm_score).trim()
          });
        }

        if (hasFinal) {
          items.push({
            key: `${semKey}::${baseId}::final`,
            semesterKey: semKey,
            semesterLabel: semLabel,
            subjectCode: code,
            subjectName: name,
            credits,
            gradeType: 'final',
            gradeTypeLabel: 'Cuối kỳ',
            score: String(rawFinal).trim()
          });
        }
      });
    });

    return items;
  };

  const hydrateFromLocalSnapshot = () => {
    loadUnseenKeysFromStorage();
    const saved = readSavedSnapshot();
    if (saved?.gradeMap) {
      const validKeys = new Set(Object.keys(saved.gradeMap));
      let pruned = false;
      Array.from(unseenNewKeys).forEach((k) => {
        if (!validKeys.has(k)) {
          unseenNewKeys.delete(k);
          pruned = true;
        }
      });
      if (pruned) saveUnseenKeysToStorage();
    }
  };

  const fetchGradesFromApi = async () => {
    const res = await fetch(API_URL, {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'application/json' }
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return res.json();
  };

  const syncAndCheckNewGrades = async (forceRefresh = false) => {
    if (syncInFlight) return syncInFlight;
    if (!forceRefresh && hasSyncedThisSession && cachedApiData) {
      return cachedApiData;
    }

    syncInFlight = (async () => {
      const freshPayload = await fetchGradesFromApi();
      const freshItems = parseEligibleItems(freshPayload);
      const nextGradeMap = buildGradeMapFromItems(freshItems);
      const saved = readSavedSnapshot();
      const prevGradeMap = saved?.gradeMap || null;

      const validKeys = new Set(freshItems.map((i) => i.key));
      Array.from(unseenNewKeys).forEach((k) => {
        if (!validKeys.has(k)) unseenNewKeys.delete(k);
      });

      if (prevGradeMap) {
        freshItems.forEach((item) => {
          const prevScore = prevGradeMap[item.key];
          if (prevScore === undefined || String(prevScore) !== String(item.score)) {
            unseenNewKeys.add(item.key);
          }
        });
      }

      saveUnseenKeysToStorage();
      writeSavedSnapshot(nextGradeMap);

      cachedApiData = freshPayload;
      allRollableItems = freshItems;
      hasSyncedThisSession = true;

      Array.from(selectedKeys).forEach((k) => {
        if (!validKeys.has(k)) selectedKeys.delete(k);
      });

      syncTriggerButtonBadge();

      const overlay = document.getElementById('cd-lootbox-modal-overlay');
      if (overlay && !overlay.hidden && (overlay.dataset.view || 'select') === 'select') {
        populateSemesterSelect();
        renderSubjectChecklist();
      }

      return freshPayload;
    })().finally(() => {
      syncInFlight = null;
    });

    return syncInFlight;
  };

  const syncTriggerButtonVisibility = () => {
    const enabled = isFeatureEnabled();
    document.body?.classList.toggle('cd-fun-lootbox-enabled', enabled);
    const btn = document.getElementById('cd-grade-lootbox-trigger-btn');
    if (btn) {
      btn.hidden = !enabled;
      if (btn.dataset.lbBound !== '1') {
        btn.dataset.lbBound = '1';
        btn.addEventListener('click', () => openLootboxModal());
      }
    }
    syncTriggerButtonBadge();
    if (enabled && !hasSyncedThisSession && !syncInFlight) {
      syncAndCheckNewGrades(false).catch(() => {});
    }
  };

  window.__syncGradeLootboxButton = syncTriggerButtonVisibility;

  const populateSemesterSelect = () => {
    const semSelect = document.getElementById('cd-lb-semester-select');
    if (!semSelect) return;

    const prevValue = semSelect.value || 'all';
    const availableSemesters = new Map();
    allRollableItems.forEach((item) => {
      if (!availableSemesters.has(item.semesterKey)) {
        availableSemesters.set(item.semesterKey, item.semesterLabel);
      }
    });

    semSelect.replaceChildren();
    const allOpt = document.createElement('option');
    allOpt.value = 'all';
    allOpt.textContent = 'Tất cả học kỳ';
    semSelect.appendChild(allOpt);

    availableSemesters.forEach((label, key) => {
      const opt = document.createElement('option');
      opt.value = key;
      opt.textContent = label;
      semSelect.appendChild(opt);
    });

    semSelect.value = availableSemesters.has(prevValue) ? prevValue : 'all';
  };

  const syncSelectionFooter = () => {
    const count = selectedKeys.size;
    const countEl = document.getElementById('cd-lb-selected-count');
    const startBtn = document.getElementById('cd-lb-start-btn');
    if (countEl) countEl.textContent = `Đã chọn: ${count} môn`;
    if (startBtn) {
      startBtn.disabled = count === 0;
      startBtn.textContent = `Bắt đầu mở hộp (${count})`;
    }
  };

  const renderSubjectChecklist = () => {
    const listEl = document.getElementById('cd-lb-subject-list');
    const semSelect = document.getElementById('cd-lb-semester-select');
    const typeSelect = document.getElementById('cd-lb-grade-type-select');
    if (!listEl) return;

    const semFilter = semSelect?.value || 'all';
    const typeFilter = typeSelect?.value || 'all';

    filteredItems = allRollableItems.filter((item) => {
      if (semFilter !== 'all' && item.semesterKey !== semFilter) return false;
      if (typeFilter !== 'all' && item.gradeType !== typeFilter) return false;
      return true;
    });

    listEl.replaceChildren();

    if (filteredItems.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'cd-lb-empty';
      empty.textContent = 'Không tìm thấy môn học nào có điểm khả dụng theo bộ lọc hiện tại.';
      listEl.appendChild(empty);
      syncSelectionFooter();
      return;
    }

    filteredItems.forEach((item) => {
      const row = document.createElement('div');
      row.className = 'cd-lb-subject-row';
      if (selectedKeys.has(item.key)) row.classList.add('is-selected');

      const left = document.createElement('div');
      left.className = 'cd-lb-subject-left';

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'cd-lb-checkbox';
      cb.checked = selectedKeys.has(item.key);
      cb.tabIndex = -1;

      const codePill = document.createElement('span');
      codePill.className = 'cd-lb-code-pill';
      codePill.textContent = item.subjectCode;

      const info = document.createElement('div');
      info.className = 'cd-lb-subject-info';

      const nameEl = document.createElement('div');
      nameEl.className = 'cd-lb-subject-name';
      nameEl.textContent = item.subjectName;

      const metaEl = document.createElement('div');
      metaEl.className = 'cd-lb-subject-meta';
      metaEl.textContent = item.credits
        ? `${item.semesterLabel} - ${item.credits} tín chỉ`
        : item.semesterLabel;

      info.appendChild(nameEl);
      info.appendChild(metaEl);
      left.appendChild(cb);
      left.appendChild(codePill);
      left.appendChild(info);

      const right = document.createElement('div');
      right.className = 'cd-lb-subject-right';

      const typeBadge = document.createElement('span');
      typeBadge.className = 'cd-lb-badge cd-lb-badge-accent';
      typeBadge.textContent = item.gradeTypeLabel;
      right.appendChild(typeBadge);

      if (unseenNewKeys.has(item.key)) {
        const notifBadge = document.createElement('span');
        notifBadge.className = 'cd-lb-notif-badge';
        notifBadge.textContent = '!';
        right.appendChild(notifBadge);
      }

      row.appendChild(left);
      row.appendChild(right);

      row.addEventListener('click', () => {
        if (selectedKeys.has(item.key)) {
          selectedKeys.delete(item.key);
          row.classList.remove('is-selected');
          cb.checked = false;
        } else {
          selectedKeys.add(item.key);
          row.classList.add('is-selected');
          cb.checked = true;
        }
        syncSelectionFooter();
      });

      listEl.appendChild(row);
    });

    syncSelectionFooter();
  };

  const showView = (viewName) => {
    const overlay = document.getElementById('cd-lootbox-modal-overlay');
    if (overlay) overlay.dataset.view = viewName;

    const selectView = document.getElementById('cd-lb-select-view');
    const stageView = document.getElementById('cd-lb-stage-view');
    const summaryView = document.getElementById('cd-lb-summary-view');
    if (selectView) selectView.hidden = viewName !== 'select';
    if (stageView) stageView.hidden = viewName !== 'stage';
    if (summaryView) summaryView.hidden = viewName !== 'summary';

    if (viewName === 'select') {
      renderSubjectChecklist();
    }
  };

  const formatScore = (val) => (Number.isInteger(val) ? String(val) : val.toFixed(1));

  const generateGoldScore = () => formatScore(9.0 + Math.floor(Math.random() * 3) * 0.5);

  const generateDecoyScore = () => {
    const roll = Math.random();
    let val;
    if (roll < 0.08) {
      val = 9.0 + Math.floor(Math.random() * 3) * 0.5;
    } else if (roll < 0.22) {
      val = 8.0 + Math.floor(Math.random() * 2) * 0.5;
    } else if (roll < 0.50) {
      val = 6.5 + Math.floor(Math.random() * 3) * 0.5;
    } else if (roll < 0.82) {
      val = 5.0 + Math.floor(Math.random() * 3) * 0.5;
    } else {
      val = 2.0 + Math.floor(Math.random() * 6) * 0.5;
    }
    return formatScore(val);
  };

  const createMysteryStarSvg = () => {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', '34');
    svg.setAttribute('height', '34');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('aria-hidden', 'true');

    const path = document.createElementNS(ns, 'path');
    path.setAttribute(
      'd',
      'M12 2l2.92 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.08-1.01L12 2z'
    );
    svg.appendChild(path);
    return svg;
  };

  const buildReelTile = (scoreText, isWinnerTile) => {
    const rarity = getRarityInfo(scoreText);
    const tile = document.createElement('div');
    tile.className = `cd-lb-tile ${rarity.rarityClass}`;
    if (isWinnerTile) tile.dataset.winnerTile = '1';

    const scoreEl = document.createElement('div');
    scoreEl.className = 'cd-lb-tile-score';
    scoreEl.textContent = scoreText;

    if (rarity.isGold) {
      tile.classList.add('is-mystery');
      scoreEl.hidden = true;

      const emblem = document.createElement('div');
      emblem.className = 'cd-lb-mystery-emblem';
      emblem.appendChild(createMysteryStarSvg());

      const label = document.createElement('span');
      label.className = 'cd-lb-mystery-label';
      label.textContent = 'Rare Item';
      emblem.appendChild(label);

      tile.appendChild(emblem);
    }

    tile.appendChild(scoreEl);
    return tile;
  };

  const scheduleStageTimer = (fn, delayMs) => {
    const id = window.setTimeout(fn, delayMs);
    stageTimers.push(id);
    return id;
  };

  const destroyActiveLens = () => {
    if (activeLensController) {
      activeLensController.destroy(activeReelTiles);
      activeLensController = null;
    }
    activeReelTiles = [];
  };

  const ensureReelStageElements = (viewport, track) => {
    let stage = document.getElementById('cd-lb-reel-stage');
    if (!stage) {
      stage = document.createElement('div');
      stage.id = 'cd-lb-reel-stage';
      stage.className = 'cd-lb-reel-stage';
      viewport.insertBefore(stage, track);
      stage.appendChild(track);
    }

    let glass = document.getElementById('cd-lb-lens-glass');
    if (!glass) {
      glass = document.createElement('div');
      glass.id = 'cd-lb-lens-glass';
      glass.className = 'cd-lb-lens-glass';
      glass.setAttribute('aria-hidden', 'true');
      viewport.appendChild(glass);
    }

    return { stage, glass };
  };

  const stopActiveAnimation = () => {
    if (spinRafId !== null) {
      cancelAnimationFrame(spinRafId);
      spinRafId = null;
    }
    if (centerLerpRafId !== null) {
      cancelAnimationFrame(centerLerpRafId);
      centerLerpRafId = null;
    }
    stageTimers.forEach((id) => clearTimeout(id));
    stageTimers = [];
    isSpinning = false;
    skipActiveSpinFn = null;
    document.getElementById('cd-lb-reel-track')?.classList.remove('is-spinning');
    document.getElementById('cd-lb-reel-needle')?.classList.remove('is-snapping');
    const unlockBanner = document.getElementById('cd-lb-unlock-banner');
    if (unlockBanner) unlockBanner.hidden = true;
  };

  const startCenterLerp = (track, fromX, toX, viewportWidth) => {
    if (!track || Math.abs(toX - fromX) < 0.25) {
      if (track) {
        track.style.transform = `translate3d(${toX}px, 0, 0)`;
      }
      activeLensController?.update(activeReelTiles, toX, viewportWidth, TILE_STEP, TILE_WIDTH);
      return;
    }

    const startTime = performance.now();
    const step = (now) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / CENTER_LERP_DURATION_MS);
      const eased = 1 - Math.pow(1 - t, 3);
      const currentX = fromX + (toX - fromX) * eased;

      track.style.transform = `translate3d(${currentX.toFixed(2)}px, 0, 0)`;
      activeLensController?.update(activeReelTiles, currentX, viewportWidth, TILE_STEP, TILE_WIDTH);

      if (t < 1) {
        centerLerpRafId = requestAnimationFrame(step);
      } else {
        centerLerpRafId = null;
        track.style.transform = `translate3d(${toX}px, 0, 0)`;
        activeLensController?.update(activeReelTiles, toX, viewportWidth, TILE_STEP, TILE_WIDTH);
      }
    };

    centerLerpRafId = requestAnimationFrame(step);
  };

  const populateInspectCard = (item) => {
    const rarity = getRarityInfo(item.score);
    const wear = getWearCondition(item.score);
    const num = parseNumericScore(item.score);

    const card = document.getElementById('cd-lb-inspect-card');
    if (card) {
      card.className = `cd-lb-inspect-card ${rarity.rarityClass}`;
    }

    const tierEl = document.getElementById('cd-lb-inspect-tier');
    const wearEl = document.getElementById('cd-lb-inspect-wear');
    const scoreEl = document.getElementById('cd-lb-inspect-score');
    const subjectEl = document.getElementById('cd-lb-inspect-subject');
    const metaEl = document.getElementById('cd-lb-inspect-meta');
    const readoutEl = document.getElementById('cd-lb-float-readout');
    const markerEl = document.getElementById('cd-lb-float-marker');

    if (tierEl) tierEl.textContent = rarity.tierLabel;
    if (wearEl) wearEl.textContent = wear;
    if (scoreEl) scoreEl.textContent = item.score;
    if (subjectEl) subjectEl.textContent = `${item.subjectCode} - ${item.subjectName}`;

    if (metaEl) {
      const parts = [item.gradeTypeLabel, item.semesterLabel];
      if (item.credits) parts.push(`${item.credits} tín chỉ`);
      metaEl.textContent = parts.join(' - ');
    }

    const pct = num === null ? 50 : Math.max(0, Math.min(100, (num / 10) * 100));
    if (readoutEl) {
      readoutEl.textContent = num === null ? item.score : `${num.toFixed(2)} / 10.00`;
    }
    if (markerEl) {
      markerEl.style.left = `${pct}%`;
    }
  };

  const revealInspectShowcase = (item) => {
    destroyActiveLens();

    const viewport = document.getElementById('cd-lb-reel-viewport');
    const inspectCard = document.getElementById('cd-lb-inspect-card');
    if (viewport) viewport.hidden = true;
    populateInspectCard(item);
    if (inspectCard) inspectCard.hidden = false;

    if (unseenNewKeys.delete(item.key)) {
      saveUnseenKeysToStorage();
      syncTriggerButtonBadge();
    }

    if (!rollResults.some((r) => r.key === item.key)) {
      rollResults.push(item);
    }

    const skipBtn = document.getElementById('cd-lb-skip-btn');
    const backBtn = document.getElementById('cd-lb-back-to-list-btn');
    const nextBtn = document.getElementById('cd-lb-next-btn');
    if (skipBtn) skipBtn.hidden = true;
    if (backBtn) backBtn.hidden = false;
    if (nextBtn) {
      nextBtn.hidden = false;
      const isLast = currentRollIdx >= rollQueue.length - 1;
      if (isLast) {
        nextBtn.textContent = rollQueue.length > 1 ? 'Xem tổng kết' : 'Mở lại';
      } else {
        nextBtn.textContent = 'Mở tiếp';
      }
    }
  };

  const finishCurrentSpin = (item, targetX, viewportWidth, immediateSkip = false) => {
    stopActiveAnimation();

    const rarity = getRarityInfo(item.score);
    const track = document.getElementById('cd-lb-reel-track');
    const needle = document.getElementById('cd-lb-reel-needle');
    const winnerTile = track?.querySelector('[data-winner-tile="1"]') || null;
    const winCenter = WIN_INDEX * TILE_STEP + TILE_WIDTH / 2;
    const centeredX = Math.round(viewportWidth / 2 - winCenter);

    if (needle) {
      needle.classList.add('is-snapping');
    }
    if (winnerTile) {
      winnerTile.classList.add('is-winner');
    }

    if (immediateSkip) {
      if (track) {
        track.style.transform = `translate3d(${centeredX}px, 0, 0)`;
      }
      activeLensController?.update(activeReelTiles, centeredX, viewportWidth, TILE_STEP, TILE_WIDTH);
      playRevealSound(item.score);
      revealInspectShowcase(item);
      return;
    }

    if (track) {
      track.style.transform = `translate3d(${targetX}px, 0, 0)`;
    }
    activeLensController?.update(activeReelTiles, targetX, viewportWidth, TILE_STEP, TILE_WIDTH);
    startCenterLerp(track, targetX, centeredX, viewportWidth);

    if (rarity.isGold && winnerTile) {
      scheduleStageTimer(() => {
        winnerTile.classList.remove('is-mystery');
        winnerTile.classList.add('is-gold-pop');
        const emblem = winnerTile.querySelector('.cd-lb-mystery-emblem');
        const scoreEl = winnerTile.querySelector('.cd-lb-tile-score');
        if (emblem) emblem.hidden = true;
        if (scoreEl) scoreEl.hidden = false;

        playRevealSound(item.score);

        scheduleStageTimer(() => {
          revealInspectShowcase(item);
        }, INSPECT_TRANSITION_DELAY_MS + 180);
      }, GOLD_FLIP_DELAY_MS);
      return;
    }

    playRevealSound(item.score);
    scheduleStageTimer(() => {
      revealInspectShowcase(item);
    }, INSPECT_TRANSITION_DELAY_MS);
  };

  const startSpinForIndex = (idx) => {
    stopActiveAnimation();
    destroyActiveLens();
    currentRollIdx = idx;
    const item = rollQueue[idx];
    if (!item) return;

    showView('stage');

    const unlockBanner = document.getElementById('cd-lb-unlock-banner');
    const inspectCard = document.getElementById('cd-lb-inspect-card');
    const skipBtn = document.getElementById('cd-lb-skip-btn');
    const backBtn = document.getElementById('cd-lb-back-to-list-btn');
    const nextBtn = document.getElementById('cd-lb-next-btn');
    const viewport = document.getElementById('cd-lb-reel-viewport');
    const track = document.getElementById('cd-lb-reel-track');

    if (inspectCard) inspectCard.hidden = true;
    if (viewport) viewport.hidden = false;
    if (unlockBanner) unlockBanner.hidden = false;
    if (skipBtn) skipBtn.hidden = false;
    if (backBtn) backBtn.hidden = true;
    if (nextBtn) nextBtn.hidden = true;

    if (!viewport || !track) return;

    const { stage } = ensureReelStageElements(viewport, track);
    const lensMode = getLensMode();
    viewport.dataset.lensMode = lensMode;

    const winnerRarity = getRarityInfo(item.score);
    const nearMissOffset =
      !winnerRarity.isGold && Math.random() < 0.45 ? (Math.random() < 0.5 ? -1 : 1) : 0;

    const frag = document.createDocumentFragment();
    const tiles = [];
    for (let i = 0; i < TOTAL_TILES; i += 1) {
      const isWinner = i === WIN_INDEX;
      let scoreText;
      if (isWinner) {
        scoreText = item.score;
      } else if (nearMissOffset !== 0 && i === WIN_INDEX + nearMissOffset) {
        scoreText = generateGoldScore();
      } else {
        scoreText = generateDecoyScore();
      }
      const tile = buildReelTile(scoreText, isWinner);
      tiles.push(tile);
      frag.appendChild(tile);
    }
    track.replaceChildren(frag);
    activeReelTiles = tiles;

    if (lensMode === 'css' && window.UITLootboxLensCSS) {
      activeLensController = window.UITLootboxLensCSS.mount(viewport);
    } else if (window.UITLootboxLensShader) {
      activeLensController = window.UITLootboxLensShader.mount(viewport, stage);
    }

    const viewportWidth = viewport.clientWidth || 860;
    const jitter = (Math.random() - 0.5) * (TILE_WIDTH * 0.56);
    const winCenter = WIN_INDEX * TILE_STEP + TILE_WIDTH / 2;
    const targetX = Math.round(viewportWidth / 2 - (winCenter + jitter));
    const startX = Math.round(viewportWidth / 2 - TILE_WIDTH / 2);

    track.style.transform = `translate3d(${startX}px, 0, 0)`;
    activeLensController?.update(activeReelTiles, startX, viewportWidth, TILE_STEP, TILE_WIDTH);

    isSpinning = true;
    skipActiveSpinFn = () => finishCurrentSpin(item, targetX, viewportWidth, true);
    if (skipBtn) skipBtn.onclick = skipActiveSpinFn;

    playUnlockSound(0);
    scheduleStageTimer(() => {
      if (isSpinning) playUnlockSound(1);
    }, Math.round(UNLOCK_DURATION_MS * 0.48));

    scheduleStageTimer(() => {
      if (!isSpinning) return;
      if (unlockBanner) unlockBanner.hidden = true;
      track.classList.add('is-spinning');

      const startTime = performance.now();
      let lastTickBucket = -1;
      let lastRenderedX = startX;

      const step = (now) => {
        if (!isSpinning) return;
        const elapsed = now - startTime;
        const t = Math.min(1, elapsed / SPIN_DURATION_MS);
        const eased = 1 - Math.pow(1 - t, 4.5);
        const currentX = startX + (targetX - startX) * eased;
        const snappedX = Math.round(currentX * 2) / 2;

        if (snappedX !== lastRenderedX) {
          lastRenderedX = snappedX;
          track.style.transform = `translate3d(${snappedX}px, 0, 0)`;
          activeLensController?.update(activeReelTiles, snappedX, viewportWidth, TILE_STEP, TILE_WIDTH);
        }

        const centerOffset = viewportWidth / 2 - currentX;
        const bucket = Math.floor(centerOffset / TILE_STEP);
        if (bucket !== lastTickBucket) {
          lastTickBucket = bucket;
          playTickSound(t);
        }

        if (t < 1) {
          spinRafId = requestAnimationFrame(step);
        } else {
          finishCurrentSpin(item, targetX, viewportWidth, false);
        }
      };

      spinRafId = requestAnimationFrame(step);
    }, UNLOCK_DURATION_MS);
  };

  const renderSummaryView = () => {
    showView('summary');
    const gridEl = document.getElementById('cd-lb-summary-grid');
    if (!gridEl) return;

    gridEl.replaceChildren();
    rollResults.forEach((item) => {
      const rarity = getRarityInfo(item.score);
      const wear = getWearCondition(item.score);
      const row = document.createElement('div');
      row.className = `cd-lb-summary-item ${rarity.rarityClass}`;

      const info = document.createElement('div');
      info.className = 'cd-lb-summary-item-info';

      const title = document.createElement('div');
      title.className = 'cd-lb-summary-item-title';
      title.textContent = `${item.subjectCode} - ${item.subjectName} (${item.gradeTypeLabel})`;

      const sub = document.createElement('div');
      sub.className = 'cd-lb-summary-item-sub';
      sub.textContent = `${rarity.tierLabel} - ${wear}`;

      info.appendChild(title);
      info.appendChild(sub);

      const score = document.createElement('div');
      score.className = 'cd-lb-summary-item-score';
      score.textContent = item.score;

      row.appendChild(info);
      row.appendChild(score);
      gridEl.appendChild(row);
    });
  };

  const loadAndRenderSubjects = async (forceRefresh = false) => {
    const listEl = document.getElementById('cd-lb-subject-list');

    if (cachedApiData && allRollableItems.length > 0) {
      populateSemesterSelect();
      renderSubjectChecklist();
    } else if (listEl) {
      listEl.replaceChildren();
      const loading = document.createElement('div');
      loading.className = 'cd-lb-empty';
      loading.textContent = 'Đang tải dữ liệu bảng điểm...';
      listEl.appendChild(loading);
    }

    try {
      await syncAndCheckNewGrades(forceRefresh);
      populateSemesterSelect();
      renderSubjectChecklist();
    } catch {
      if (!cachedApiData && listEl) {
        listEl.replaceChildren();
        const errEl = document.createElement('div');
        errEl.className = 'cd-lb-empty';
        errEl.textContent = 'Không thể tải dữ liệu bảng điểm. Vui lòng thử làm mới lại.';
        listEl.appendChild(errEl);
      }
    }
  };

  const ensureLootboxModalMounted = () => {
    let overlay = document.getElementById('cd-lootbox-modal-overlay');
    if (!overlay && window.__UIT_GRADE_LOOTBOX_HTML__ && document.documentElement) {
      document.documentElement.insertAdjacentHTML('beforeend', window.__UIT_GRADE_LOOTBOX_HTML__);
      overlay = document.getElementById('cd-lootbox-modal-overlay');
    }
    if (!overlay || overlay.dataset.bound === '1') return overlay;
    overlay.dataset.bound = '1';

    document.getElementById('cd-lb-close-btn')?.addEventListener('click', closeLootboxModal);

    overlay.addEventListener('mousedown', (e) => {
      const currentView = overlay.dataset.view || 'select';
      if (currentView === 'select') {
        if (e.target === overlay) closeLootboxModal();
        return;
      }
      if (currentView === 'stage' && isSpinning && skipActiveSpinFn) {
        if (!(e.target instanceof Element && e.target.closest('button'))) {
          skipActiveSpinFn();
        }
      }
    });

    document.getElementById('cd-lb-sound-btn')?.addEventListener('click', () => {
      const next = !isSoundEnabled();
      localStorage.setItem(STORAGE_KEY_SOUND, next ? '1' : '0');
      syncSoundButtonUI();
    });

    document.getElementById('cd-lb-semester-select')?.addEventListener('change', renderSubjectChecklist);
    document.getElementById('cd-lb-grade-type-select')?.addEventListener('change', renderSubjectChecklist);

    document.getElementById('cd-lb-refresh-api-btn')?.addEventListener('click', () => {
      loadAndRenderSubjects(true);
    });

    document.getElementById('cd-lb-select-all-btn')?.addEventListener('click', () => {
      filteredItems.forEach((item) => selectedKeys.add(item.key));
      renderSubjectChecklist();
    });

    document.getElementById('cd-lb-clear-select-btn')?.addEventListener('click', () => {
      selectedKeys.clear();
      renderSubjectChecklist();
    });

    document.getElementById('cd-lb-start-btn')?.addEventListener('click', () => {
      rollQueue = allRollableItems.filter((item) => selectedKeys.has(item.key));
      if (rollQueue.length === 0) return;
      rollResults = [];
      startSpinForIndex(0);
    });

    document.getElementById('cd-lb-back-to-list-btn')?.addEventListener('click', () => {
      stopActiveAnimation();
      destroyActiveLens();
      showView('select');
    });

    document.getElementById('cd-lb-next-btn')?.addEventListener('click', () => {
      if (currentRollIdx < rollQueue.length - 1) {
        startSpinForIndex(currentRollIdx + 1);
      } else if (rollQueue.length > 1) {
        renderSummaryView();
      } else {
        rollResults = [];
        startSpinForIndex(0);
      }
    });

    document.getElementById('cd-lb-summary-back-btn')?.addEventListener('click', () => {
      showView('select');
    });

    document.getElementById('cd-lb-reroll-btn')?.addEventListener('click', () => {
      rollResults = [];
      startSpinForIndex(0);
    });

    window.addEventListener('resize', () => {
      if (!overlay.hidden) {
        activeLensController?.resize();
      }
    });

    return overlay;
  };

  const openLootboxModal = async () => {
    const overlay = ensureLootboxModalMounted();
    if (!overlay) return;
    stopActiveAnimation();
    destroyActiveLens();
    syncSoundButtonUI();
    showView('select');
    overlay.hidden = false;
    await loadAndRenderSubjects(false);
  };

  const closeLootboxModal = () => {
    stopActiveAnimation();
    destroyActiveLens();
    const overlay = document.getElementById('cd-lootbox-modal-overlay');
    if (overlay) overlay.hidden = true;
  };

  document.addEventListener('keydown', (e) => {
    const overlay = document.getElementById('cd-lootbox-modal-overlay');
    if (!overlay || overlay.hidden) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeLootboxModal();
    }
  }, true);

  const watchTriggerMount = () => {
    const root = document.documentElement;
    if (!root) return;
    const observer = new MutationObserver(() => {
      const btn = document.getElementById('cd-grade-lootbox-trigger-btn');
      const badge = document.getElementById('cd-grade-lootbox-badge');
      if (!btn) return;
      const expectedHidden = unseenNewKeys.size === 0;
      if (btn.dataset.lbBound !== '1' || (badge && badge.hidden !== expectedHidden)) {
        syncTriggerButtonVisibility();
      }
    });
    observer.observe(root, { childList: true, subtree: true });
  };

  hydrateFromLocalSnapshot();
  syncTriggerButtonVisibility();
  watchTriggerMount();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', syncTriggerButtonVisibility, { once: true });
  }
})();