/* =========================================================
   籤呼萬喚｜純原生前端抽籤邏輯
   Fisher-Yates + Crypto Rejection Sampling · 嚴格防範 DOM XSS
   Web Audio API 即時音效合成 · Mobile-First · 零外部相依
   ========================================================= */
(function () {
  'use strict';

  /* ---------- 常數設定 ---------- */
  const STORAGE_KEY = 'qian_hu_wan_huan_state_v2';
  const MAX_AUTO_COUNT = 1000;
  const MAX_HISTORY = 100;
  const SHAKE_MS = 1550;
  const DROP_MS = 750;
  const ZOOM_MS = 1050;
  const DEFAULT_SAMPLES = ['彬哥', '君姊', '品涵', '品榆', '阿軒', '阿修'];
  const DEFAULT_PRIZE_NAME = '幸運中大獎';
  const SVG_NS = 'http://www.w3.org/2000/svg';

  /* ---------- 預設狀態 ---------- */
  function createDefaultState() {
    return {
      mode: 'custom', // 'custom' | 'auto'
      customText: DEFAULT_SAMPLES.join('\n'),
      autoStart: 1,
      autoEnd: 20,
      autoPrefix: '',
      autoSuffix: '',
      autoPadZero: true,
      drawCount: 1,
      prizeName: DEFAULT_PRIZE_NAME,
      noRepeat: false,
      revealMode: 'all', // 'all' | 'step'
      soundEnabled: true,
      excludedIndices: [],
      baseSignature: '',
      roundNumber: 0,
      history: []
    };
  }

  /* ---------- 安全 localStorage 存取 ---------- */
  function loadState() {
    const base = createDefaultState();
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return base;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return base;

      return {
        mode: parsed.mode === 'auto' ? 'auto' : 'custom',
        customText: typeof parsed.customText === 'string' ? parsed.customText : base.customText,
        autoStart: Number.isInteger(parsed.autoStart) ? parsed.autoStart : 1,
        autoEnd: Number.isInteger(parsed.autoEnd) ? parsed.autoEnd : 20,
        autoPrefix: typeof parsed.autoPrefix === 'string' ? parsed.autoPrefix.slice(0, 12) : '',
        autoSuffix: typeof parsed.autoSuffix === 'string' ? parsed.autoSuffix.slice(0, 12) : '',
        autoPadZero: typeof parsed.autoPadZero === 'boolean' ? parsed.autoPadZero : true,
        drawCount: Number.isInteger(parsed.drawCount) && parsed.drawCount >= 1
          ? Math.min(parsed.drawCount, MAX_AUTO_COUNT)
          : 1,
        prizeName: typeof parsed.prizeName === 'string' ? parsed.prizeName.slice(0, 30) : DEFAULT_PRIZE_NAME,
        noRepeat: typeof parsed.noRepeat === 'boolean' ? parsed.noRepeat : false,
        revealMode: parsed.revealMode === 'step' ? 'step' : 'all',
        soundEnabled: typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : true,
        excludedIndices: Array.isArray(parsed.excludedIndices)
          ? parsed.excludedIndices.filter((n) => Number.isInteger(n) && n >= 0)
          : [],
        baseSignature: typeof parsed.baseSignature === 'string' ? parsed.baseSignature : '',
        roundNumber: Number.isInteger(parsed.roundNumber) && parsed.roundNumber >= 0 ? parsed.roundNumber : 0,
        history: Array.isArray(parsed.history) ? parsed.history.slice(0, MAX_HISTORY) : []
      };
    } catch (_err) {
      return base;
    }
  }

  function saveState() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_err) {
      // 無痕模式或儲存額滿時靜默降級為記憶體暫存
    }
  }

  /* ---------- 應用狀態 ---------- */
  let state = loadState();
  let appPhase = 'IDLE'; // 'IDLE' | 'SHAKING' | 'DROPPING' | 'ZOOMING' | 'REVEAL_SCROLL' | 'REVEALING_STEP' | 'REVEALED'
  let activeTab = 'draw';
  let currentRoundResult = null;
  let revealedStepCount = 0;
  let undoCustomSnapshot = null;
  let toastTimer = null;
  let drawTimers = [];
  let confettiRaf = null;
  let audioCtx = null;

  /* 搖一搖感應（預設關閉） */
  let shakeEnabled = false;
  let lastShakeTime = 0;
  let lastAccel = null;

  /* ---------- 偵測減少動態偏好 ---------- */
  const reducedMotionQuery = window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;

  function prefersReducedMotion() {
    return Boolean(reducedMotionQuery && reducedMotionQuery.matches);
  }

  /* ---------- DOM 節點快取 ---------- */
  const dom = {
    btnShakeToggle: document.getElementById('btn-shake-toggle'),
    btnSoundToggle: document.getElementById('btn-sound-toggle'),

    navTabs: {
      draw: document.getElementById('nav-tab-draw'),
      settings: document.getElementById('nav-tab-settings'),
      history: document.getElementById('nav-tab-history')
    },
    panels: {
      draw: document.getElementById('panel-draw'),
      settings: document.getElementById('panel-settings'),
      history: document.getElementById('panel-history')
    },
    historyBadge: document.getElementById('history-badge'),

    stageArea: document.getElementById('stage-area'),
    cylinderWrapper: document.getElementById('cylinder-wrapper'),
    sticksGroup: document.getElementById('sticks-group'),
    droppingSticksGroup: document.getElementById('dropping-sticks-group'),
    stageStatusHint: document.getElementById('stage-status-hint'),
    stageSummary: document.getElementById('stage-summary'),
    summaryPool: document.getElementById('summary-pool'),
    summaryPick: document.getElementById('summary-pick'),
    summaryMode: document.getElementById('summary-mode'),
    btnQuickRestore: document.getElementById('btn-quick-restore'),
    btnQuickMinus: document.getElementById('btn-quick-minus'),
    btnQuickPlus: document.getElementById('btn-quick-plus'),
    quickDrawCount: document.getElementById('quick-draw-count'),
    btnDraw: document.getElementById('btn-draw'),
    btnDrawText: document.getElementById('btn-draw-text'),

    settingsPoolBadge: document.getElementById('settings-pool-badge'),
    tabModeCustom: document.getElementById('tab-mode-custom'),
    tabModeAuto: document.getElementById('tab-mode-auto'),
    modeCustomPanel: document.getElementById('mode-custom-panel'),
    modeAutoPanel: document.getElementById('mode-auto-panel'),
    customNamesInput: document.getElementById('custom-names-input'),
    customCountText: document.getElementById('custom-count-text'),
    customDupHint: document.getElementById('custom-dup-hint'),
    btnDedupe: document.getElementById('btn-dedupe'),
    btnFillSample: document.getElementById('btn-fill-sample'),
    btnClearNames: document.getElementById('btn-clear-names'),

    autoStart: document.getElementById('auto-start'),
    autoEnd: document.getElementById('auto-end'),
    autoPrefix: document.getElementById('auto-prefix'),
    autoSuffix: document.getElementById('auto-suffix'),
    autoPadZero: document.getElementById('auto-pad-zero'),
    autoCountText: document.getElementById('auto-count-text'),
    autoPreview: document.getElementById('auto-preview'),
    autoError: document.getElementById('auto-error'),

    btnCountMinus: document.getElementById('btn-count-minus'),
    btnCountPlus: document.getElementById('btn-count-plus'),
    drawCountInput: document.getElementById('draw-count-input'),
    prizeNameInput: document.getElementById('prize-name-input'),
    toggleNoRepeat: document.getElementById('toggle-no-repeat'),
    poolStatusText: document.getElementById('pool-status-text'),
    restoreRow: document.getElementById('restore-row'),
    excludedSummary: document.getElementById('excluded-summary'),
    btnRestorePool: document.getElementById('btn-restore-pool'),
    revealModeAll: document.getElementById('reveal-mode-all'),
    revealModeStep: document.getElementById('reveal-mode-step'),
    btnClearStorage: document.getElementById('btn-clear-storage'),

    btnClearHistory: document.getElementById('btn-clear-history'),
    historyList: document.getElementById('history-list'),

    stickZoomOverlay: document.getElementById('stick-zoom-overlay'),
    zoomCamera: document.getElementById('zoom-camera'),
    zoomSideLeft: document.getElementById('zoom-side-left'),
    zoomSideRight: document.getElementById('zoom-side-right'),
    zoomCaptionText: document.getElementById('zoom-caption-text'),

    revealOverlay: document.getElementById('reveal-overlay'),
    confettiCanvas: document.getElementById('confetti-canvas'),
    scrollStage: document.getElementById('scroll-stage'),
    scrollPaper: document.getElementById('scroll-paper'),
    scrollPrizeTitle: document.getElementById('scroll-prize-title'),
    scrollSubtitle: document.getElementById('scroll-subtitle'),
    winnerList: document.getElementById('winner-list'),
    stepRevealBar: document.getElementById('step-reveal-bar'),
    btnRevealNext: document.getElementById('btn-reveal-next'),
    btnRevealAll: document.getElementById('btn-reveal-all'),
    btnCopyResult: document.getElementById('btn-copy-result'),
    btnNextRound: document.getElementById('btn-next-round'),
    btnRevealRestore: document.getElementById('btn-reveal-restore'),
    btnBackStage: document.getElementById('btn-back-stage'),

    shortfallDialog: document.getElementById('shortfall-dialog'),
    shortfallTitle: document.getElementById('shortfall-title'),
    shortfallDesc: document.getElementById('shortfall-desc'),
    btnShortfallAdjust: document.getElementById('btn-shortfall-adjust'),
    btnShortfallRestore: document.getElementById('btn-shortfall-restore'),
    btnShortfallCancel: document.getElementById('btn-shortfall-cancel'),

    toast: document.getElementById('toast'),
    toastMessage: document.getElementById('toast-message'),
    toastAction: document.getElementById('toast-action')
  };

  /* ---------- 公平隨機演算法：Crypto Rejection Sampling + Fisher-Yates ---------- */
  function getSecureRandomInt(maxExclusive) {
    if (maxExclusive <= 1) return 0;
    try {
      if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
        const range = 0x100000000; // 2^32
        const limit = range - (range % maxExclusive);
        const buf = new Uint32Array(1);
        let value;
        do {
          window.crypto.getRandomValues(buf);
          value = buf[0];
        } while (value >= limit);
        return value % maxExclusive;
      }
    } catch (_err) {
      // Crypto API 受限時降級回 Math.random()
    }
    return Math.floor(Math.random() * maxExclusive);
  }

  function fisherYatesPick(items, count) {
    const arr = items.slice();
    const n = arr.length;
    const k = Math.min(count, n);
    // 僅需洗牌前 k 個位置，統計上完全均勻無偏
    for (let i = 0; i < k; i++) {
      const j = i + getSecureRandomInt(n - i);
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr.slice(0, k);
  }

  /* ---------- 名單解析與驗證 ---------- */
  function parseCustomNames(text) {
    if (typeof text !== 'string') return [];
    return text
      .split(/[\r\n,，、\s]+/)
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
  }

  function buildAutoResult() {
    const startRaw = dom.autoStart.value.trim();
    const endRaw = dom.autoEnd.value.trim();
    const start = Number(startRaw);
    const end = Number(endRaw);

    if (startRaw === '' || endRaw === '' || !Number.isFinite(start) || !Number.isFinite(end)) {
      return { valid: false, items: [], error: '請輸入有效的起始與結束整數。' };
    }
    if (!Number.isInteger(start) || !Number.isInteger(end)) {
      return { valid: false, items: [], error: '起始與結束號碼須為整數，不可包含小數點。' };
    }
    if (start > end) {
      return { valid: false, items: [], error: '起始號碼不可大於結束號碼。' };
    }
    const total = end - start + 1;
    if (total > MAX_AUTO_COUNT) {
      return {
        valid: false,
        items: [],
        error: `目前設定產生 ${total.toLocaleString('zh-Hant-TW')} 支籤，為維護手機流暢度，單次上限為 ${MAX_AUTO_COUNT.toLocaleString('zh-Hant-TW')} 支。`
      };
    }

    const prefix = state.autoPrefix;
    const suffix = state.autoSuffix;
    const maxDigits = Math.max(String(Math.abs(start)).length, String(Math.abs(end)).length);
    const padLength = state.autoPadZero ? Math.max(2, maxDigits) : 0;

    const items = [];
    for (let num = start; num <= end; num++) {
      let numStr;
      if (padLength > 0) {
        const sign = num < 0 ? '-' : '';
        numStr = sign + String(Math.abs(num)).padStart(padLength, '0');
      } else {
        numStr = String(num);
      }
      items.push(`${prefix}${numStr}${suffix}`);
    }
    return { valid: true, items, error: '' };
  }

  function computeBasePool() {
    if (state.mode === 'custom') {
      const items = parseCustomNames(state.customText);
      const signature = `custom|${items.length}|${items.join('\u0001')}`;
      return { valid: true, items, error: '', signature };
    }
    const auto = buildAutoResult();
    const signature = auto.valid
      ? `auto|${state.autoStart}|${state.autoEnd}|${state.autoPrefix}|${state.autoSuffix}|${state.autoPadZero ? 1 : 0}`
      : 'auto|invalid';
    return { valid: auto.valid, items: auto.items, error: auto.error, signature };
  }

  function syncExcludedSignature(poolInfo) {
    if (poolInfo.signature !== state.baseSignature) {
      state.baseSignature = poolInfo.signature;
      state.excludedIndices = [];
      saveState();
    }
    // 清理越界索引
    if (state.excludedIndices.some((idx) => idx >= poolInfo.items.length)) {
      state.excludedIndices = state.excludedIndices.filter((idx) => idx < poolInfo.items.length);
      saveState();
    }
  }

  function getAvailableEntries(poolInfo) {
    const excludedSet = state.noRepeat ? new Set(state.excludedIndices) : new Set();
    const available = [];
    for (let i = 0; i < poolInfo.items.length; i++) {
      if (!excludedSet.has(i)) {
        available.push({ index: i, label: poolInfo.items[i] });
      }
    }
    return available;
  }

  /* ---------- Web Audio API 音效即時合成 ---------- */
  function ensureAudioContext() {
    if (!state.soundEnabled) return null;
    try {
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return null;
      if (!audioCtx) {
        audioCtx = new AudioCtor();
      }
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      return audioCtx;
    } catch (_err) {
      return null;
    }
  }

  function playWoodClack(offsetSec, intensity) {
    const ctx = ensureAudioContext();
    if (!ctx) return;
    try {
      const t = ctx.currentTime + offsetSec;
      const osc = ctx.createOscillator();
      const oscOver = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      const baseFreq = 680 + getSecureRandomInt(280);
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(baseFreq, t);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.45, t + 0.055);

      oscOver.type = 'sine';
      oscOver.frequency.setValueAtTime(baseFreq * 2.18, t);
      oscOver.frequency.exponentialRampToValueAtTime(baseFreq * 1.1, t + 0.04);

      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1450, t);
      filter.Q.setValueAtTime(3.2, t);

      const peak = 0.14 * intensity;
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(peak, t + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.075);

      osc.connect(filter);
      oscOver.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      osc.start(t);
      oscOver.start(t);
      osc.stop(t + 0.085);
      oscOver.stop(t + 0.085);
    } catch (_err) {
      // 音效失敗不影響抽籤流程
    }
  }

  function playShakeSequence() {
    if (!state.soundEnabled || prefersReducedMotion()) return;
    const hits = [0.05, 0.19, 0.34, 0.49, 0.63, 0.77, 0.92, 1.07, 1.22, 1.38];
    hits.forEach((timeOffset, idx) => {
      const intensity = idx < 8 ? 0.85 + (idx % 3) * 0.16 : 0.7;
      playWoodClack(timeOffset, intensity);
    });
  }

  function playStickDropSound() {
    // 模擬竹籤掉落桌面的主落地聲與輕微彈跳回聲
    playWoodClack(0.38, 1.15);
    playWoodClack(0.52, 0.58);
  }

  function playZoomWhoosh() {
    const ctx = ensureAudioContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(175, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.68);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(360, now);
      filter.frequency.exponentialRampToValueAtTime(2200, now + 0.62);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.085, now + 0.18);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.82);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.86);
    } catch (_err) {
      // 靜默容錯
    }
  }

  function playGongAndChime() {
    const ctx = ensureAudioContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      // 溫暖銅鑼泛音
      const gongFreqs = [196, 294, 415, 587];
      gongFreqs.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = i === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.985, now + 1.4);

        const vol = 0.095 / (i + 1);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(vol, now + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0006, now + 1.45 - i * 0.18);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 1.5);
      });

      // 中式五聲音階喜慶上揚和弦（宮商角徵羽）
      const notes = [523.25, 587.33, 659.25, 783.99, 1046.5];
      notes.forEach((freq, idx) => {
        const t = now + 0.08 + idx * 0.075;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.06, t + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0006, t + 0.52);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.56);
      });
    } catch (_err) {
      // 靜默容錯
    }
  }

  function playSealStampSound() {
    const ctx = ensureAudioContext();
    if (!ctx) return;
    try {
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(220, t);
      osc.frequency.exponentialRampToValueAtTime(92, t + 0.14);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.14, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.17);
    } catch (_err) {
      // 靜默容錯
    }
  }

  function vibratePattern(pattern) {
    if (prefersReducedMotion()) return;
    try {
      if (navigator && typeof navigator.vibrate === 'function') {
        navigator.vibrate(pattern);
      }
    } catch (_err) {
      // iOS Safari 等不支援裝置靜默忽略
    }
  }

  /* ---------- Toast 輕提示（純文字渲染，安全防 XSS） ---------- */
  function showToast(message, actionLabel, actionHandler, durationMs) {
    if (toastTimer) {
      window.clearTimeout(toastTimer);
      toastTimer = null;
    }
    dom.toastMessage.textContent = message;
    if (actionLabel && typeof actionHandler === 'function') {
      dom.toastAction.textContent = actionLabel;
      dom.toastAction.hidden = false;
      dom.toastAction.onclick = () => {
        actionHandler();
        hideToast();
      };
    } else {
      dom.toastAction.hidden = true;
      dom.toastAction.onclick = null;
    }
    dom.toast.hidden = false;
    toastTimer = window.setTimeout(hideToast, durationMs || 2600);
  }

  function hideToast() {
    if (toastTimer) {
      window.clearTimeout(toastTimer);
      toastTimer = null;
    }
    dom.toast.hidden = true;
  }

  /* ---------- 動態繪製筒內竹籤（Inline SVG DOM 節點） ---------- */
  function createStickElement(xCenter, topY, angleDeg, isHero) {
    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('class', isHero ? 'flying-stick' : 'qian-stick');
    g.setAttribute('transform', `rotate(${angleDeg} ${xCenter} 156)`);

    const width = isHero ? 11.5 : 8.2;
    const x = xCenter - width / 2;
    const height = 166 - topY;

    const body = document.createElementNS(SVG_NS, 'rect');
    body.setAttribute('x', x.toFixed(1));
    body.setAttribute('y', topY.toFixed(1));
    body.setAttribute('width', width.toFixed(1));
    body.setAttribute('height', height.toFixed(1));
    body.setAttribute('rx', (width / 2.2).toFixed(1));
    body.setAttribute('fill', isHero ? 'url(#heroStickGold)' : 'url(#bambooStick)');
    body.setAttribute('stroke', isHero ? '#FFF6CC' : '#7C5A2C');
    body.setAttribute('stroke-width', isHero ? '1.1' : '0.65');
    if (isHero) {
      body.setAttribute('filter', 'url(#stickGlow)');
    }
    g.appendChild(body);

    const tip = document.createElementNS(SVG_NS, 'rect');
    tip.setAttribute('x', x.toFixed(1));
    tip.setAttribute('y', topY.toFixed(1));
    tip.setAttribute('width', width.toFixed(1));
    tip.setAttribute('height', isHero ? '26' : '22');
    tip.setAttribute('rx', (width / 2.2).toFixed(1));
    tip.setAttribute('fill', 'url(#stickTipRed)');
    g.appendChild(tip);

    const band = document.createElementNS(SVG_NS, 'rect');
    band.setAttribute('x', x.toFixed(1));
    band.setAttribute('y', (topY + (isHero ? 26 : 22)).toFixed(1));
    band.setAttribute('width', width.toFixed(1));
    band.setAttribute('height', '3.5');
    band.setAttribute('fill', '#F4D883');
    g.appendChild(band);

    return g;
  }

  function renderCylinderSticks(availableCount) {
    while (dom.sticksGroup.firstChild) {
      dom.sticksGroup.removeChild(dom.sticksGroup.firstChild);
    }
    const visualCount = availableCount <= 0
      ? 0
      : availableCount <= 6
        ? availableCount
        : Math.min(22, Math.max(8, Math.round(6 + Math.sqrt(availableCount) * 2.1)));

    if (visualCount === 0) return;

    // 前後錯落角度與高度分佈（使用決定性公式確保不閃爍跳動）
    for (let i = 0; i < visualCount; i++) {
      const ratio = visualCount === 1 ? 0.5 : i / (visualCount - 1);
      const baseX = 92 + ratio * 96;
      const jitterX = Math.sin(i * 2.4 + 0.5) * 4.2;
      const x = Math.max(86, Math.min(194, baseX + jitterX));
      const angle = (ratio - 0.5) * 28 + Math.cos(i * 1.9) * 4.5;
      const topY = 48 + Math.abs(Math.sin(i * 1.7 + 0.4)) * 28 + (i % 2 === 0 ? 0 : 7);
      dom.sticksGroup.appendChild(createStickElement(x, topY, angle.toFixed(1), false));
    }
  }

  function scheduleDrawTimer(fn, delayMs) {
    const id = window.setTimeout(() => {
      drawTimers = drawTimers.filter((t) => t !== id);
      fn();
    }, delayMs);
    drawTimers.push(id);
    return id;
  }

  function clearDrawTimers() {
    drawTimers.forEach((id) => window.clearTimeout(id));
    drawTimers = [];
  }

  function resetDrawCinematics() {
    clearDrawTimers();
    dom.cylinderWrapper.classList.remove('is-shaking', 'is-tilting');
    dom.stageArea.classList.remove('is-flashing', 'is-receding');
    while (dom.droppingSticksGroup.firstChild) {
      dom.droppingSticksGroup.removeChild(dom.droppingSticksGroup.firstChild);
    }
    dom.stickZoomOverlay.classList.remove('is-zooming', 'is-flashing-out');
    dom.stickZoomOverlay.hidden = true;
  }

  function dropOutHeroSticks(count) {
    while (dom.droppingSticksGroup.firstChild) {
      dom.droppingSticksGroup.removeChild(dom.droppingSticksGroup.firstChild);
    }
    const dropNum = Math.min(3, Math.max(1, count));
    const specs = dropNum === 1
      ? [{ startX: 170, dropX: 36, dropY: 184, rot: 76, delay: 0 }]
      : dropNum === 2
        ? [
            { startX: 164, dropX: 20, dropY: 188, rot: 68, delay: 0 },
            { startX: 178, dropX: 50, dropY: 176, rot: 84, delay: 0.08 }
          ]
        : [
            { startX: 158, dropX: 4, dropY: 190, rot: 64, delay: 0 },
            { startX: 170, dropX: 34, dropY: 182, rot: 76, delay: 0.06 },
            { startX: 182, dropX: 58, dropY: 174, rot: 88, delay: 0.12 }
          ];

    specs.forEach((spec) => {
      // 落點柔影
      const shadow = document.createElementNS(SVG_NS, 'ellipse');
      shadow.setAttribute('class', 'drop-shadow-ellipse');
      shadow.setAttribute('cx', String(spec.startX + spec.dropX));
      shadow.setAttribute('cy', String(142 + spec.dropY));
      shadow.setAttribute('rx', '34');
      shadow.setAttribute('ry', '7');
      shadow.setAttribute('fill', '#160304');
      shadow.style.animationDelay = `${spec.delay}s`;
      dom.droppingSticksGroup.appendChild(shadow);

      // 外層包裹 CSS 拋物線動畫，內層僅留靜態初始位置，避免 transform 互相覆寫
      const wrap = document.createElementNS(SVG_NS, 'g');
      wrap.setAttribute('class', 'dropping-stick-wrap');
      wrap.style.setProperty('--drop-x', `${spec.dropX}px`);
      wrap.style.setProperty('--drop-y', `${spec.dropY}px`);
      wrap.style.setProperty('--drop-rot', `${spec.rot}deg`);
      wrap.style.animationDelay = `${spec.delay}s`;

      const stick = createStickElement(spec.startX, 54, 10, true);
      stick.setAttribute('class', 'hero-drop-stick');
      wrap.appendChild(stick);
      dom.droppingSticksGroup.appendChild(wrap);

      void wrap.getBoundingClientRect();
      wrap.classList.add('is-dropping');
      shadow.classList.add('is-dropping');
    });
  }

  function startStickZoomCinematic(winnerCount) {
    // SVGElement 的 .hidden 不會反映至 DOM attribute，必須使用 setAttribute/removeAttribute
    if (winnerCount < 2) {
      dom.zoomSideLeft.setAttribute('hidden', '');
    } else {
      dom.zoomSideLeft.removeAttribute('hidden');
    }
    if (winnerCount < 3) {
      dom.zoomSideRight.setAttribute('hidden', '');
    } else {
      dom.zoomSideRight.removeAttribute('hidden');
    }
    dom.zoomCaptionText.textContent = winnerCount === 1
      ? '吉籤落定・即將揭曉'
      : `抽出 ${winnerCount} 支吉籤・即將揭曉`;

    dom.stageArea.classList.add('is-receding');
    dom.stickZoomOverlay.classList.remove('is-zooming', 'is-flashing-out');
    dom.stickZoomOverlay.hidden = false;
    void dom.stickZoomOverlay.offsetWidth;
    dom.stickZoomOverlay.classList.add('is-zooming');
    playZoomWhoosh();
    vibratePattern([30, 30, 50]);
  }

  /* ---------- Canvas 金箔與紅瓣慶祝粒子（自動停止清理） ---------- */
  function stopConfetti() {
    if (confettiRaf) {
      window.cancelAnimationFrame(confettiRaf);
      confettiRaf = null;
    }
    const canvas = dom.confettiCanvas;
    const ctx = canvas.getContext && canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }

  function startConfetti() {
    if (prefersReducedMotion()) return;
    stopConfetti();
    const canvas = dom.confettiCanvas;
    const ctx = canvas.getContext && canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = window.innerWidth;
    const height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const colors = ['#F5D77A', '#D9A736', '#C92F32', '#FFE9AA', '#B82528', '#FAF3E0'];
    const particles = [];
    const total = Math.min(68, Math.max(40, Math.floor(width / 8)));
    for (let i = 0; i < total; i++) {
      particles.push({
        x: width * 0.5 + (Math.random() - 0.5) * width * 0.5,
        y: height * 0.28 + (Math.random() - 0.5) * 40,
        vx: (Math.random() - 0.5) * 7.2,
        vy: -3.5 - Math.random() * 5.2,
        size: 5 + Math.random() * 6,
        rot: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 0.22,
        color: colors[i % colors.length],
        shape: i % 3 === 0 ? 'petal' : 'rect'
      });
    }

    const startTime = performance.now();
    const duration = 2700;

    function tick(now) {
      const elapsed = now - startTime;
      const progress = elapsed / duration;
      ctx.clearRect(0, 0, width, height);

      if (progress >= 1) {
        stopConfetti();
        return;
      }

      const fade = progress > 0.65 ? Math.max(0, 1 - (progress - 0.65) / 0.35) : 1;
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.19;
        p.vx *= 0.992;
        p.rot += p.vr;

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = fade * 0.92;
        ctx.fillStyle = p.color;
        if (p.shape === 'petal') {
          ctx.beginPath();
          ctx.ellipse(0, 0, p.size * 0.72, p.size * 0.38, 0, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillRect(-p.size / 2, -p.size * 0.3, p.size, p.size * 0.6);
        }
        ctx.restore();
      }
      confettiRaf = window.requestAnimationFrame(tick);
    }

    confettiRaf = window.requestAnimationFrame(tick);
  }

  /* ---------- UI 同步渲染 ---------- */
  function syncUI() {
    const poolInfo = computeBasePool();
    syncExcludedSignature(poolInfo);
    const available = getAvailableEntries(poolInfo);
    const totalCount = poolInfo.items.length;
    const availCount = available.length;
    const excludedCount = state.noRepeat ? state.excludedIndices.length : 0;

    // 頂部開關
    dom.btnSoundToggle.classList.toggle('is-active', state.soundEnabled);
    dom.btnSoundToggle.setAttribute('aria-pressed', String(state.soundEnabled));
    dom.btnSoundToggle.setAttribute('aria-label', state.soundEnabled ? '音效開關（目前開啟）' : '音效開關（目前靜音）');

    dom.btnShakeToggle.classList.toggle('is-active', shakeEnabled);
    dom.btnShakeToggle.setAttribute('aria-pressed', String(shakeEnabled));
    dom.btnShakeToggle.setAttribute('aria-label', shakeEnabled ? '搖一搖抽籤開關（目前開啟）' : '搖一搖抽籤開關（目前關閉）');

    // 模式切換
    const isCustom = state.mode === 'custom';
    dom.tabModeCustom.classList.toggle('is-active', isCustom);
    dom.tabModeCustom.setAttribute('aria-selected', String(isCustom));
    dom.modeCustomPanel.hidden = !isCustom;

    dom.tabModeAuto.classList.toggle('is-active', !isCustom);
    dom.tabModeAuto.setAttribute('aria-selected', String(!isCustom));
    dom.modeAutoPanel.hidden = isCustom;

    // 自訂名單資訊
    if (document.activeElement !== dom.customNamesInput) {
      dom.customNamesInput.value = state.customText;
    }
    const customItems = parseCustomNames(state.customText);
    const uniqueCount = new Set(customItems).size;
    const dupCount = customItems.length - uniqueCount;
    dom.customCountText.textContent = `目前共 ${customItems.length} 支籤`;
    dom.customDupHint.textContent = dupCount > 0 ? `含 ${dupCount} 筆重複` : '';
    dom.btnDedupe.disabled = dupCount === 0;

    // 自動編號資訊
    if (document.activeElement !== dom.autoStart) dom.autoStart.value = String(state.autoStart);
    if (document.activeElement !== dom.autoEnd) dom.autoEnd.value = String(state.autoEnd);
    if (document.activeElement !== dom.autoPrefix) dom.autoPrefix.value = state.autoPrefix;
    if (document.activeElement !== dom.autoSuffix) dom.autoSuffix.value = state.autoSuffix;
    dom.autoPadZero.checked = state.autoPadZero;

    const autoCheck = buildAutoResult();
    if (autoCheck.valid) {
      const len = autoCheck.items.length;
      dom.autoCountText.textContent = `共生成 ${len.toLocaleString('zh-Hant-TW')} 支籤`;
      dom.autoPreview.textContent = len <= 6
        ? autoCheck.items.join('、')
        : `${autoCheck.items.slice(0, 3).join('、')} … ${autoCheck.items[len - 1]}`;
      dom.autoError.hidden = true;
      dom.autoError.textContent = '';
    } else {
      dom.autoCountText.textContent = '設定有誤';
      dom.autoPreview.textContent = '請修正數值以預覽籤號';
      dom.autoError.hidden = false;
      dom.autoError.textContent = autoCheck.error;
    }

    // 抽籤規則區
    if (document.activeElement !== dom.drawCountInput) {
      dom.drawCountInput.value = String(state.drawCount);
    }
    if (document.activeElement !== dom.prizeNameInput) {
      dom.prizeNameInput.value = state.prizeName;
    }
    dom.toggleNoRepeat.checked = state.noRepeat;
    dom.poolStatusText.textContent = state.noRepeat
      ? `剩餘可抽 ${availCount} / ${totalCount} 支籤`
      : '每次皆從完整名單中獨立抽出';

    dom.restoreRow.hidden = !(state.noRepeat && excludedCount > 0);
    dom.excludedSummary.textContent = `已排除 ${excludedCount} 位中籤者`;

    dom.revealModeAll.classList.toggle('is-active', state.revealMode === 'all');
    dom.revealModeAll.setAttribute('aria-checked', String(state.revealMode === 'all'));
    dom.revealModeStep.classList.toggle('is-active', state.revealMode === 'step');
    dom.revealModeStep.setAttribute('aria-checked', String(state.revealMode === 'step'));

    // 設定徽章
    dom.settingsPoolBadge.textContent = state.noRepeat && excludedCount > 0
      ? `剩 ${availCount} / ${totalCount} 支`
      : `${totalCount} 支籤`;

    // 主舞台摘要
    if (!poolInfo.valid) {
      dom.summaryPool.textContent = '數字設定有誤';
    } else if (state.noRepeat && excludedCount > 0) {
      dom.summaryPool.textContent = `剩 ${availCount}/${totalCount} 支籤`;
    } else {
      dom.summaryPool.textContent = `共 ${totalCount} 支籤`;
    }
    dom.summaryPick.textContent = `預計抽 ${state.drawCount} 人`;
    dom.summaryMode.textContent = state.noRepeat ? '不重複' : '可重複';
    dom.quickDrawCount.textContent = `${state.drawCount} 人`;
    dom.btnQuickRestore.hidden = !(state.noRepeat && excludedCount > 0);

    // 筒內竹籤密度
    renderCylinderSticks(poolInfo.valid ? availCount : 0);

    // 歷史徽章與列表
    const hCount = state.history.length;
    dom.historyBadge.textContent = hCount > 99 ? '99+' : String(hCount);
    dom.historyBadge.hidden = hCount === 0;
    dom.btnClearHistory.disabled = hCount === 0;
    renderHistoryList();
  }

  /* ---------- 安全渲染歷史紀錄 ---------- */
  function renderHistoryList() {
    while (dom.historyList.firstChild) {
      dom.historyList.removeChild(dom.historyList.firstChild);
    }

    if (state.history.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      const seal = document.createElement('span');
      seal.className = 'empty-seal';
      seal.setAttribute('aria-hidden', 'true');
      seal.textContent = '籤';
      const p = document.createElement('p');
      p.textContent = '目前尚無抽籤紀錄';
      const small = document.createElement('small');
      small.textContent = '完成一次搖籤放榜後，結果將自動留存於此';
      empty.appendChild(seal);
      empty.appendChild(p);
      empty.appendChild(small);
      dom.historyList.appendChild(empty);
      return;
    }

    state.history.forEach((entry) => {
      const item = document.createElement('article');
      item.className = 'history-item';

      const head = document.createElement('div');
      head.className = 'history-item-head';

      const info = document.createElement('div');
      const title = document.createElement('h3');
      title.className = 'history-item-title';
      title.textContent = `第 ${entry.round} 輪｜${entry.prize || DEFAULT_PRIZE_NAME}`;

      const meta = document.createElement('div');
      meta.className = 'history-item-meta';
      meta.textContent = `${entry.timeText}・池數 ${entry.poolSize} 支・抽出 ${entry.winners.length} 位`;

      info.appendChild(title);
      info.appendChild(meta);

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'history-copy-btn';
      copyBtn.textContent = '複製';
      copyBtn.addEventListener('click', () => copyRecordText(entry));

      head.appendChild(info);
      head.appendChild(copyBtn);

      const tags = document.createElement('div');
      tags.className = 'history-winners';
      entry.winners.forEach((name) => {
        const tag = document.createElement('span');
        tag.className = 'history-tag';
        tag.textContent = name;
        tags.appendChild(tag);
      });

      item.appendChild(head);
      item.appendChild(tags);
      dom.historyList.appendChild(item);
    });
  }

  /* ---------- 複製純文字榜單（Clipboard API + execCommand 備援） ---------- */
  function formatCopyText(record) {
    const title = record.prize ? record.prize : DEFAULT_PRIZE_NAME;
    const lines = [
      `【籤呼萬喚】${title}`,
      `輪次：第 ${record.round} 輪`,
      `時間：${record.timeText}`,
      `抽出人數：${record.winners.length} 位（池數 ${record.poolSize} 支）`,
      '─────────────'
    ];
    record.winners.forEach((name, idx) => {
      lines.push(`${idx + 1}. ${name}`);
    });
    return lines.join('\n');
  }

  async function copyRecordText(record) {
    const text = formatCopyText(record);
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        showToast('已複製榜單，可直接貼上分享');
        return;
      }
    } catch (_err) {
      // 降級至 textarea 備援方案
    }

    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', 'readonly');
      ta.style.position = 'fixed';
      ta.style.top = '-9999px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      if (ok) {
        showToast('已複製榜單，可直接貼上分享');
      } else {
        showToast('複製受限，請手動選取榜單文字');
      }
    } catch (_err) {
      showToast('目前瀏覽器不支援自動複製');
    }
  }

  /* ---------- 頁籤切換 ---------- */
  function switchTab(tabName) {
    if (appPhase === 'SHAKING' || appPhase === 'DROPPING' || appPhase === 'ZOOMING') return;
    activeTab = tabName;
    Object.keys(dom.navTabs).forEach((key) => {
      const isCurrent = key === tabName;
      dom.navTabs[key].classList.toggle('is-active', isCurrent);
      dom.navTabs[key].setAttribute('aria-selected', String(isCurrent));
      dom.panels[key].classList.toggle('is-active', isCurrent);
      dom.panels[key].hidden = !isCurrent;
    });
  }

  /* ---------- 時間格式化 ---------- */
  function formatTaiwanTime(date) {
    try {
      return new Intl.DateTimeFormat('zh-Hant-TW', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
      }).format(date);
    } catch (_err) {
      return date.toLocaleString();
    }
  }

  /* ---------- 抽籤防呆檢查 ---------- */
  function validateBeforeDraw() {
    const poolInfo = computeBasePool();
    syncExcludedSignature(poolInfo);

    if (!poolInfo.valid) {
      switchTab('settings');
      showToast(poolInfo.error || '請先修正自動編號設定');
      return null;
    }

    if (poolInfo.items.length === 0) {
      switchTab('settings');
      showToast('名單目前是空的，請先輸入參與者或填入範例名單');
      return null;
    }

    if (!Number.isInteger(state.drawCount) || state.drawCount < 1) {
      state.drawCount = 1;
      syncUI();
      showToast('抽出人數至少需為 1 人，已為您調整為 1 人');
      return null;
    }

    const available = getAvailableEntries(poolInfo);
    const hasExcluded = state.noRepeat && state.excludedIndices.length > 0;

    if (available.length === 0) {
      openShortfallDialog(0, state.drawCount, poolInfo.items.length);
      return null;
    }

    if (state.drawCount > available.length) {
      if (hasExcluded) {
        openShortfallDialog(available.length, state.drawCount, poolInfo.items.length);
        return null;
      }
      showToast(`目前僅有 ${available.length} 支籤，抽出人數不可超過總數`);
      return null;
    }

    return { poolInfo, available };
  }

  function openShortfallDialog(remaining, requested, total) {
    if (remaining <= 0) {
      dom.shortfallTitle.textContent = '籤筒已全部抽完';
      dom.shortfallDesc.textContent = `全部 ${total} 位參與者皆已中籤。請還原完整名單後再開啟新一輪抽籤。`;
      dom.btnShortfallAdjust.hidden = true;
    } else {
      dom.shortfallTitle.textContent = '剩餘可抽人數不足';
      dom.shortfallDesc.textContent = `目前設定抽出 ${requested} 人，但籤筒僅剩 ${remaining} 支可抽（總名單 ${total} 支）。要直接改抽剩餘 ${remaining} 人，或還原完整名單？`;
      dom.btnShortfallAdjust.hidden = false;
      dom.btnShortfallAdjust.textContent = `改抽剩餘 ${remaining} 人`;
      dom.btnShortfallAdjust.dataset.remaining = String(remaining);
    }
    dom.shortfallDialog.hidden = false;
  }

  function closeShortfallDialog() {
    dom.shortfallDialog.hidden = true;
  }

  /* ---------- 核心四段式抽籤運鏡流程 ---------- */
  function startDraw() {
    if (appPhase !== 'IDLE') return;
    ensureAudioContext();

    const check = validateBeforeDraw();
    if (!check) return;

    if (activeTab !== 'draw') {
      switchTab('draw');
    }

    resetDrawCinematics();
    appPhase = 'SHAKING';
    dom.btnDraw.disabled = true;
    dom.btnDrawText.textContent = '搖籤中…';
    dom.stageStatusHint.textContent = '竹籤翻騰，誠心搖籤中…';

    const { available } = check;
    const pickedEntries = fisherYatesPick(available, state.drawCount);
    const winners = pickedEntries.map((entry) => entry.label);

    // 準備本輪紀錄
    state.roundNumber += 1;
    const record = {
      round: state.roundNumber,
      prize: state.prizeName.trim(),
      timeText: formatTaiwanTime(new Date()),
      poolSize: available.length,
      winners
    };

    if (state.noRepeat) {
      const existing = new Set(state.excludedIndices);
      pickedEntries.forEach((entry) => existing.add(entry.index));
      state.excludedIndices = Array.from(existing);
    }

    state.history.unshift(record);
    if (state.history.length > MAX_HISTORY) {
      state.history = state.history.slice(0, MAX_HISTORY);
    }
    currentRoundResult = record;
    saveState();

    // 減少動態模式：直接跳至放榜
    if (prefersReducedMotion()) {
      playGongAndChime();
      openRevealScroll(record);
      return;
    }

    // 階段一：搖籤物理晃動（0ms – 1550ms）
    dom.cylinderWrapper.classList.remove('is-shaking');
    void dom.cylinderWrapper.offsetWidth;
    dom.cylinderWrapper.classList.add('is-shaking');
    playShakeSequence();
    vibratePattern([40, 75, 40, 75, 50, 85, 55]);

    // 階段二：籤筒傾倒掉出竹籤至前景地面（1550ms – 2300ms）
    scheduleDrawTimer(() => {
      if (appPhase !== 'SHAKING') return;
      appPhase = 'DROPPING';
      dom.btnDrawText.textContent = '出籤中…';
      dom.stageStatusHint.textContent = '靈籤落定，敬候開榜…';
      dom.cylinderWrapper.classList.remove('is-shaking');
      void dom.cylinderWrapper.offsetWidth;
      dom.cylinderWrapper.classList.add('is-tilting');
      dropOutHeroSticks(winners.length);
      playStickDropSound();
      vibratePattern([45, 70, 85]);
    }, SHAKE_MS);

    // 階段三：鏡頭推進將掉出之吉籤放大特寫（2300ms – 3350ms）
    scheduleDrawTimer(() => {
      if (appPhase !== 'DROPPING') return;
      appPhase = 'ZOOMING';
      dom.btnDrawText.textContent = '開榜中…';
      dom.stageStatusHint.textContent = '吉籤現身，即將揭曉…';
      startStickZoomCinematic(winners.length);
    }, SHAKE_MS + DROP_MS);

    // 階段三尾聲：敲鑼與柔和金光轉場
    scheduleDrawTimer(() => {
      if (appPhase !== 'ZOOMING') return;
      dom.stickZoomOverlay.classList.add('is-flashing-out');
      playGongAndChime();
      vibratePattern([90, 40, 120]);
    }, SHAKE_MS + DROP_MS + ZOOM_MS - 250);

    // 階段四：關閉特寫運鏡層並展開金榜捲軸公布結果
    scheduleDrawTimer(() => {
      resetDrawCinematics();
      openRevealScroll(record);
    }, SHAKE_MS + DROP_MS + ZOOM_MS);
  }

  /* ---------- 階段三：金榜題名捲軸放榜 ---------- */
  function openRevealScroll(record) {
    appPhase = 'REVEAL_SCROLL';
    dom.btnDraw.disabled = false;
    dom.btnDrawText.textContent = '開始搖籤';
    dom.stageStatusHint.textContent = '金榜已開，恭賀中籤者！';

    dom.scrollPrizeTitle.textContent = record.prize || DEFAULT_PRIZE_NAME;
    dom.scrollSubtitle.textContent = `第 ${record.round} 輪｜抽出 ${record.winners.length} 位（池數 ${record.poolSize} 支）`;

    const poolInfo = computeBasePool();
    const hasExcluded = state.noRepeat && state.excludedIndices.length > 0;
    dom.btnRevealRestore.hidden = !hasExcluded;

    // 決定版型密度
    const count = record.winners.length;
    dom.winnerList.className = 'winner-list';
    if (count === 1) {
      dom.winnerList.classList.add('winners-single');
    } else if (count <= 5) {
      dom.winnerList.classList.add('winners-few');
    } else {
      dom.winnerList.classList.add('winners-many');
      if (count >= 12) {
        dom.winnerList.classList.add('winners-dense');
      }
    }

    const isStepMode = state.revealMode === 'step' && count > 1;
    revealedStepCount = isStepMode ? 0 : count;
    dom.stepRevealBar.hidden = !isStepMode;

    renderWinnerCards(record.winners, revealedStepCount, -1);

    // 顯示全螢幕捲軸與重播展開動畫
    dom.revealOverlay.hidden = false;
    dom.scrollStage.classList.remove('is-unrolling');
    void dom.scrollStage.offsetWidth;
    dom.scrollStage.classList.add('is-unrolling');

    if (!prefersReducedMotion()) {
      window.setTimeout(playSealStampSound, 360);
    }
    startConfetti();

    if (isStepMode) {
      appPhase = 'REVEALING_STEP';
      updateStepButtons(count);
    } else {
      appPhase = 'REVEALED';
    }

    // 更新背景籤筒密度與歷史紀錄
    syncUI();

    // 聚焦管理
    window.setTimeout(() => {
      if (isStepMode) {
        dom.btnRevealNext.focus({ preventScroll: true });
      } else {
        dom.btnCopyResult.focus({ preventScroll: true });
      }
    }, 120);
  }

  function renderWinnerCards(winners, visibleCount, justRevealedIdx) {
    while (dom.winnerList.firstChild) {
      dom.winnerList.removeChild(dom.winnerList.firstChild);
    }
    winners.forEach((name, idx) => {
      const card = document.createElement('div');
      const isRevealed = idx < visibleCount;
      card.className = 'winner-card';
      if (!isRevealed) {
        card.classList.add('is-concealed');
        card.setAttribute('role', 'button');
        card.setAttribute('tabindex', '0');
        card.setAttribute('aria-label', `揭曉第 ${idx + 1} 位中籤者`);
      } else if (idx === justRevealedIdx) {
        card.classList.add('is-just-revealed');
      }

      const rank = document.createElement('span');
      rank.className = 'winner-rank';
      rank.textContent = String(idx + 1);

      const label = document.createElement('span');
      label.className = 'winner-name';
      label.textContent = isRevealed ? name : '點擊揭曉';

      if (winners.length === 1) {
        card.appendChild(label);
      } else {
        card.appendChild(rank);
        card.appendChild(label);
      }

      if (!isRevealed) {
        const revealThis = () => {
          if (revealedStepCount < winners.length) {
            revealNextOne();
          }
        };
        card.addEventListener('click', revealThis);
        card.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            revealThis();
          }
        });
      }

      dom.winnerList.appendChild(card);
    });
  }

  function updateStepButtons(total) {
    if (revealedStepCount >= total) {
      dom.stepRevealBar.hidden = true;
      appPhase = 'REVEALED';
    } else {
      dom.stepRevealBar.hidden = false;
      dom.btnRevealNext.textContent = `揭曉下一位（${revealedStepCount}/${total}）`;
    }
  }

  function revealNextOne() {
    if (!currentRoundResult) return;
    const total = currentRoundResult.winners.length;
    if (revealedStepCount >= total) return;
    revealedStepCount += 1;
    renderWinnerCards(currentRoundResult.winners, revealedStepCount, revealedStepCount - 1);
    playSealStampSound();
    vibratePattern(35);
    updateStepButtons(total);
  }

  function revealAllNow() {
    if (!currentRoundResult) return;
    const total = currentRoundResult.winners.length;
    revealedStepCount = total;
    renderWinnerCards(currentRoundResult.winners, total, -1);
    playGongAndChime();
    updateStepButtons(total);
  }

  function closeRevealOverlay() {
    resetDrawCinematics();
    stopConfetti();
    dom.revealOverlay.hidden = true;
    appPhase = 'IDLE';
    dom.stageStatusHint.textContent = '點擊下方按鈕，誠心搖籤開運';
    syncUI();
  }

  /* ---------- 手機搖一搖感應（iOS 13+ 權限授權，預設關閉） ---------- */
  function handleDeviceMotion(event) {
    if (!shakeEnabled || appPhase !== 'IDLE' || activeTab !== 'draw') return;
    const acc = event.accelerationIncludingGravity;
    if (!acc || acc.x === null || acc.y === null || acc.z === null) return;

    if (lastAccel) {
      const delta =
        Math.abs(acc.x - lastAccel.x) +
        Math.abs(acc.y - lastAccel.y) +
        Math.abs(acc.z - lastAccel.z);
      const now = Date.now();
      if (delta > 28 && now - lastShakeTime > 1600) {
        lastShakeTime = now;
        startDraw();
      }
    }
    lastAccel = { x: acc.x, y: acc.y, z: acc.z };
  }

  async function toggleShakeSensor() {
    if (shakeEnabled) {
      shakeEnabled = false;
      window.removeEventListener('devicemotion', handleDeviceMotion);
      lastAccel = null;
      syncUI();
      showToast('已關閉搖一搖抽籤');
      return;
    }

    if (typeof window.DeviceMotionEvent === 'undefined') {
      showToast('此裝置或瀏覽器不支援搖一搖感應，請直接點擊「開始搖籤」');
      return;
    }

    try {
      if (typeof window.DeviceMotionEvent.requestPermission === 'function') {
        const perm = await window.DeviceMotionEvent.requestPermission();
        if (perm !== 'granted') {
          showToast('未取得動作感應授權，仍可點擊按鈕抽籤');
          return;
        }
      }
      shakeEnabled = true;
      lastAccel = null;
      window.addEventListener('devicemotion', handleDeviceMotion, { passive: true });
      syncUI();
      showToast('已開啟搖一搖抽籤，輕晃手機即可搖籤');
    } catch (_err) {
      showToast('無法啟用動作感應，仍可點擊按鈕抽籤');
    }
  }

  /* ---------- 調整抽出人數 ---------- */
  function setDrawCount(nextVal) {
    const parsed = parseInt(nextVal, 10);
    if (!Number.isFinite(parsed) || parsed < 1) {
      state.drawCount = 1;
    } else if (parsed > MAX_AUTO_COUNT) {
      state.drawCount = MAX_AUTO_COUNT;
      showToast(`單次抽出上限為 ${MAX_AUTO_COUNT.toLocaleString('zh-Hant-TW')} 人`);
    } else {
      state.drawCount = parsed;
    }
    saveState();
    syncUI();
  }

  function restoreFullPool() {
    state.excludedIndices = [];
    saveState();
    syncUI();
    dom.btnRevealRestore.hidden = true;
    showToast('已還原完整名單');
  }

  /* ---------- 事件綁定 ---------- */
  function bindEvents() {
    // 頂部工具列
    dom.btnSoundToggle.addEventListener('click', () => {
      state.soundEnabled = !state.soundEnabled;
      saveState();
      syncUI();
      if (state.soundEnabled) {
        ensureAudioContext();
        playWoodClack(0, 0.7);
      }
      showToast(state.soundEnabled ? '已開啟音效' : '已靜音');
    });

    dom.btnShakeToggle.addEventListener('click', toggleShakeSensor);

    // 底部頁籤
    dom.navTabs.draw.addEventListener('click', () => switchTab('draw'));
    dom.navTabs.settings.addEventListener('click', () => switchTab('settings'));
    dom.navTabs.history.addEventListener('click', () => switchTab('history'));

    // 主舞台點擊
    dom.cylinderWrapper.addEventListener('click', startDraw);
    dom.btnDraw.addEventListener('click', startDraw);
    dom.stageSummary.addEventListener('click', () => switchTab('settings'));
    dom.btnQuickRestore.addEventListener('click', restoreFullPool);
    dom.btnQuickMinus.addEventListener('click', () => setDrawCount(state.drawCount - 1));
    dom.btnQuickPlus.addEventListener('click', () => setDrawCount(state.drawCount + 1));

    // 名單模式切換
    dom.tabModeCustom.addEventListener('click', () => {
      if (state.mode === 'custom') return;
      state.mode = 'custom';
      saveState();
      syncUI();
    });
    dom.tabModeAuto.addEventListener('click', () => {
      if (state.mode === 'auto') return;
      state.mode = 'auto';
      saveState();
      syncUI();
    });

    // 自訂暱稱輸入與工具鈕
    dom.customNamesInput.addEventListener('input', () => {
      state.customText = dom.customNamesInput.value;
      saveState();
      syncUI();
    });

    dom.btnDedupe.addEventListener('click', () => {
      const items = parseCustomNames(state.customText);
      const seen = new Set();
      const unique = [];
      items.forEach((name) => {
        if (!seen.has(name)) {
          seen.add(name);
          unique.push(name);
        }
      });
      const removed = items.length - unique.length;
      if (removed === 0) {
        showToast('目前名單無重複暱稱');
        return;
      }
      undoCustomSnapshot = state.customText;
      state.customText = unique.join('\n');
      dom.customNamesInput.value = state.customText;
      saveState();
      syncUI();
      showToast(`已移除 ${removed} 筆重複暱稱`, '復原', () => {
        if (undoCustomSnapshot !== null) {
          state.customText = undoCustomSnapshot;
          dom.customNamesInput.value = state.customText;
          undoCustomSnapshot = null;
          saveState();
          syncUI();
        }
      }, 4200);
    });

    dom.btnFillSample.addEventListener('click', () => {
      state.customText = DEFAULT_SAMPLES.join('\n');
      dom.customNamesInput.value = state.customText;
      state.excludedIndices = [];
      saveState();
      syncUI();
      showToast('已填入 6 位範例名單');
    });

    dom.btnClearNames.addEventListener('click', () => {
      if (!state.customText.trim()) {
        showToast('名單已經是空的');
        return;
      }
      undoCustomSnapshot = state.customText;
      state.customText = '';
      dom.customNamesInput.value = '';
      state.excludedIndices = [];
      saveState();
      syncUI();
      showToast('已清空名單', '復原', () => {
        if (undoCustomSnapshot !== null) {
          state.customText = undoCustomSnapshot;
          dom.customNamesInput.value = state.customText;
          undoCustomSnapshot = null;
          saveState();
          syncUI();
        }
      }, 4200);
    });

    // 自動編號設定
    dom.autoStart.addEventListener('input', () => {
      const val = dom.autoStart.value.trim();
      state.autoStart = val === '' ? NaN : Number(val);
      saveState();
      syncUI();
    });
    dom.autoEnd.addEventListener('input', () => {
      const val = dom.autoEnd.value.trim();
      state.autoEnd = val === '' ? NaN : Number(val);
      saveState();
      syncUI();
    });
    dom.autoPrefix.addEventListener('input', () => {
      state.autoPrefix = dom.autoPrefix.value.slice(0, 12);
      saveState();
      syncUI();
    });
    dom.autoSuffix.addEventListener('input', () => {
      state.autoSuffix = dom.autoSuffix.value.slice(0, 12);
      saveState();
      syncUI();
    });
    dom.autoPadZero.addEventListener('change', () => {
      state.autoPadZero = dom.autoPadZero.checked;
      saveState();
      syncUI();
    });

    // 抽籤規則
    dom.btnCountMinus.addEventListener('click', () => setDrawCount(state.drawCount - 1));
    dom.btnCountPlus.addEventListener('click', () => setDrawCount(state.drawCount + 1));
    dom.drawCountInput.addEventListener('change', () => setDrawCount(dom.drawCountInput.value));

    dom.prizeNameInput.addEventListener('input', () => {
      state.prizeName = dom.prizeNameInput.value.slice(0, 30);
      saveState();
    });

    dom.toggleNoRepeat.addEventListener('change', () => {
      state.noRepeat = dom.toggleNoRepeat.checked;
      saveState();
      syncUI();
      showToast(state.noRepeat ? '已開啟不重複抽出' : '已切換為可重複抽出');
    });

    dom.btnRestorePool.addEventListener('click', restoreFullPool);

    dom.revealModeAll.addEventListener('click', () => {
      state.revealMode = 'all';
      saveState();
      syncUI();
    });
    dom.revealModeStep.addEventListener('click', () => {
      state.revealMode = 'step';
      saveState();
      syncUI();
    });

    dom.btnClearStorage.addEventListener('click', () => {
      try {
        window.localStorage.removeItem(STORAGE_KEY);
      } catch (_err) {
        // 忽略受限環境錯誤
      }
      state = createDefaultState();
      dom.customNamesInput.value = state.customText;
      dom.autoStart.value = String(state.autoStart);
      dom.autoEnd.value = String(state.autoEnd);
      dom.autoPrefix.value = '';
      dom.autoSuffix.value = '';
      dom.prizeNameInput.value = state.prizeName;
      syncUI();
      showToast('已清除本機暫存並恢復預設值');
    });

    // 歷史紀錄
    dom.btnClearHistory.addEventListener('click', () => {
      if (state.history.length === 0) return;
      state.history = [];
      state.roundNumber = 0;
      saveState();
      syncUI();
      showToast('已清空所有抽籤紀錄');
    });

    // 放榜操作
    dom.btnRevealNext.addEventListener('click', revealNextOne);
    dom.btnRevealAll.addEventListener('click', revealAllNow);
    dom.btnCopyResult.addEventListener('click', () => {
      if (currentRoundResult) {
        copyRecordText(currentRoundResult);
      }
    });
    dom.btnNextRound.addEventListener('click', () => {
      closeRevealOverlay();
      window.setTimeout(startDraw, 120);
    });
    dom.btnRevealRestore.addEventListener('click', () => {
      restoreFullPool();
    });
    dom.btnBackStage.addEventListener('click', closeRevealOverlay);

    // 剩餘不足對話框
    dom.btnShortfallAdjust.addEventListener('click', () => {
      const remaining = parseInt(dom.btnShortfallAdjust.dataset.remaining || '1', 10);
      closeShortfallDialog();
      setDrawCount(remaining);
      startDraw();
    });
    dom.btnShortfallRestore.addEventListener('click', () => {
      closeShortfallDialog();
      restoreFullPool();
    });
    dom.btnShortfallCancel.addEventListener('click', closeShortfallDialog);

    // 鍵盤支援（ESC 關閉浮層；運鏡期間鎖定不中斷）
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        if (appPhase === 'SHAKING' || appPhase === 'DROPPING' || appPhase === 'ZOOMING') return;
        if (!dom.shortfallDialog.hidden) {
          closeShortfallDialog();
        } else if (!dom.revealOverlay.hidden) {
          closeRevealOverlay();
        }
      }
    });

    // 視窗尺寸變動時清理無效粒子
    window.addEventListener('resize', () => {
      if (dom.revealOverlay.hidden) {
        stopConfetti();
      }
    });

    // 清理未結束計時器
    window.addEventListener('beforeunload', () => {
      clearDrawTimers();
      stopConfetti();
    });
  }

  /* ---------- 初始化 ---------- */
  function init() {
    bindEvents();
    syncUI();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
