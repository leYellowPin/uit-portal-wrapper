(() => {
  if (window.__uitGradeLootboxInitialized) return;
  window.__uitGradeLootboxInitialized = true;

  const STORAGE_KEY_ENABLED = 'uit_cfg_fun_lootbox';
  const STORAGE_KEY_SOUND = 'uit_cfg_fun_lootbox_sound';
  const API_URL = 'https://portal.uit.edu.vn/api/sinh-vien/bang-diem';

  const TILE_WIDTH = 148;
  const TILE_GAP = 6;
  const TILE_STEP = TILE_WIDTH + TILE_GAP;
  const TOTAL_TILES = 42;
  const WIN_INDEX = 34;
  const SPIN_DURATION_MS = 4200;

  let cachedApiData = null;
  let allRollableItems = [];
  let filteredItems = [];
  const selectedKeys = new Set();

  let rollQueue = [];
  let rollResults = [];
  let currentRollIdx = 0;
  let isSpinning = false;
  let spinRafId = null;
  let skipActiveSpinFn = null;
  let audioCtx = null;

  const isFeatureEnabled = () => localStorage.getItem(STORAGE_KEY_ENABLED) === '1';
  const isSoundEnabled = () => localStorage.getItem(STORAGE_KEY_SOUND) !== '0';

  const hasNonEmptyValue = (val) =>
    val !== null && val !== undefined && String(val).trim() !== '';

  const getRarityClass = (rawScore) => {
    const num = Number.parseFloat(String(rawScore).replace(',', '.'));
    if (Number.isNaN(num)) return 'cd-lb-rarity-blue';
    if (num >= 9.0) return 'cd-lb-rarity-gold';
    if (num >= 8.0) return 'cd-lb-rarity-red';
    if (num >= 7.0) return 'cd-lb-rarity-pink';
    if (num >= 5.5) return 'cd-lb-rarity-purple';
    if (num >= 5.0) return 'cd-lb-rarity-blue';
    return 'cd-lb-rarity-gray';
  };

  const playTickSound = () => {
    if (!isSoundEnabled()) return;
    try {
      const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextCtor) return;
      if (!audioCtx) audioCtx = new AudioContextCtor();
      if (audioCtx.state === 'suspended') audioCtx.resume();

      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.exponentialRampToValueAtTime(420, now + 0.018);

      gain.gain.setValueAtTime(0.04, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.02);

      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.022);
    } catch {}
  };

  const playRevealSound = () => {
    if (!isSoundEnabled()) return;
    try {
      const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextCtor) return;
      if (!audioCtx) audioCtx = new AudioContextCtor();
      if (audioCtx.state === 'suspended') audioCtx.resume();

      const now = audioCtx.currentTime;
      [523.25, 783.99].forEach((freq, i) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + i * 0.09);
        gain.gain.setValueAtTime(0.06, now + i * 0.09);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.09 + 0.28);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now + i * 0.09);
        osc.stop(now + i * 0.09 + 0.3);
      });
    } catch {}
  };

  const syncSoundButtonUI = () => {
    const enabled = isSoundEnabled();
    const btn = document.getElementById('cd-lb-sound-btn');
    const onIcon = document.getElementById('cd-lb-sound-on-icon');
    const offIcon = document.getElementById('cd-lb-sound-off-icon');
    if (btn) btn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
    if (onIcon) onIcon.hidden = !enabled;
    if (offIcon) offIcon.hidden = enabled;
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
  };

  window.__syncGradeLootboxButton = syncTriggerButtonVisibility;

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
        const baseId = String(subj.id || `${code}-${gIdx}-${sIdx}`);

        if (hasMidterm) {
          items.push({
            key: `${semKey}::${baseId}::midterm`,
            semesterKey: semKey,
            semesterLabel: semLabel,
            subjectCode: code,
            subjectName: name,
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
            gradeType: 'final',
            gradeTypeLabel: 'Cuối kỳ',
            score: String(rawFinal).trim()
          });
        }
      });
    });

    return items;
  };

  const fetchGradesPayload = async (forceRefresh = false) => {
    if (!forceRefresh && cachedApiData) return cachedApiData;
    const res = await fetch(API_URL, {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'application/json' }
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    cachedApiData = data;
    return data;
  };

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
      metaEl.textContent = item.semesterLabel;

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
  };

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
    return Number.isInteger(val) ? String(val) : val.toFixed(1);
  };

  const buildReelTile = (scoreText, isWinnerTile) => {
    const rarityClass = getRarityClass(scoreText);
    const tile = document.createElement('div');
    tile.className = `cd-lb-tile ${rarityClass}`;
    if (isWinnerTile) tile.dataset.winnerTile = '1';

    const scoreEl = document.createElement('div');
    scoreEl.className = 'cd-lb-tile-score';
    scoreEl.textContent = scoreText;

    tile.appendChild(scoreEl);
    return tile;
  };

  const stopActiveAnimation = () => {
    if (spinRafId !== null) {
      cancelAnimationFrame(spinRafId);
      spinRafId = null;
    }
    isSpinning = false;
    skipActiveSpinFn = null;
    document.getElementById('cd-lb-reel-track')?.classList.remove('is-spinning');
  };

  const finishCurrentSpin = (item, targetX) => {
    stopActiveAnimation();
    const track = document.getElementById('cd-lb-reel-track');
    if (track) {
      track.style.transform = `translate3d(${targetX}px, 0, 0)`;
      const winnerTile = track.querySelector('[data-winner-tile="1"]');
      winnerTile?.classList.add('is-winner');
    }

    playRevealSound();

    const revealInfo = document.getElementById('cd-lb-reveal-info');
    const revealSubject = document.getElementById('cd-lb-reveal-subject');
    if (revealSubject) {
      revealSubject.textContent = `${item.subjectCode} - ${item.subjectName} (${item.gradeTypeLabel})`;
    }
    if (revealInfo) revealInfo.hidden = false;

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
        nextBtn.textContent = `Tiếp theo (${currentRollIdx + 2}/${rollQueue.length})`;
      }
    }
  };

  const startSpinForIndex = (idx) => {
    stopActiveAnimation();
    currentRollIdx = idx;
    const item = rollQueue[idx];
    if (!item) return;

    showView('stage');

    const revealInfo = document.getElementById('cd-lb-reveal-info');
    const skipBtn = document.getElementById('cd-lb-skip-btn');
    const backBtn = document.getElementById('cd-lb-back-to-list-btn');
    const nextBtn = document.getElementById('cd-lb-next-btn');
    const viewport = document.getElementById('cd-lb-reel-viewport');
    const track = document.getElementById('cd-lb-reel-track');

    if (revealInfo) revealInfo.hidden = true;
    if (skipBtn) skipBtn.hidden = false;
    if (backBtn) backBtn.hidden = true;
    if (nextBtn) nextBtn.hidden = true;

    if (!viewport || !track) return;

    const frag = document.createDocumentFragment();
    for (let i = 0; i < TOTAL_TILES; i += 1) {
      const isWinner = i === WIN_INDEX;
      const scoreText = isWinner ? item.score : generateDecoyScore();
      frag.appendChild(buildReelTile(scoreText, isWinner));
    }
    track.replaceChildren(frag);

    const viewportWidth = viewport.clientWidth || 860;
    const jitter = (Math.random() - 0.5) * (TILE_WIDTH * 0.56);
    const winCenter = WIN_INDEX * TILE_STEP + TILE_WIDTH / 2;
    const targetX = Math.round(viewportWidth / 2 - (winCenter + jitter));
    const startX = Math.round(viewportWidth / 2 - TILE_WIDTH / 2);

    track.classList.add('is-spinning');
    track.style.transform = `translate3d(${startX}px, 0, 0)`;

    isSpinning = true;
    skipActiveSpinFn = () => finishCurrentSpin(item, targetX);
    if (skipBtn) skipBtn.onclick = skipActiveSpinFn;

    const startTime = performance.now();
    let lastTickBucket = -1;
    let lastRenderedX = startX;

    const step = (now) => {
      if (!isSpinning) return;
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / SPIN_DURATION_MS);
      const eased = 1 - Math.pow(1 - t, 4.2);
      const currentX = startX + (targetX - startX) * eased;
      const snappedX = Math.round(currentX * 2) / 2;

      if (snappedX !== lastRenderedX) {
        lastRenderedX = snappedX;
        track.style.transform = `translate3d(${snappedX}px, 0, 0)`;
      }

      const centerOffset = viewportWidth / 2 - currentX;
      const bucket = Math.floor(centerOffset / TILE_STEP);
      if (bucket !== lastTickBucket) {
        lastTickBucket = bucket;
        playTickSound();
      }

      if (t < 1) {
        spinRafId = requestAnimationFrame(step);
      } else {
        finishCurrentSpin(item, targetX);
      }
    };

    spinRafId = requestAnimationFrame(step);
  };

  const renderSummaryView = () => {
    showView('summary');
    const gridEl = document.getElementById('cd-lb-summary-grid');
    if (!gridEl) return;

    gridEl.replaceChildren();
    rollResults.forEach((item) => {
      const rarityClass = getRarityClass(item.score);
      const row = document.createElement('div');
      row.className = `cd-lb-summary-item ${rarityClass}`;

      const title = document.createElement('div');
      title.className = 'cd-lb-summary-item-title';
      title.textContent = `${item.subjectCode} - ${item.subjectName} (${item.gradeTypeLabel})`;

      const score = document.createElement('div');
      score.className = 'cd-lb-summary-item-score';
      score.textContent = item.score;

      row.appendChild(title);
      row.appendChild(score);
      gridEl.appendChild(row);
    });
  };

  const loadAndRenderSubjects = async (forceRefresh = false) => {
    const listEl = document.getElementById('cd-lb-subject-list');
    if (listEl) {
      listEl.replaceChildren();
      const loading = document.createElement('div');
      loading.className = 'cd-lb-empty';
      loading.textContent = 'Đang tải dữ liệu bảng điểm...';
      listEl.appendChild(loading);
    }

    try {
      const payload = await fetchGradesPayload(forceRefresh);
      allRollableItems = parseEligibleItems(payload);
      const validKeys = new Set(allRollableItems.map((i) => i.key));
      Array.from(selectedKeys).forEach((k) => {
        if (!validKeys.has(k)) selectedKeys.delete(k);
      });
      populateSemesterSelect();
      renderSubjectChecklist();
    } catch {
      if (listEl) {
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

    return overlay;
  };

  const openLootboxModal = async () => {
    const overlay = ensureLootboxModalMounted();
    if (!overlay) return;
    stopActiveAnimation();
    syncSoundButtonUI();
    showView('select');
    overlay.hidden = false;
    await loadAndRenderSubjects(false);
  };

  const closeLootboxModal = () => {
    stopActiveAnimation();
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

  syncTriggerButtonVisibility();
})();