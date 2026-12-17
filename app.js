/**
 * Focus Soundscape — Console UI, Presets, URL Hash Sharing, Visualizer & Focus Timer
 */

(function () {
  'use strict';

  const STORAGE_KEYS = {
    CUSTOM_PRESETS: 'focus_soundscape_custom_presets_v1',
    THEME: 'focus_soundscape_theme_v1',
  };

  const BUILTIN_PRESETS = [
    {
      id: 'deep-code',
      name: 'Deep Code',
      binauralHz: 40,
      levels: { brown: 0.58, pink: 0, rain: 0.32, ocean: 0, fire: 0, wind: 0.14, drone: 0, binaural: 0.18 },
    },
    {
      id: 'rainy-library',
      name: 'Rainy Library',
      binauralHz: 10,
      levels: { brown: 0.24, pink: 0.12, rain: 0.68, ocean: 0, fire: 0.36, wind: 0, drone: 0, binaural: 0 },
    },
    {
      id: 'cabin-hearth',
      name: 'Cabin Hearth',
      binauralHz: 10,
      levels: { brown: 0.18, pink: 0, rain: 0.22, ocean: 0, fire: 0.74, wind: 0.44, drone: 0, binaural: 0 },
    },
    {
      id: 'laser-focus',
      name: '40Hz Laser Focus',
      binauralHz: 40,
      levels: { brown: 0.46, pink: 0.28, rain: 0, ocean: 0, fire: 0, wind: 0, drone: 0.16, binaural: 0.48 },
    },
    {
      id: 'coastal-drift',
      name: 'Coastal Drift',
      binauralHz: 10,
      levels: { brown: 0, pink: 0.18, rain: 0, ocean: 0.78, fire: 0, wind: 0.28, drone: 0, binaural: 0.2 },
    },
    {
      id: 'midnight-spaceship',
      name: 'Midnight Spaceship',
      binauralHz: 10,
      levels: { brown: 0.48, pink: 0.14, rain: 0, ocean: 0, fire: 0, wind: 0, drone: 0.68, binaural: 0.24 },
    },
  ];

  // Compact single-letter channel keys for shareable URL hash
  const HASH_KEY_MAP = [
    ['brown', 'b'],
    ['pink', 'p'],
    ['rain', 'r'],
    ['ocean', 'o'],
    ['fire', 'f'],
    ['wind', 'w'],
    ['drone', 'd'],
    ['binaural', 'n'],
  ];

  const engine = new window.SoundscapeEngine();
  const CHANNELS = window.SoundscapeEngine.CHANNELS;

  // State
  let activePresetId = 'deep-code';
  let customPresets = loadCustomPresets();
  let lastNonZeroLevels = {};
  let vizMode = 'wave'; // 'wave' | 'bars'

  // Sleep Fade Timer State
  let sleepTotalSeconds = 0;
  let sleepRemainingSeconds = 0;
  let sleepInterval = null;

  // Pomodoro Timer State
  const RING_CIRCUMFERENCE = 2 * Math.PI * 94;
  let timerTotalSeconds = 25 * 60;
  let timerRemainingSeconds = 25 * 60;
  let timerRunning = false;
  let timerInterval = null;
  let timerPhase = 'FOCUS';
  let completedSessions = 1;

  // DOM References
  const dom = {
    powerLed: document.getElementById('powerLed'),
    playToggleBtn: document.getElementById('playToggleBtn'),
    playBtnText: document.getElementById('playBtnText'),
    muteToggleBtn: document.getElementById('muteToggleBtn'),
    masterVolume: document.getElementById('masterVolume'),
    masterVolumeVal: document.getElementById('masterVolumeVal'),
    sleepCountdown: document.getElementById('sleepCountdown'),
    sleepBtns: document.querySelectorAll('[data-sleep]'),
    scopeStatus: document.getElementById('scopeStatus'),
    vizCanvas: document.getElementById('visualizerCanvas'),
    vizPills: document.querySelectorAll('[data-viz]'),
    builtinPresets: document.getElementById('builtinPresets'),
    customPresetsWrap: document.getElementById('customPresetsWrap'),
    customPresetsList: document.getElementById('customPresetsList'),
    channelsGrid: document.getElementById('channelsGrid'),
    shareMixBtn: document.getElementById('shareMixBtn'),
    themeToggleBtn: document.getElementById('themeToggleBtn'),
    themeLabel: document.getElementById('themeLabel'),
    savePresetBtn: document.getElementById('savePresetBtn'),
    zeroAllBtn: document.getElementById('zeroAllBtn'),
    hashNotice: document.getElementById('hashNotice'),
    hashNoticePlayBtn: document.getElementById('hashNoticePlayBtn'),

    // Timer
    sessionCounter: document.getElementById('sessionCounter'),
    modeBtns: document.querySelectorAll('.mode-btn'),
    customMinutesRow: document.getElementById('customMinutesRow'),
    customMinutesInput: document.getElementById('customMinutesInput'),
    applyCustomMinutesBtn: document.getElementById('applyCustomMinutesBtn'),
    timerRingProgress: document.getElementById('timerRingProgress'),
    timerPhaseLabel: document.getElementById('timerPhaseLabel'),
    timerDisplay: document.getElementById('timerDisplay'),
    timerStatusText: document.getElementById('timerStatusText'),
    timerStartBtn: document.getElementById('timerStartBtn'),
    timerResetBtn: document.getElementById('timerResetBtn'),
    chimeEnabledToggle: document.getElementById('chimeEnabledToggle'),
    syncAudioToggle: document.getElementById('syncAudioToggle'),
    testChimeBtn: document.getElementById('testChimeBtn'),

    // Modal & Toast
    saveModal: document.getElementById('saveModal'),
    savePresetForm: document.getElementById('savePresetForm'),
    presetNameInput: document.getElementById('presetNameInput'),
    cancelSaveModalBtn: document.getElementById('cancelSaveModalBtn'),
    toast: document.getElementById('toast'),
  };

  let toastTimer = null;
  function showToast(msg) {
    dom.toast.textContent = msg;
    dom.toast.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      dom.toast.classList.remove('visible');
    }, 2400);
  }

  // ---- Theme ----
  function applyTheme(theme) {
    const resolved = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', resolved);
    dom.themeLabel.textContent = resolved === 'light' ? 'Charcoal' : 'Light';
    try {
      localStorage.setItem(STORAGE_KEYS.THEME, resolved);
    } catch (_) {}
  }

  function initTheme() {
    let saved = 'dark';
    try {
      saved = localStorage.getItem(STORAGE_KEYS.THEME) || 'dark';
    } catch (_) {}
    applyTheme(saved);
  }

  // ---- Slider Visual Fill ----
  function paintSlider(inputEl) {
    const pct = ((Number(inputEl.value) - Number(inputEl.min)) / (Number(inputEl.max) - Number(inputEl.min))) * 100;
    inputEl.style.background = `linear-gradient(90deg, var(--accent) 0%, var(--accent) ${pct}%, var(--slider-track) ${pct}%, var(--slider-track) 100%)`;
  }

  // ---- Render 8 Channels ----
  function renderChannels() {
    dom.channelsGrid.innerHTML = '';
    CHANNELS.forEach((ch) => {
      const pct = Math.round((engine.levels[ch.id] || 0) * 100);
      lastNonZeroLevels[ch.id] = engine.levels[ch.id] > 0.05 ? engine.levels[ch.id] : 0.45;

      const card = document.createElement('article');
      card.className = 'channel-card' + (pct > 0 ? ' is-active' : '');
      card.dataset.channelId = ch.id;

      const binauralExtras =
        ch.id === 'binaural'
          ? `
        <div class="binaural-controls">
          <div class="seg-group" role="group" aria-label="Binaural frequency offset">
            <button type="button" class="seg-btn ${engine.binauralHz === 40 ? 'active' : ''}" data-bin-hz="40">40Hz γ</button>
            <button type="button" class="seg-btn ${engine.binauralHz === 10 ? 'active' : ''}" data-bin-hz="10">10Hz α</button>
          </div>
          <span class="hp-badge">HEADPHONES REC.</span>
        </div>`
          : '';

      card.innerHTML = `
        <div class="channel-top">
          <div class="channel-id-group">
            <button type="button" class="channel-led-btn" data-toggle-ch="${ch.id}" title="Toggle ${ch.name}" aria-label="Toggle ${ch.name}">
              <span class="channel-led"></span>
            </button>
            <div>
              <h2 class="channel-name">${ch.name}</h2>
              <span class="channel-tag">${ch.code} · ${ch.tag}</span>
            </div>
          </div>
          <span class="channel-level-readout" id="val-${ch.id}">${pct}%</span>
        </div>
        <input
          type="range"
          class="hw-slider channel-slider"
          id="slider-${ch.id}"
          data-ch="${ch.id}"
          min="0"
          max="100"
          value="${pct}"
          aria-label="${ch.name} volume"
        />
        <div class="fader-ruler" aria-hidden="true">${'<span></span>'.repeat(11)}</div>
        <div class="channel-footer">
          <span>${ch.desc}</span>
        </div>
        ${binauralExtras}
      `;

      dom.channelsGrid.appendChild(card);
      const slider = card.querySelector('.channel-slider');
      paintSlider(slider);
    });
  }

  function updateChannelUI(id) {
    const level = engine.levels[id] || 0;
    const pct = Math.round(level * 100);
    const slider = document.getElementById(`slider-${id}`);
    const readout = document.getElementById(`val-${id}`);
    const card = dom.channelsGrid.querySelector(`[data-channel-id="${id}"]`);

    if (slider) {
      slider.value = String(pct);
      paintSlider(slider);
    }
    if (readout) {
      readout.textContent = `${pct}%`;
    }
    if (card) {
      card.classList.toggle('is-active', pct > 0);
    }
    updateScopeStatus();
  }

  function updateBinauralButtons() {
    document.querySelectorAll('[data-bin-hz]').forEach((btn) => {
      const hz = Number(btn.dataset.binHz);
      btn.classList.toggle('active', hz === engine.binauralHz);
    });
  }

  // ---- Presets ----
  function renderBuiltinPresets() {
    dom.builtinPresets.innerHTML = '';
    BUILTIN_PRESETS.forEach((p, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'preset-chip' + (activePresetId === p.id ? ' active' : '');
      btn.dataset.presetId = p.id;
      btn.innerHTML = `<span>${p.name}</span><span class="key-hint">${idx + 1}</span>`;
      btn.addEventListener('click', () => applyMix(p, true));
      dom.builtinPresets.appendChild(btn);
    });
  }

  function loadCustomPresets() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.CUSTOM_PRESETS);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function persistCustomPresets() {
    try {
      localStorage.setItem(STORAGE_KEYS.CUSTOM_PRESETS, JSON.stringify(customPresets));
    } catch (_) {}
  }

  function renderCustomPresets() {
    if (!customPresets.length) {
      dom.customPresetsWrap.hidden = true;
      dom.customPresetsList.innerHTML = '';
      return;
    }
    dom.customPresetsWrap.hidden = false;
    dom.customPresetsList.innerHTML = '';

    customPresets.forEach((p) => {
      const chip = document.createElement('div');
      chip.className = 'custom-chip';
      chip.innerHTML = `
        <button type="button" class="custom-chip-load">${escapeHtml(p.name)}</button>
        <button type="button" class="custom-chip-del" aria-label="Delete ${escapeHtml(p.name)}" title="Delete preset">&times;</button>
      `;
      chip.querySelector('.custom-chip-load').addEventListener('click', () => applyMix(p, true));
      chip.querySelector('.custom-chip-del').addEventListener('click', () => {
        customPresets = customPresets.filter((item) => item.id !== p.id);
        persistCustomPresets();
        renderCustomPresets();
        showToast(`Deleted "${p.name}"`);
      });
      dom.customPresetsList.appendChild(chip);
    });
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[ch]));
  }

  function applyMix(preset, notify) {
    activePresetId = preset.id || null;
    CHANNELS.forEach((ch) => {
      const lvl = preset.levels && typeof preset.levels[ch.id] === 'number' ? preset.levels[ch.id] : 0;
      engine.setChannelLevel(ch.id, lvl);
      if (lvl > 0.05) lastNonZeroLevels[ch.id] = lvl;
      updateChannelUI(ch.id);
    });
    if (preset.binauralHz) {
      engine.setBinauralMode(preset.binauralHz);
      updateBinauralButtons();
    }
    renderBuiltinPresets();
    if (notify) {
      showToast(`Loaded "${preset.name}"`);
    }
  }

  // ---- URL Hash Sharing ----
  function encodeMixToHash() {
    const parts = HASH_KEY_MAP.map(([id, key]) => `${key}${Math.round((engine.levels[id] || 0) * 100)}`);
    parts.push(`m${engine.binauralHz}`);
    parts.push(`v${Math.round(engine.masterVolume * 100)}`);
    return `#mix=${parts.join('.')}`;
  }

  function tryRestoreMixFromHash() {
    const hash = window.location.hash || '';
    if (!hash.startsWith('#mix=')) return false;
    const body = hash.slice(5);
    const tokens = body.split('.');
    const parsedLevels = {};
    let parsedBin = 40;
    let parsedVol = null;

    const reverseMap = {};
    HASH_KEY_MAP.forEach(([id, key]) => {
      reverseMap[key] = id;
    });

    let foundAny = false;
    tokens.forEach((tok) => {
      const key = tok.slice(0, 1);
      const num = parseInt(tok.slice(1), 10);
      if (Number.isNaN(num)) return;
      if (reverseMap[key]) {
        parsedLevels[reverseMap[key]] = Math.max(0, Math.min(100, num)) / 100;
        foundAny = true;
      } else if (key === 'm') {
        parsedBin = num === 10 ? 10 : 40;
      } else if (key === 'v') {
        parsedVol = Math.max(0, Math.min(100, num)) / 100;
      }
    });

    if (!foundAny) return false;

    activePresetId = null;
    CHANNELS.forEach((ch) => {
      const val = typeof parsedLevels[ch.id] === 'number' ? parsedLevels[ch.id] : 0;
      engine.setChannelLevel(ch.id, val);
    });
    engine.setBinauralMode(parsedBin);
    if (parsedVol !== null) {
      engine.setMasterVolume(parsedVol);
      dom.masterVolume.value = String(Math.round(parsedVol * 100));
      dom.masterVolumeVal.textContent = `${Math.round(parsedVol * 100)}%`;
      paintSlider(dom.masterVolume);
    }

    dom.hashNotice.hidden = false;
    return true;
  }

  async function copyShareLink() {
    const hash = encodeMixToHash();
    const url = `${window.location.origin}${window.location.pathname}${hash}`;
    try {
      window.history.replaceState(null, '', hash);
    } catch (_) {}

    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
        showToast('Shareable mix URL copied to clipboard');
      } else {
        fallbackCopy(url);
        showToast('Shareable mix URL copied');
      }
    } catch (_) {
      fallbackCopy(url);
      showToast('Mix encoded in URL bar');
    }
  }

  function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
    } catch (_) {}
    document.body.removeChild(ta);
  }

  // ---- Master Audio Controls ----
  function syncTransportUI() {
    const playing = engine.isPlaying;
    dom.playToggleBtn.setAttribute('aria-pressed', String(playing));
    dom.playBtnText.textContent = playing ? 'ACTIVE' : 'PLAY';
    dom.powerLed.classList.toggle('active', playing && !engine.isMuted);
    dom.muteToggleBtn.setAttribute('aria-pressed', String(engine.isMuted));
    if (playing) {
      dom.hashNotice.hidden = true;
    }
    updateScopeStatus();
  }

  function updateScopeStatus() {
    const activeCount = engine.getActiveChannelCount();
    if (!engine.isPlaying) {
      dom.scopeStatus.textContent = `STANDBY · ${activeCount} ARMED CH`;
    } else if (engine.isMuted) {
      dom.scopeStatus.textContent = `MUTED · ${activeCount} ACTIVE CH`;
    } else {
      const sr = engine.ctx ? `${Math.round(engine.ctx.sampleRate / 1000)}kHz` : '48kHz';
      dom.scopeStatus.textContent = `SYNTH LIVE · ${sr} FLOAT32 · ${activeCount} CH`;
    }
  }

  async function handlePlayToggle() {
    if (!engine.isPlaying && engine.sleepFadeFactor < 0.05) {
      // Recover from completed sleep fade
      cancelSleepTimer(false);
    }
    await engine.togglePlay();
    syncTransportUI();
  }

  // ---- Sleep Fade-Out Timer ----
  function setSleepMinutes(minutes) {
    clearInterval(sleepInterval);
    sleepInterval = null;

    dom.sleepBtns.forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.sleep) === minutes);
    });

    if (minutes <= 0) {
      sleepTotalSeconds = 0;
      sleepRemainingSeconds = 0;
      engine.setSleepFadeFactor(1.0);
      dom.sleepCountdown.textContent = 'OFF';
      return;
    }

    sleepTotalSeconds = minutes * 60;
    sleepRemainingSeconds = sleepTotalSeconds;
    engine.setSleepFadeFactor(1.0);
    dom.sleepCountdown.textContent = formatMMSS(sleepRemainingSeconds);
    showToast(`Sleep fade-out armed for ${minutes} min`);

    sleepInterval = setInterval(() => {
      if (!engine.isPlaying) return;
      sleepRemainingSeconds -= 1;

      // Smooth cosine fade across the final 25% of the sleep window (or last 120s, whichever is longer)
      const fadeWindow = Math.min(sleepTotalSeconds, Math.max(120, sleepTotalSeconds * 0.25));
      if (sleepRemainingSeconds <= fadeWindow) {
        const progress = Math.max(0, sleepRemainingSeconds) / fadeWindow;
        // Equal-power smooth ease-out curve
        const factor = Math.sin(progress * Math.PI * 0.5);
        engine.setSleepFadeFactor(factor);
      }

      if (sleepRemainingSeconds <= 0) {
        engine.setSleepFadeFactor(0);
        engine.pause();
        syncTransportUI();
        cancelSleepTimer(false);
        showToast('Sleep fade complete — audio paused');
      } else {
        dom.sleepCountdown.textContent = formatMMSS(sleepRemainingSeconds);
      }
    }, 1000);
  }

  function cancelSleepTimer(notify) {
    clearInterval(sleepInterval);
    sleepInterval = null;
    sleepTotalSeconds = 0;
    sleepRemainingSeconds = 0;
    engine.setSleepFadeFactor(1.0);
    dom.sleepCountdown.textContent = 'OFF';
    dom.sleepBtns.forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.sleep) === 0);
    });
    if (notify) showToast('Sleep timer cancelled');
  }

  // ---- Pomodoro / Focus Chronometer ----
  function formatMMSS(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  function updateTimerUI() {
    dom.timerDisplay.textContent = formatMMSS(timerRemainingSeconds);
    dom.timerPhaseLabel.textContent = timerPhase;
    dom.sessionCounter.textContent = `SESSION ${String(completedSessions).padStart(2, '0')}`;

    const ratio = timerTotalSeconds > 0 ? timerRemainingSeconds / timerTotalSeconds : 0;
    const offset = RING_CIRCUMFERENCE * (1 - ratio);
    dom.timerRingProgress.style.strokeDasharray = String(RING_CIRCUMFERENCE.toFixed(2));
    dom.timerRingProgress.style.strokeDashoffset = String(offset.toFixed(2));

    dom.timerStartBtn.textContent = timerRunning ? 'Pause Timer' : 'Start Timer';
    dom.timerStatusText.textContent = timerRunning
      ? 'RUNNING'
      : timerRemainingSeconds === 0
      ? 'COMPLETE'
      : timerRemainingSeconds < timerTotalSeconds
      ? 'PAUSED'
      : 'READY';
  }

  function setTimerPreset(minutes, label) {
    stopTimerInterval();
    timerRunning = false;
    timerPhase = label;
    timerTotalSeconds = minutes * 60;
    timerRemainingSeconds = timerTotalSeconds;
    updateTimerUI();
  }

  function stopTimerInterval() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  async function toggleFocusTimer() {
    if (timerRunning) {
      timerRunning = false;
      stopTimerInterval();
      updateTimerUI();
      return;
    }

    if (timerRemainingSeconds <= 0) {
      timerRemainingSeconds = timerTotalSeconds;
    }

    if (dom.syncAudioToggle.checked && !engine.isPlaying) {
      await engine.play();
      syncTransportUI();
    }

    timerRunning = true;
    updateTimerUI();

    timerInterval = setInterval(() => {
      timerRemainingSeconds -= 1;
      if (timerRemainingSeconds <= 0) {
        timerRemainingSeconds = 0;
        timerRunning = false;
        stopTimerInterval();
        updateTimerUI();
        onTimerCompleted();
      } else {
        updateTimerUI();
      }
    }, 1000);
  }

  function onTimerCompleted() {
    if (timerPhase !== 'BREAK') {
      completedSessions += 1;
    }
    updateTimerUI();
    if (dom.chimeEnabledToggle.checked) {
      engine.playSingingBowl();
    }
    showToast(`${timerPhase} session complete!`);
  }

  // ---- Minimalist Live Oscilloscope / Spectrum Canvas ----
  function startVisualizer() {
    const canvas = dom.vizCanvas;
    const ctx2d = canvas.getContext('2d');
    const timeData = new Uint8Array(128);
    const freqData = new Uint8Array(128);
    let idlePhase = 0;

    function draw() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = canvas.clientWidth || 720;
      const cssH = canvas.clientHeight || 76;
      if (canvas.width !== Math.floor(cssW * dpr) || canvas.height !== Math.floor(cssH * dpr)) {
        canvas.width = Math.floor(cssW * dpr);
        canvas.height = Math.floor(cssH * dpr);
      }

      ctx2d.save();
      ctx2d.scale(dpr, dpr);
      ctx2d.clearRect(0, 0, cssW, cssH);

      // Subtle grid crosshair
      ctx2d.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx2d.lineWidth = 1;
      ctx2d.beginPath();
      ctx2d.moveTo(0, cssH / 2);
      ctx2d.lineTo(cssW, cssH / 2);
      ctx2d.stroke();

      for (let i = 1; i < 4; i++) {
        const x = (cssW / 4) * i;
        ctx2d.beginPath();
        ctx2d.moveTo(x, 6);
        ctx2d.lineTo(x, cssH - 6);
        ctx2d.stroke();
      }

      const active = engine.isPlaying && !engine.isMuted && engine.isInitialized;
      const accent = getComputedStyle(document.documentElement).getPropertyValue('--scope-wave').trim() || '#ff5e1a';

      if (vizMode === 'wave') {
        ctx2d.beginPath();
        ctx2d.lineWidth = 2;
        ctx2d.strokeStyle = active ? accent : 'rgba(255, 94, 26, 0.35)';

        if (active && engine.getTimeDomainData(timeData)) {
          const slice = cssW / (timeData.length - 1);
          for (let i = 0; i < timeData.length; i++) {
            const v = (timeData[i] - 128) / 128;
            const y = cssH / 2 + v * (cssH * 0.44);
            if (i === 0) ctx2d.moveTo(0, y);
            else ctx2d.lineTo(i * slice, y);
          }
        } else {
          // Gentle breathing standby trace
          idlePhase += 0.025;
          for (let x = 0; x <= cssW; x += 6) {
            const norm = x / cssW;
            const envelope = Math.sin(norm * Math.PI);
            const y = cssH / 2 + Math.sin(norm * 10 + idlePhase) * 3.5 * envelope;
            if (x === 0) ctx2d.moveTo(x, y);
            else ctx2d.lineTo(x, y);
          }
        }
        ctx2d.stroke();
      } else {
        // Minimalist hardware LED bar spectrum
        const bars = 36;
        const gap = 4;
        const barW = Math.max(3, (cssW - gap * (bars - 1)) / bars);
        const hasFreq = active && engine.getFrequencyData(freqData);

        for (let i = 0; i < bars; i++) {
          let mag = 0.06;
          if (hasFreq) {
            const bin = Math.min(freqData.length - 1, Math.floor((i / bars) * 64));
            mag = Math.max(0.05, freqData[bin] / 255);
          }
          const h = mag * (cssH - 12);
          const x = i * (barW + gap);
          const y = cssH - 4 - h;
          ctx2d.fillStyle = active ? accent : 'rgba(255, 94, 26, 0.25)';
          ctx2d.globalAlpha = 0.4 + mag * 0.6;
          ctx2d.fillRect(x, y, barW, h);
        }
        ctx2d.globalAlpha = 1;
      }

      ctx2d.restore();
      requestAnimationFrame(draw);
    }

    requestAnimationFrame(draw);
  }

  // ---- Wire Events ----
  function bindEvents() {
    dom.playToggleBtn.addEventListener('click', handlePlayToggle);
    dom.hashNoticePlayBtn.addEventListener('click', async () => {
      if (!engine.isPlaying) await handlePlayToggle();
    });

    dom.muteToggleBtn.addEventListener('click', () => {
      engine.toggleMute();
      syncTransportUI();
    });

    dom.masterVolume.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      engine.setMasterVolume(val / 100);
      dom.masterVolumeVal.textContent = `${val}%`;
      paintSlider(e.target);
    });

    dom.sleepBtns.forEach((btn) => {
      btn.addEventListener('click', () => setSleepMinutes(Number(btn.dataset.sleep)));
    });

    dom.vizPills.forEach((pill) => {
      pill.addEventListener('click', () => {
        vizMode = pill.dataset.viz;
        dom.vizPills.forEach((p) => p.classList.toggle('active', p === pill));
      });
    });

    dom.channelsGrid.addEventListener('input', (e) => {
      if (!e.target.classList.contains('channel-slider')) return;
      const id = e.target.dataset.ch;
      const level = Number(e.target.value) / 100;
      if (level > 0.05) lastNonZeroLevels[id] = level;
      engine.setChannelLevel(id, level);
      activePresetId = null;
      renderBuiltinPresets();
      updateChannelUI(id);
    });

    dom.channelsGrid.addEventListener('click', (e) => {
      const ledBtn = e.target.closest('[data-toggle-ch]');
      if (ledBtn) {
        const id = ledBtn.dataset.toggleCh;
        const curr = engine.levels[id] || 0;
        const next = curr > 0.01 ? 0 : (lastNonZeroLevels[id] || 0.45);
        engine.setChannelLevel(id, next);
        activePresetId = null;
        renderBuiltinPresets();
        updateChannelUI(id);
        return;
      }

      const binBtn = e.target.closest('[data-bin-hz]');
      if (binBtn) {
        const hz = Number(binBtn.dataset.binHz);
        engine.setBinauralMode(hz);
        updateBinauralButtons();
        showToast(hz === 40 ? 'Binaural: 40Hz Gamma Focus' : 'Binaural: 10Hz Alpha Flow');
      }
    });

    dom.zeroAllBtn.addEventListener('click', () => {
      activePresetId = null;
      CHANNELS.forEach((ch) => {
        engine.setChannelLevel(ch.id, 0);
        updateChannelUI(ch.id);
      });
      renderBuiltinPresets();
      showToast('All channels zeroed');
    });

    dom.shareMixBtn.addEventListener('click', copyShareLink);

    dom.themeToggleBtn.addEventListener('click', () => {
      const curr = document.documentElement.getAttribute('data-theme');
      applyTheme(curr === 'light' ? 'dark' : 'light');
    });

    // Save Preset Modal
    dom.savePresetBtn.addEventListener('click', () => {
      dom.presetNameInput.value = '';
      dom.saveModal.hidden = false;
      dom.presetNameInput.focus();
    });

    dom.cancelSaveModalBtn.addEventListener('click', () => {
      dom.saveModal.hidden = true;
    });

    dom.saveModal.addEventListener('click', (e) => {
      if (e.target === dom.saveModal) dom.saveModal.hidden = true;
    });

    dom.savePresetForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = dom.presetNameInput.value.trim();
      if (!name) return;
      const preset = {
        id: 'custom-' + Date.now(),
        name,
        binauralHz: engine.binauralHz,
        levels: { ...engine.levels },
      };
      customPresets.unshift(preset);
      if (customPresets.length > 12) customPresets.pop();
      persistCustomPresets();
      renderCustomPresets();
      dom.saveModal.hidden = true;
      showToast(`Saved "${name}"`);
    });

    // Timer Events
    dom.modeBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        dom.modeBtns.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const mins = btn.dataset.minutes;
        if (mins === 'custom') {
          dom.customMinutesRow.hidden = false;
          dom.customMinutesInput.focus();
        } else {
          dom.customMinutesRow.hidden = true;
          setTimerPreset(Number(mins), btn.dataset.label);
        }
      });
    });

    dom.applyCustomMinutesBtn.addEventListener('click', () => {
      const val = Math.max(1, Math.min(180, parseInt(dom.customMinutesInput.value, 10) || 25));
      dom.customMinutesInput.value = String(val);
      setTimerPreset(val, 'CUSTOM');
      showToast(`Custom timer set to ${val} min`);
    });

    dom.timerStartBtn.addEventListener('click', toggleFocusTimer);
    dom.timerResetBtn.addEventListener('click', () => {
      stopTimerInterval();
      timerRunning = false;
      timerRemainingSeconds = timerTotalSeconds;
      updateTimerUI();
    });

    dom.testChimeBtn.addEventListener('click', () => {
      engine.playSingingBowl();
      showToast('Tibetan singing bowl chimed');
    });

    // Global Keyboard Shortcuts
    document.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || e.metaKey || e.ctrlKey || e.altKey) {
        return;
      }
      if (!dom.saveModal.hidden) {
        if (e.key === 'Escape') dom.saveModal.hidden = true;
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        handlePlayToggle();
      } else if (e.key === 'm' || e.key === 'M') {
        engine.toggleMute();
        syncTransportUI();
      } else if (e.key === 't' || e.key === 'T') {
        toggleFocusTimer();
      } else if (e.key === 'r' || e.key === 'R') {
        dom.zeroAllBtn.click();
      } else if (e.key === 'd' || e.key === 'D') {
        dom.themeToggleBtn.click();
      } else if (e.key >= '1' && e.key <= '6') {
        const idx = Number(e.key) - 1;
        if (BUILTIN_PRESETS[idx]) applyMix(BUILTIN_PRESETS[idx], true);
      }
    });
  }

  // ---- Boot ----
  function init() {
    initTheme();
    paintSlider(dom.masterVolume);

    const restored = tryRestoreMixFromHash();
    if (!restored) {
      applyMix(BUILTIN_PRESETS[0], false);
    }

    renderChannels();
    renderBuiltinPresets();
    renderCustomPresets();
    syncTransportUI();
    updateTimerUI();
    bindEvents();
    startVisualizer();
  }

  init();
})();
