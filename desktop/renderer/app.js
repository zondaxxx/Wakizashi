'use strict';

(() => {
  const api = window.zapretApi;

  const HOTKEY_OPTIONS = [
    { value: 'CommandOrControl+Shift+Z', label: 'Ctrl / Cmd + Shift + Z' },
    { value: 'CommandOrControl+Alt+Z', label: 'Ctrl / Cmd + Alt + Z' },
    { value: 'Alt+Shift+Z', label: 'Alt + Shift + Z' },
    { value: 'CommandOrControl+Shift+X', label: 'Ctrl / Cmd + Shift + X' },
  ];

  const ACCENT_OPTIONS = [
    { id: 'sakura', label: 'Сакура', cls: 'swatch-sakura' },
    { id: 'vermilion', label: 'Киноварь', cls: 'swatch-vermilion' },
    { id: 'matcha', label: 'Матча', cls: 'swatch-matcha' },
    { id: 'indigo', label: 'Индиго', cls: 'swatch-indigo' },
    { id: 'gold', label: 'Кинцуги', cls: 'swatch-gold' },
  ];

  const LEGACY_ACCENT_MAP = {
    mint: 'matcha',
    ice: 'indigo',
    lavender: 'sakura',
    amber: 'gold',
  };

  const state = {
    platform: 'win32',
    appVersion: '1.4.0',
    version: '2.0.0',
    domainPresets: { categories: [], include: [], exclude: [], starterIds: [] },
    presetCategory: 'all',
    dnsPresets: [],
    dnsStatus: { supported: false, adapters: [], activePresetId: 'auto', activeServers: [] },
    dnsProbe: null,
    dnsBusy: false,
    dnsCustomPrimary: '',
    dnsCustomSecondary: '',
    defaultStrategies: [
      'general.bat',
      'general (ALT).bat',
      'general (ALT2).bat',
      'general (ALT3).bat',
    ],
    strategies: [
      'general.bat',
      'general (ALT).bat',
      'general (ALT2).bat',
      'general (ALT3).bat',
    ],
    releases: [],
    profiles: [
      { id: 'all', title: 'Для всего', subtitle: 'Стандартный охват' },
      { id: 'games', title: 'Только игры', subtitle: 'По IP сервера' },
      { id: 'video', title: 'Видео', subtitle: 'YouTube' },
      { id: 'chat', title: 'Мессенджеры', subtitle: 'Discord' },
    ],
    page: 'home',
    status: 'off',
    pid: 0,
    startedAt: null,
    pausedReason: null,
    activeStrategy: null,
    profile: 'all',
    reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    minimizeToTray: true,
    autoRestart: true,
    netWatchdog: true,
    vpnAutoPause: true,
    autoFallback: true,
    fallbackStrategies: [],
    autoStart: false,
    autostartSupported: false,
    startMinimized: false,
    autoConnectOnLaunch: false,
    hotkeyEnabled: true,
    hotkey: 'CommandOrControl+Shift+Z',
    hotkeyRegistered: false,
    notifications: true,
    theme: 'dark',
    accent: 'sakura',
    fontStyle: 'editorial',
    sakuraPetals: true,
    soundEnabled: false,
    compactMode: false,
    autotestMode: 'fast',
    youtubeWsMode: 'ws-disorder',
    discordVoiceBoost: true,
    tgProxyEnabled: true,
    tgProxyPort: 1443,
    tgProxySecret: '',
    tgProxy: {
      running: false,
      host: '127.0.0.1',
      port: 1443,
      activeConnections: 0,
      totalConnections: 0,
      wsConnections: 0,
      tcpFallbackConnections: 0,
      proxyUrl: '127.0.0.1:1443',
      tgDeepLink: 'tg://proxy?server=127.0.0.1&port=1443',
    },
    tgProxyBusy: false,
    tgProbeResult: null,
    aiHostsStatus: { ok: true, present: false, gatewayIp: null, aiCount: 0, telegramCount: 0, discordCount: 0 },
    aiHostsBusy: false,
    ipset: { mode: 'none', lines: 1, hasBackup: false },
    ipsetBusy: false,
    discordCacheBusy: false,
    discordCacheNotice: null,
    folder: '',
    folderStatus: null,
    isElevated: false,
    canElevate: false,
    relaunchBusy: false,
    game: '',
    gamePresets: [],
    presetName: '',
    manual: 'general.bat',
    strategyQuery: '',
    suggested: null,
    progress: null,
    trials: [],
    logs: [],
    metrics: null,
    metricsHistory: [],
    restarts: 0,
    downloadState: null,
    updateCheck: null,
    flowsealUpdateBusy: false,
    appUpdateCheck: null,
    appUpdateBusy: false,
    appUpdateProgress: null,
    quickCheck: null,
    quickBusy: false,
    resetBusy: false,
    resetNotice: null,
    healthCheck: null,
    healthBusy: false,
    autoFixBusy: false,
    autoFixProgress: null,
    autoFixResult: null,
    conflicts: null,
    conflictBusy: false,
    conflictDismissed: false,
    ytimgHostsStatus: { ok: true, active: false, ip: null, domains: [] },
    ytimgProbe: null,
    ytimgBusy: false,
    reportNotice: null,
    listsInclude: '',
    listsExclude: '',
    listsStatus: null,
    error: null,
    pendingAction: null,
  };

  const pageRoot = document.getElementById('page-root');
  const navList = document.getElementById('nav-list');
  const navPill = document.getElementById('nav-pill');
  const modeBadge = document.getElementById('mode-badge');
  const modeBadgeText = document.getElementById('mode-badge-text');
  const compactToggleBtn = document.getElementById('compact-toggle-btn');
  const adminBanner = document.getElementById('admin-banner');
  const adminRelaunchBtn = document.getElementById('admin-relaunch-btn');
  const conflictBanner = document.getElementById('conflict-banner');
  const conflictBannerText = document.getElementById('conflict-banner-text');
  const conflictRecheckBtn = document.getElementById('conflict-recheck-btn');
  const conflictOpenDiagBtn = document.getElementById('conflict-open-diag-btn');
  const conflictDismissBtn = document.getElementById('conflict-dismiss-btn');
  const errorBanner = document.getElementById('error-banner');
  const errorBannerText = document.getElementById('error-banner-text');
  const errorBannerClose = document.getElementById('error-banner-close');
  const confirmModal = document.getElementById('confirm-modal');
  const confirmTitle = document.getElementById('confirm-title');
  const confirmDesc = document.getElementById('confirm-desc');
  const confirmCancel = document.getElementById('confirm-cancel');
  const confirmOk = document.getElementById('confirm-ok');
  const cmdTriggerBtn = document.getElementById('cmd-trigger-btn');
  const paletteModal = document.getElementById('palette-modal');
  const paletteInput = document.getElementById('palette-input');
  const paletteList = document.getElementById('palette-list');
  const argsModal = document.getElementById('args-modal');
  const argsTitle = document.getElementById('args-title');
  const argsCode = document.getElementById('args-code');
  const argsCopy = document.getElementById('args-copy');
  const argsClose = document.getElementById('args-close');
  const toastStack = document.getElementById('toast-stack');
  const sakuraCanvas = document.getElementById('sakura-canvas');

  let uptimeTimer = null;
  let lastPageRendered = null;
  let audioCtx = null;
  let paletteIndex = 0;
  let paletteItems = [];

  const systemThemeQuery = window.matchMedia('(prefers-color-scheme: light)');
  systemThemeQuery.addEventListener('change', () => {
    if (state.theme === 'system') applyThemeAndAccent();
  });

  function playCue(kind) {
    if (!state.soundEnabled) return;
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return;
    try {
      if (!audioCtx) audioCtx = new AudioCtor();
      if (audioCtx.state === 'suspended') {
        void audioCtx.resume();
      }
      const now = audioCtx.currentTime;
      // Japanese Yo pentatonic scale (D5, E5, G5, A5, D6) with gentle koto-like decay
      const playNote = (freq, start, dur, gainPeak = 0.04, type = 'triangle') => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(gainPeak, start + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(start);
        osc.stop(start + dur + 0.02);
      };

      if (kind === 'start') {
        playNote(587.33, now, 0.16, 0.038);
        playNote(783.99, now + 0.075, 0.2, 0.042);
        playNote(1174.66, now + 0.15, 0.28, 0.032, 'sine');
      } else if (kind === 'stop') {
        playNote(783.99, now, 0.14, 0.036);
        playNote(587.33, now + 0.07, 0.22, 0.032);
      } else if (kind === 'done') {
        playNote(587.33, now, 0.15, 0.034);
        playNote(659.25, now + 0.07, 0.15, 0.034);
        playNote(880.0, now + 0.14, 0.26, 0.038);
      } else if (kind === 'error') {
        playNote(293.66, now, 0.15, 0.03, 'sine');
      }
    } catch {
      // Ignore audio errors
    }
  }

  // Canvas 2D Hanafubuki (3-layer parallax 3D-tumbling sakura petals) engine
  class SakuraField {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas ? canvas.getContext('2d') : null;
      this.petals = [];
      this.raf = null;
      this.lastTs = 0;
      this.width = 0;
      this.height = 0;
      this.dpr = 1;
      this.breeze = 0;
      this.breezeTarget = 0;
      this.lastPointerX = null;
      if (this.canvas) {
        this.resize();
        window.addEventListener('resize', () => this.resize());
        window.addEventListener(
          'pointermove',
          (e) => {
            if (this.lastPointerX !== null) {
              const delta = e.clientX - this.lastPointerX;
              this.breezeTarget = Math.max(-1.6, Math.min(1.6, this.breezeTarget + delta * 0.015));
            }
            this.lastPointerX = e.clientX;
          },
          { passive: true }
        );
        document.addEventListener('visibilitychange', () => this.sync());
      }
    }

    resize() {
      if (!this.canvas || !this.ctx) return;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.width = window.innerWidth;
      this.height = window.innerHeight;
      this.canvas.width = Math.max(1, Math.floor(this.width * this.dpr));
      this.canvas.height = Math.max(1, Math.floor(this.height * this.dpr));
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }

    makePetal(fromTop = false, custom = null) {
      const w = this.width || 1100;
      const h = this.height || 760;
      // Depth layers: 0 = far, 1 = mid, 2 = near
      const layerRoll = Math.random();
      const layer =
        custom && Number.isInteger(custom.layer)
          ? custom.layer
          : layerRoll < 0.34
          ? 0
          : layerRoll < 0.78
          ? 1
          : 2;
      const depthScale = layer === 0 ? 0.68 : layer === 1 ? 1.0 : 1.38;
      const baseSize = 5.4 + Math.random() * 4.4;
      const spawnFromBranch = fromTop && Math.random() < 0.45;
      const startX = custom
        ? custom.x
        : spawnFromBranch
        ? w * (0.48 + Math.random() * 0.56)
        : Math.random() * (w + 180) - 40;
      const startY = custom
        ? custom.y
        : fromTop
        ? spawnFromBranch
          ? 24 + Math.random() * 140
          : -16 - Math.random() * 45
        : Math.random() * h;

      return {
        layer,
        depthScale,
        x: startX,
        y: startY,
        vx: custom ? custom.vx : (-0.34 - Math.random() * 0.46) * (0.72 + depthScale * 0.28),
        vy: custom ? custom.vy : (0.44 + Math.random() * 0.56) * (0.7 + depthScale * 0.32),
        size: (custom && custom.size) || baseSize * depthScale,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * (0.026 + layer * 0.008),
        flipPhase: Math.random() * Math.PI * 2,
        vFlip: 0.024 + Math.random() * 0.032,
        tiltPhase: Math.random() * Math.PI * 2,
        vTilt: 0.016 + Math.random() * 0.022,
        alpha: layer === 0 ? 0.24 + Math.random() * 0.16 : layer === 1 ? 0.42 + Math.random() * 0.24 : 0.58 + Math.random() * 0.24,
        ttl: custom ? custom.ttl : Infinity,
      };
    }

    burst(x = null, y = null) {
      if (!state.sakuraPetals || state.reducedMotion || document.hidden) return;
      let cx = x;
      let cy = y;
      if (cx === null || cy === null) {
        const orb = document.querySelector('.enso-orb');
        if (orb) {
          const rect = orb.getBoundingClientRect();
          cx = rect.left + rect.width * 0.5;
          cy = rect.top + rect.height * 0.5;
        } else {
          cx = (this.width || 1000) * 0.24;
          cy = (this.height || 720) * 0.28;
        }
      }
      for (let i = 0; i < 26; i += 1) {
        const spiral = (Math.PI * 2 * i) / 26 + Math.random() * 0.24;
        const speed = 1.15 + (i % 3) * 0.55 + Math.random() * 1.4;
        this.petals.push(
          this.makePetal(false, {
            layer: i % 3 === 0 ? 2 : 1,
            x: cx + Math.cos(spiral) * 6,
            y: cy + Math.sin(spiral) * 6,
            vx: Math.cos(spiral) * speed - 0.32,
            vy: Math.sin(spiral) * speed * 0.68 + 0.28,
            size: 7 + Math.random() * 5.5,
            ttl: 190,
          })
        );
      }
      this.sync();
    }

    targetCount() {
      if (state.compactMode) return 12;
      if (state.status === 'testing') return 32;
      if (state.status === 'active') return 28;
      return 20;
    }

    sync() {
      if (!this.canvas || !this.ctx) return;
      const enabled = Boolean(state.sakuraPetals && !state.reducedMotion && !document.hidden);
      if (!enabled) {
        if (this.raf) {
          cancelAnimationFrame(this.raf);
          this.raf = null;
        }
        this.ctx.clearRect(0, 0, this.width, this.height);
        return;
      }
      const target = this.targetCount();
      while (this.petals.length < target) {
        this.petals.push(this.makePetal(false));
      }
      if (!this.raf) {
        this.lastTs = performance.now();
        this.raf = requestAnimationFrame((ts) => this.tick(ts));
      }
    }

    drawPetal(ctx, p, isLight) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      const cosFlip = Math.cos(p.flipPhase);
      const scaleY = 0.28 + 0.72 * Math.abs(cosFlip);
      const tiltSkew = Math.sin(p.tiltPhase) * 0.22;
      ctx.transform(1, tiltSkew, 0, scaleY, 0, 0);

      const s = p.size;
      ctx.beginPath();
      ctx.moveTo(0, s * 0.78);
      ctx.bezierCurveTo(-s * 0.86, s * 0.28, -s * 0.8, -s * 0.62, -s * 0.2, -s * 0.9);
      ctx.lineTo(0, -s * 0.62);
      ctx.lineTo(s * 0.22, -s * 0.88);
      ctx.bezierCurveTo(s * 0.82, -s * 0.58, s * 0.84, s * 0.28, 0, s * 0.78);
      ctx.closePath();

      const fade = Number.isFinite(p.ttl) ? Math.min(1, p.ttl / 45) : 1;
      const baseAlpha = (isLight ? p.alpha * 0.84 : p.alpha) * fade;
      const grad = ctx.createLinearGradient(0, -s, 0, s * 0.8);
      if (cosFlip >= 0) {
        grad.addColorStop(0, `rgba(255, 240, 246, ${baseAlpha})`);
        grad.addColorStop(0.5, `rgba(249, 180, 203, ${baseAlpha * 0.95})`);
        grad.addColorStop(1, `rgba(224, 98, 143, ${baseAlpha * 0.88})`);
      } else {
        // Underside of curled petal reflects cooler mist light
        grad.addColorStop(0, `rgba(255, 224, 236, ${baseAlpha * 0.9})`);
        grad.addColorStop(1, `rgba(232, 134, 168, ${baseAlpha * 0.82})`);
      }
      ctx.fillStyle = grad;
      ctx.fill();

      // Delicate rose vein on mid & near petals
      if (p.layer > 0 && baseAlpha > 0.18) {
        ctx.beginPath();
        ctx.moveTo(0, s * 0.62);
        ctx.quadraticCurveTo(-s * 0.08, 0, -s * 0.04, -s * 0.5);
        ctx.strokeStyle = `rgba(212, 77, 127, ${baseAlpha * 0.34})`;
        ctx.lineWidth = 0.7;
        ctx.stroke();
      }
      ctx.restore();
    }

    tick(ts) {
      const dt = Math.min((ts - this.lastTs) / 16.67, 2.5);
      this.lastTs = ts;
      const ctx = this.ctx;
      if (!ctx || !state.sakuraPetals || state.reducedMotion || document.hidden) {
        this.raf = null;
        return;
      }

      ctx.clearRect(0, 0, this.width, this.height);
      const isLight = document.body.dataset.theme === 'light';
      const windSpeed = state.status === 'testing' ? 1.42 : state.status === 'active' ? 1.12 : 0.86;
      const target = this.targetCount();

      this.breeze += (this.breezeTarget - this.breeze) * 0.08;
      this.breezeTarget *= 0.95;

      for (let i = this.petals.length - 1; i >= 0; i -= 1) {
        const p = this.petals[i];
        p.flipPhase += p.vFlip * dt;
        p.tiltPhase += p.vTilt * dt;
        const swayX = Math.sin(p.tiltPhase) * (0.44 * p.depthScale);
        p.x += (p.vx * windSpeed + swayX + this.breeze * p.depthScale * 0.65) * dt;
        p.y += (p.vy * windSpeed + Math.cos(p.flipPhase) * 0.08) * dt;
        p.rot += p.vRot * dt;

        if (Number.isFinite(p.ttl)) {
          p.ttl -= dt;
          if (p.ttl <= 0) {
            this.petals.splice(i, 1);
            continue;
          }
        }

        if (p.y > this.height + 28 || p.x < -110 || p.x > this.width + 110) {
          if (this.petals.length > target) {
            this.petals.splice(i, 1);
            continue;
          }
          Object.assign(p, this.makePetal(true));
        }
      }

      // Painter's order: draw far -> mid -> near for true parallax depth
      for (let layer = 0; layer <= 2; layer += 1) {
        for (let i = 0; i < this.petals.length; i += 1) {
          if (this.petals[i].layer === layer) {
            this.drawPetal(ctx, this.petals[i], isLight);
          }
        }
      }

      this.raf = requestAnimationFrame((nextTs) => this.tick(nextTs));
    }
  }

  const sakuraField = new SakuraField(sakuraCanvas);

  function showToast(message, tone = 'ok') {
    if (!toastStack) return;
    const node = el('div', { className: `toast${tone === 'warn' ? ' warn' : ''}` }, message);
    toastStack.appendChild(node);
    while (toastStack.children.length > 4) {
      toastStack.removeChild(toastStack.firstChild);
    }
    setTimeout(() => {
      node.classList.add('leaving');
      setTimeout(() => node.remove(), 220);
    }, 2800);
  }

  function applyThemeAndAccent() {
    const resolvedTheme =
      state.theme === 'system' ? (systemThemeQuery.matches ? 'light' : 'dark') : state.theme;
    document.body.dataset.theme = resolvedTheme;
    document.body.dataset.accent = LEGACY_ACCENT_MAP[state.accent] || state.accent || 'sakura';
    document.body.dataset.font = state.fontStyle || 'editorial';
    document.body.classList.toggle('compact-mode', Boolean(state.compactMode));
    if (compactToggleBtn) {
      compactToggleBtn.classList.toggle('active', Boolean(state.compactMode));
    }
    sakuraField.sync();
  }

  class Spring {
    constructor(initial = 0, response = 0.28) {
      this.value = initial;
      this.target = initial;
      this.velocity = 0;
      this.response = response;
      this.raf = null;
      this.lastTs = null;
      this.onUpdate = null;
    }

    setTarget(next, immediate = false) {
      this.target = next;
      if (immediate || state.reducedMotion) {
        this.cancel();
        this.value = next;
        this.velocity = 0;
        if (this.onUpdate) this.onUpdate(this.value);
        return;
      }
      if (!this.raf) {
        this.lastTs = performance.now();
        this.raf = requestAnimationFrame((ts) => this.step(ts));
      }
    }

    cancel() {
      if (this.raf) {
        cancelAnimationFrame(this.raf);
        this.raf = null;
      }
    }

    step(ts) {
      const dt = Math.min((ts - (this.lastTs || ts)) / 1000, 0.05);
      this.lastTs = ts;
      const omega = (2 * Math.PI) / this.response;
      const diff = this.value - this.target;
      const exp = Math.exp(-omega * dt);
      const newVal = this.target + (diff + (this.velocity + omega * diff) * dt) * exp;
      const newVel = (this.velocity - omega * (this.velocity + omega * diff) * dt) * exp;
      this.value = newVal;
      this.velocity = newVel;

      if (this.onUpdate) this.onUpdate(this.value);

      if (Math.abs(this.value - this.target) < 0.2 && Math.abs(this.velocity) < 0.5) {
        this.value = this.target;
        this.velocity = 0;
        this.raf = null;
        if (this.onUpdate) this.onUpdate(this.value);
      } else {
        this.raf = requestAnimationFrame((nextTs) => this.step(nextTs));
      }
    }
  }

  const pillSpring = new Spring(0, 0.28);
  pillSpring.onUpdate = (y) => {
    navPill.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0)`;
  };

  function syncNavPill(immediate = false) {
    if (state.compactMode) return;
    const buttons = navList.querySelectorAll('.nav-item');
    let activeBtn = null;
    buttons.forEach((btn) => {
      const isCurrent = btn.dataset.page === state.page;
      btn.classList.toggle('active', isCurrent);
      if (isCurrent) activeBtn = btn;
    });
    if (!activeBtn) return;
    navPill.style.opacity = '1';
    navPill.style.height = `${activeBtn.offsetHeight}px`;
    pillSpring.setTarget(activeBtn.offsetTop, immediate);
  }

  function el(tag, attrs = null, ...children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === null || v === undefined || v === false) continue;
        if (k === 'className') node.className = v;
        else if (k === 'style') {
          if (typeof v === 'object' && v !== null) {
            Object.assign(node.style, v);
          } else if (typeof v === 'string') {
            for (const decl of v.split(';')) {
              const colonIdx = decl.indexOf(':');
              if (colonIdx === -1) continue;
              const prop = decl.slice(0, colonIdx).trim();
              const val = decl.slice(colonIdx + 1).trim();
              if (prop) node.style.setProperty(prop, val);
            }
          }
        } else if (k === 'dataset') {
          for (const [dk, dv] of Object.entries(v)) node.dataset[dk] = dv;
        } else if (k.startsWith('on') && typeof v === 'function') {
          node.addEventListener(k.slice(2).toLowerCase(), v);
        } else if (k === 'disabled') {
          node.disabled = Boolean(v);
        } else if (k === 'value') {
          node.value = v;
        } else {
          node.setAttribute(k, String(v));
        }
      }
    }
    for (const child of children.flat()) {
      if (child === null || child === undefined || child === false) continue;
      if (typeof child === 'string' || typeof child === 'number') {
        node.appendChild(document.createTextNode(String(child)));
      } else {
        node.appendChild(child);
      }
    }
    return node;
  }

  function svgEl(pathNodes, viewBox = '0 0 20 20', width = '16', height = '16') {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', viewBox);
    svg.setAttribute('width', width);
    svg.setAttribute('height', height);
    svg.setAttribute('fill', 'none');
    svg.setAttribute('aria-hidden', 'true');
    for (const spec of pathNodes) {
      const child = document.createElementNS('http://www.w3.org/2000/svg', spec.tag || 'path');
      for (const [k, v] of Object.entries(spec)) {
        if (k !== 'tag') child.setAttribute(k, v);
      }
      svg.appendChild(child);
    }
    return svg;
  }

  function profileIcon(id) {
    if (id === 'all') {
      return svgEl([
        { tag: 'circle', cx: '10', cy: '10', r: '6.5', stroke: 'currentColor', 'stroke-width': '1.6' },
        {
          d: 'M3.8 10h12.4M10 3.5c2 2.2 2 10.8 0 13M10 3.5c-2 2.2-2 10.8 0 13',
          stroke: 'currentColor',
          'stroke-width': '1.4',
        },
      ]);
    }
    if (id === 'games') {
      return svgEl([
        {
          d: 'M5.5 7.5h9a3 3 0 0 1 2.9 3.7l-.7 2.8a1.8 1.8 0 0 1-3 .8L12 13H8l-1.7 1.8a1.8 1.8 0 0 1-3-.8l-.7-2.8A3 3 0 0 1 5.5 7.5Z',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linejoin': 'round',
        },
        {
          d: 'M6.5 10.2h2.2M7.6 9.1v2.2',
          stroke: 'currentColor',
          'stroke-width': '1.5',
          'stroke-linecap': 'round',
        },
        { tag: 'circle', cx: '13.2', cy: '10.2', r: '0.9', fill: 'currentColor' },
      ]);
    }
    if (id === 'video') {
      return svgEl([
        {
          tag: 'rect',
          x: '3',
          y: '4.8',
          width: '14',
          height: '10.4',
          rx: '2.5',
          stroke: 'currentColor',
          'stroke-width': '1.6',
        },
        { d: 'M8.7 8.1l4.2 1.9-4.2 1.9V8.1Z', fill: 'currentColor' },
      ]);
    }
    return svgEl([
      {
        d: 'M4.2 5.2h11.6a1.5 1.5 0 0 1 1.5 1.5v6.2a1.5 1.5 0 0 1-1.5 1.5H8.5l-3.6 2.5v-2.5H4.2a1.5 1.5 0 0 1-1.5-1.5V6.7a1.5 1.5 0 0 1 1.5-1.5Z',
        stroke: 'currentColor',
        'stroke-width': '1.6',
        'stroke-linejoin': 'round',
      },
    ]);
  }

  function buildSparkline(samples) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 120 26');
    svg.setAttribute('class', 'sparkline-svg');
    svg.setAttribute('aria-hidden', 'true');

    if (!samples || samples.length < 2) {
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', '0');
      line.setAttribute('y1', '14');
      line.setAttribute('x2', '120');
      line.setAttribute('y2', '14');
      line.setAttribute('stroke', 'var(--accent-border)');
      line.setAttribute('stroke-width', '1.5');
      svg.appendChild(line);
      return svg;
    }

    const min = Math.min(...samples) - 1;
    const max = Math.max(...samples) + 1;
    const span = Math.max(2, max - min);
    const pts = samples.map((v, i) => {
      const x = (i / (samples.length - 1)) * 116 + 2;
      const y = 22 - ((v - min) / span) * 18;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });

    const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    poly.setAttribute('fill', 'none');
    poly.setAttribute('stroke', 'var(--mint)');
    poly.setAttribute('stroke-width', '1.8');
    poly.setAttribute('stroke-linecap', 'round');
    poly.setAttribute('stroke-linejoin', 'round');
    poly.setAttribute('points', pts.join(' '));
    svg.appendChild(poly);
    return svg;
  }

  function formatDuration(startedAt) {
    if (!startedAt) return '0:00';
    const sec = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function formatTime(iso) {
    try {
      const d = new Date(iso);
      return d.toLocaleTimeString('ru-RU', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      return '';
    }
  }

  function validateGameInputClient(raw) {
    const value = raw.trim();
    if (!value) {
      return { empty: true, valid: true, message: '' };
    }
    const ipv4Re =
      /^((25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(25[0-5]|2[0-4]\d|1?\d?\d):(\d{1,5})$/;
    const m4 = value.match(ipv4Re);
    if (m4) {
      const port = Number(m4[4]);
      const first = Number(value.split('.')[0]);
      if (
        port >= 1 &&
        port <= 65535 &&
        value.split(':')[0] !== '0.0.0.0' &&
        (first < 224 || first > 239)
      ) {
        return { empty: false, valid: true, message: `IPv4 · порт ${port}` };
      }
      return {
        empty: false,
        valid: false,
        message: 'Неподдерживаемый IP или порт (1–65535).',
      };
    }
    const m6 = value.match(/^\[([0-9a-fA-F:]+)\]:(\d{1,5})$/);
    if (m6) {
      const host = m6[1].toLowerCase();
      const port = Number(m6[2]);
      const allZero = host.split(':').filter(Boolean).every((g) => parseInt(g, 16) === 0);
      if (port >= 1 && port <= 65535 && host.includes(':') && !allZero && !host.startsWith('ff')) {
        return { empty: false, valid: true, message: `IPv6 · порт ${port}` };
      }
    }
    return {
      empty: false,
      valid: false,
      message: 'Нужен IP:порт, например 192.0.2.10:27015 (для IPv6: [адрес]:порт).',
    };
  }

  async function persistConfig(patch) {
    Object.assign(state, patch);
    const updated = await api.saveConfig(patch);
    if (updated && typeof updated.hotkeyRegistered === 'boolean') {
      state.hotkeyRegistered = updated.hotkeyRegistered;
    }
  }

  function getAvailableStrategies() {
    if (state.folderStatus && state.folderStatus.ok && state.strategies.length > 0) {
      return state.strategies;
    }
    return state.defaultStrategies;
  }

  function getFullModeCount() {
    return state.strategies.length || state.defaultStrategies.length;
  }

  function getProfileTitle(id) {
    return (state.profiles.find((p) => p.id === id) || {}).title || id;
  }

  function isBusy() {
    return state.status !== 'off';
  }

  function invalidateSearch() {
    state.trials = [];
    state.suggested = null;
    state.error = null;
  }

  function expectedLabels() {
    const hasGame = Boolean(state.game.trim());
    if (state.profile === 'all') {
      return hasGame
        ? ['YouTube · HTTPS', 'Discord · HTTPS', 'Игра · TCP']
        : ['YouTube · HTTPS', 'Discord · HTTPS'];
    }
    if (state.profile === 'games') return ['Игра · TCP'];
    if (state.profile === 'video') return ['YouTube · HTTPS'];
    return ['Discord · HTTPS'];
  }

  function setPage(nextPage) {
    if (state.page === nextPage) return;
    state.page = nextPage;
    syncNavPill(false);
    render();
  }

  function requestAction(action) {
    state.pendingAction = action;
    const conflictNote =
      state.conflicts && state.conflicts.hasConflicts && state.conflicts.summary
        ? ` Внимание: активны туннели или конфликты (${state.conflicts.summary}).`
        : '';
    if (action.type === 'test') {
      confirmTitle.textContent = 'Начать автоподбор?';
      confirmDesc.textContent =
        `Во время проверки Wakizashi временно запустит несколько стратегий. Подключение может прерываться. Рекомендация не применяется автоматически.${conflictNote}`;
    } else {
      confirmTitle.textContent = 'Запустить Wakizashi?';
      confirmDesc.textContent = `Профиль «${getProfileTitle(state.profile)}» · ${action.strategy}. Запуск затронет подходящий сетевой трафик до остановки.${conflictNote}`;
    }
    document.body.classList.add('modal-open');
    confirmModal.classList.remove('hidden');
  }

  function closeModal() {
    state.pendingAction = null;
    document.body.classList.remove('modal-open');
    confirmModal.classList.add('hidden');
  }

  async function executeAction(action) {
    const gameCheck = validateGameInputClient(state.game);
    if ((state.profile === 'games' || state.profile === 'all') && !gameCheck.valid) {
      state.error = gameCheck.message;
      render();
      return;
    }
    if (!state.folder.trim()) {
      state.error = 'Скачайте или укажите папку пакета стратегий Flowseal в настройках.';
      if (state.compactMode) await toggleCompactMode(false);
      setPage('settings');
      return;
    }
    if (state.profile === 'games' && !state.game.trim()) {
      state.error = 'Укажите IP и порт игрового сервера.';
      if (state.compactMode) await toggleCompactMode(false);
      setPage('profiles');
      return;
    }

    state.error = null;
    const payload = {
      folder: state.folder.trim(),
      profile: state.profile,
      game: state.game.trim(),
      autotestMode: state.autotestMode,
      youtubeWsMode: state.youtubeWsMode || 'ws-disorder',
      autoRestart: state.autoRestart,
      netWatchdog: state.netWatchdog,
    };

    if (action.type === 'test') {
      state.trials = [];
      state.suggested = null;
      state.status = 'testing';
      if (action.onlyStrategy) {
        payload.onlyStrategy = action.onlyStrategy;
      }
      state.progress = {
        index: 0,
        total: action.onlyStrategy ? 2 : state.strategies.length + 1,
        strategy: 'Без Zapret',
      };
      render();
      const res = await api.autotest(payload);
      if (res && !res.ok) {
        state.status = 'off';
        state.progress = null;
        state.error = res.error;
        playCue('error');
        render();
      }
    } else {
      state.activeStrategy = action.strategy;
      state.status = 'starting';
      state.metrics = null;
      state.metricsHistory = [];
      state.restarts = 0;
      render();
      const res = await api.start({ ...payload, strategy: action.strategy });
      if (res && !res.ok) {
        state.status = 'off';
        state.error = res.error;
        playCue('error');
        render();
      }
    }
  }

  async function stopAction() {
    if (state.status === 'stopping' || state.status === 'off') return;
    state.status = 'stopping';
    render();
    await api.stop();
  }

  async function toggleCompactMode(nextVal) {
    const target = typeof nextVal === 'boolean' ? nextVal : !state.compactMode;
    state.compactMode = target;
    applyThemeAndAccent();
    await api.setCompact(target);
    render();
    if (!target) {
      requestAnimationFrame(() => syncNavPill(true));
    }
  }

  function buildProfileCard(p) {
    const selected = state.profile === p.id;
    const card = el(
      'button',
      {
        type: 'button',
        className: `profile-card tactile${selected ? ' selected' : ''}`,
        disabled: isBusy(),
        onClick: () => {
          if (state.profile === p.id) return;
          void persistConfig({ profile: p.id });
          invalidateSearch();
          if (p.id === 'games' && !state.game.trim() && !state.compactMode) {
            setPage('profiles');
          } else {
            render();
          }
        },
      },
      el(
        'div',
        { className: 'profile-card-head' },
        el('div', { className: 'profile-icon' }, profileIcon(p.id)),
        el('span', { className: 'profile-check' }, selected ? '✓' : '')
      ),
      el('div', { className: 'profile-title' }, p.title),
      el('div', { className: 'profile-sub' }, p.subtitle)
    );

    card.addEventListener('pointermove', (e) => {
      const rect = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${e.clientX - rect.left}px`);
      card.style.setProperty('--my', `${e.clientY - rect.top}px`);
    });

    return card;
  }

  function buildStatusOrb() {
    const running = state.status === 'active';
    const orbClass = `status-orb enso-orb${
      running
        ? ' is-active'
        : state.status === 'testing' || state.status === 'restarting'
        ? ' is-testing'
        : state.status === 'starting' || state.status === 'stopping'
        ? ' is-starting'
        : ''
    }`;
    // Sculpted tapered calligraphy Sumi-e Ensō brush stroke + subtle dry-brush droplet
    const ringSvg = svgEl(
      [
        {
          d: 'M30 4.2 C44.5 4.2 55.6 15.3 55.8 29.8 C56.0 44.6 44.3 55.8 29.5 55.6 C14.6 55.4 4.2 44.2 4.6 29.6 C4.9 18.8 11.4 10.1 20.8 6.4 C22.1 5.9 23.0 7.6 21.8 8.6 C13.8 12.2 8.7 19.8 8.5 29.4 C8.3 41.6 17.5 51.4 29.8 51.6 C42.4 51.8 52.1 42.2 52.0 29.6 C51.9 16.9 42.2 7.2 29.8 6.8 C27.8 6.7 28.0 4.2 30 4.2 Z',
          class: 'enso-brush-path',
        },
        {
          tag: 'circle',
          cx: '25.2',
          cy: '5.9',
          r: '1.35',
          class: 'enso-brush-path',
        },
      ],
      '0 0 60 60',
      '60',
      '60'
    );
    ringSvg.setAttribute('class', 'enso-ring-svg');

    const notchedPetal =
      'M0 0 C -2.1 -2.4, -4.1 -5.8, -2.6 -8.8 C -1.5 -10.2, -0.6 -9.6, 0 -8.0 C 0.6 -9.6, 1.5 -10.2, 2.6 -8.8 C 4.1 -5.8, 2.1 -2.4, 0 0 Z';
    const blossomSvg = svgEl(
      [
        { d: notchedPetal, fill: 'currentColor', transform: 'translate(12 12) rotate(0)' },
        { d: notchedPetal, fill: 'currentColor', transform: 'translate(12 12) rotate(72)' },
        { d: notchedPetal, fill: 'currentColor', transform: 'translate(12 12) rotate(144)' },
        { d: notchedPetal, fill: 'currentColor', transform: 'translate(12 12) rotate(216)' },
        { d: notchedPetal, fill: 'currentColor', transform: 'translate(12 12) rotate(288)' },
        { tag: 'circle', cx: '12', cy: '12', r: '1.75', fill: '#f7d07a' },
      ],
      '0 0 24 24',
      '26',
      '26'
    );
    blossomSvg.setAttribute('class', 'enso-sakura');

    return el(
      'div',
      { className: orbClass },
      el('div', { className: 'enso-ripple' }),
      el('div', { className: 'enso-ripple enso-ripple-2' }),
      ringSvg,
      blossomSvg
    );
  }

  function buildCompactWidget() {
    const running = state.status === 'active';
    const paused = state.status === 'paused';
    const statusTextMap = {
      off: 'Остановлен',
      starting: 'Подготовка…',
      testing: 'Подбор…',
      active: 'Активен',
      paused: 'На паузе',
      restarting: 'Перезапуск…',
      stopping: 'Остановка…',
    };

    const targetStrategy = state.suggested || state.manual;
    const subText = running
      ? `${state.activeStrategy || '—'} · ${formatDuration(state.startedAt)}`
      : paused
      ? `Пауза · ${state.pausedReason || 'VPN'}`
      : `${getProfileTitle(state.profile)} · ${targetStrategy}`;

    return el(
      'div',
      { className: 'compact-widget' },
      el(
        'section',
        { className: 'card status-card' },
        el(
          'div',
          { className: 'status-identity' },
          buildStatusOrb(),
          el(
            'div',
            null,
            el('div', { className: 'eyebrow' }, 'СИСТЕМА'),
            el('div', { className: 'status-title' }, statusTextMap[state.status]),
            el('div', { className: 'status-meta', id: 'live-status-meta' }, subText)
          )
        ),
        running &&
          state.metrics &&
          el(
            'div',
            { className: 'telemetry-strip', id: 'telemetry-strip' },
            el(
              'span',
              { className: 'telemetry-chip' },
              'RAM: ',
              el(
                'strong',
                { id: 'telemetry-ram' },
                state.metrics.memoryMb !== null ? `${state.metrics.memoryMb} МБ` : '—'
              )
            ),
            el('div', { id: 'telemetry-sparkline-slot' }, buildSparkline(state.metricsHistory))
          ),
        el('div', { className: 'status-divider' }),
        el(
          'div',
          { className: 'status-actions' },
          state.status === 'off'
            ? [
                el(
                  'button',
                  {
                    type: 'button',
                    className: 'btn btn-primary tactile',
                    style: { flex: '1' },
                    onClick: () => requestAction({ type: 'launch', strategy: targetStrategy }),
                  },
                  'Запустить'
                ),
                el(
                  'button',
                  {
                    type: 'button',
                    className: 'btn btn-secondary tactile',
                    onClick: () => requestAction({ type: 'test' }),
                  },
                  'Подбор'
                ),
              ]
            : paused
            ? [
                el(
                  'button',
                  {
                    type: 'button',
                    className: 'btn btn-primary tactile',
                    style: { flex: '1' },
                    onClick: () => void api.resume(),
                  },
                  'Возобновить'
                ),
                el(
                  'button',
                  {
                    type: 'button',
                    className: 'btn btn-secondary tactile',
                    onClick: stopAction,
                  },
                  'Остановить'
                ),
              ]
            : el(
                'button',
                {
                  type: 'button',
                  className: `btn ${running ? 'btn-stop' : 'btn-secondary'} tactile`,
                  style: { flex: '1' },
                  disabled: state.status === 'stopping',
                  onClick: stopAction,
                },
                running ? 'Остановить' : 'Отменить'
              )
        )
      ),
      el(
        'div',
        { className: 'compact-profiles' },
        state.profiles.map((p) => buildProfileCard(p))
      ),
      el(
        'button',
        {
          type: 'button',
          className: 'btn btn-ghost tactile',
          onClick: () => toggleCompactMode(false),
        },
        'Полное окно →'
      )
    );
  }

  async function runQuickCheck() {
    if (state.quickBusy || state.status === 'testing') return;
    state.quickBusy = true;
    render();
    try {
      const res = await api.quickCheck({
        profile: state.profile,
        game: state.game,
        strategy: state.activeStrategy || state.manual,
      });
      if (res && res.ok) {
        state.quickCheck = res;
        showToast('Быстрая проверка обхода завершена');
      } else if (res && res.error) {
        showToast(res.error, 'warn');
      }
    } finally {
      state.quickBusy = false;
      render();
    }
  }

  function buildHome() {
    const running = state.status === 'active';
    const paused = state.status === 'paused';
    const statusTextMap = {
      off: 'Остановлен',
      starting: 'Подготовка…',
      testing: 'Идёт проверка',
      active: 'Активен',
      paused: 'На паузе',
      restarting: 'Перезапуск…',
      stopping: 'Остановка…',
    };

    const hasValidBundle = Boolean(state.folderStatus && state.folderStatus.ok);
    const engineLabel = hasValidBundle
      ? `Flowseal ${state.folderStatus.version} (${state.folderStatus.executable})`
      : 'Пакет не выбран';

    let subtitleText = `Профиль: ${getProfileTitle(state.profile)} · ${engineLabel}`;
    if (running) {
      const pidPart = state.pid > 0 ? ` · PID ${state.pid}` : '';
      subtitleText = `${getProfileTitle(state.profile)} · ${
        state.activeStrategy || '—'
      } · ${formatDuration(state.startedAt)}${pidPart}`;
    } else if (paused) {
      subtitleText = `Пауза (активен VPN: ${state.pausedReason || 'туннель'}) · ${
        state.activeStrategy || state.manual
      }`;
    } else if (state.status === 'testing' && state.progress) {
      subtitleText = `Проверка: ${state.progress.strategy} (${state.progress.index + 1} из ${
        state.progress.total
      })`;
    }

    const actions = [];
    if (state.status === 'off') {
      const targetStrategy = state.suggested || state.manual;
      actions.push(
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-primary tactile',
            onClick: () => requestAction({ type: 'launch', strategy: targetStrategy }),
          },
          state.suggested ? 'Запустить рекомендованную' : 'Запустить'
        ),
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-secondary tactile',
            onClick: () => requestAction({ type: 'test' }),
          },
          'Автоподбор'
        ),
        el(
          'div',
          { className: 'segmented', role: 'group', 'aria-label': 'Режим автоподбора' },
          el(
            'button',
            {
              type: 'button',
              className: `seg-btn${state.autotestMode === 'fast' ? ' active' : ''}`,
              onClick: () => {
                void persistConfig({ autotestMode: 'fast' });
                render();
              },
            },
            'Быстрый (4)'
          ),
          el(
            'button',
            {
              type: 'button',
              className: `seg-btn${state.autotestMode === 'full' ? ' active' : ''}`,
              onClick: () => {
                void persistConfig({ autotestMode: 'full' });
                render();
              },
            },
            `Полный (${getFullModeCount()})`
          )
        )
      );
    } else if (paused) {
      actions.push(
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-primary tactile',
            onClick: () => void api.resume(),
          },
          'Возобновить'
        ),
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-secondary tactile',
            onClick: stopAction,
          },
          'Остановить'
        )
      );
    } else {
      if (running) {
        actions.push(
          el(
            'button',
            {
              type: 'button',
              className: 'btn btn-secondary tactile',
              onClick: () => void api.restart(),
            },
            'Переподключить'
          )
        );
      }
      actions.push(
        el(
          'button',
          {
            type: 'button',
            className: `btn ${running ? 'btn-stop' : 'btn-secondary'} tactile`,
            disabled: state.status === 'stopping',
            onClick: stopAction,
          },
          running ? 'Остановить' : 'Отменить'
        )
      );
    }

    const telemetryStrip =
      running && state.metrics
        ? el(
            'div',
            { className: 'telemetry-strip', id: 'telemetry-strip' },
            el(
              'div',
              { className: 'telemetry-metrics' },
              el(
                'span',
                { className: 'telemetry-chip' },
                'Память: ',
                el(
                  'strong',
                  { id: 'telemetry-ram' },
                  state.metrics.memoryMb !== null ? `${state.metrics.memoryMb} МБ` : '—'
                )
              ),
              el(
                'span',
                {
                  className: 'telemetry-chip',
                  id: 'telemetry-cpu-wrap',
                  style: { display: state.metrics.cpuPercent !== null ? '' : 'none' },
                },
                'CPU: ',
                el(
                  'strong',
                  { id: 'telemetry-cpu' },
                  state.metrics.cpuPercent !== null ? `${state.metrics.cpuPercent}%` : ''
                )
              ),
              el(
                'span',
                {
                  className: 'badge badge-warn',
                  id: 'telemetry-restarts',
                  style: { display: state.restarts > 0 ? '' : 'none' },
                },
                `Перезапусков: ${state.restarts}`
              )
            ),
            el('div', { id: 'telemetry-sparkline-slot' }, buildSparkline(state.metricsHistory))
          )
        : null;

    const statusCard = el(
      'section',
      { className: 'card status-card' },
      el(
        'div',
        { className: 'status-top' },
        el(
          'div',
          { className: 'status-identity' },
          buildStatusOrb(),
          el(
            'div',
            null,
            el('div', { className: 'eyebrow' }, 'СОСТОЯНИЕ ОБХОДА'),
            el('h2', { className: 'status-title' }, statusTextMap[state.status]),
            el('div', { className: 'status-meta', id: 'live-status-meta' }, subtitleText)
          )
        )
      ),
      telemetryStrip,
      el('div', { className: 'status-divider' }),
      el(
        'div',
        { className: 'status-actions' },
        actions,
        el(
          'span',
          { className: 'status-hints' },
          hasValidBundle
            ? `${state.folderStatus.executable} · системный трафик`
            : 'Требуется пакет Flowseal'
        )
      ),
      !hasValidBundle &&
        el(
          'div',
          { className: 'setup-cta-row' },
          el(
            'button',
            {
              type: 'button',
              className: 'btn btn-secondary tactile',
              disabled: isBusy(),
              onClick: () => {
                setPage('settings');
                void handleDownloadRelease('2.0.0');
              },
            },
            'Скачать Flowseal 2.0.0'
          ),
          el(
            'button',
            {
              type: 'button',
              className: 'btn btn-ghost tactile',
              disabled: isBusy(),
              onClick: () => {
                setPage('settings');
                void handleDownloadRelease('1.10.4');
              },
            },
            'Старые стратегии (1.10.4)'
          )
        )
    );

    const profileSection = el(
      'section',
      null,
      el('h3', { className: 'section-heading' }, 'Режим работы'),
      el('p', { className: 'section-desc' }, 'Выберите назначение или запустите автоподбор'),
      el(
        'div',
        { className: 'profile-grid' },
        state.profiles.map((p) => buildProfileCard(p))
      )
    );

    const labels = expectedLabels();
    const referenceTrial =
      state.quickCheck && Array.isArray(state.quickCheck.checks)
        ? state.quickCheck
        : (state.suggested && state.trials.find((t) => t.strategy === state.suggested)) ||
          state.trials[state.trials.length - 1] ||
          null;

    const targetRows = labels.map((label) => {
      const check = referenceTrial ? referenceTrial.checks.find((c) => c.label === label) : null;
      let dotClass = 'target-dot';
      let statClass = 'target-stat';
      let statText = 'не проверен';
      if (check) {
        if (check.passes === 2) {
          dotClass += ' ok';
          statClass += ' ok';
          const baseStat = check.latencyMs !== null ? `${check.latencyMs} мс` : 'стабильно';
          statText =
            check.extra && !check.extra.ok ? `${baseStat} · без превью` : baseStat;
        } else {
          dotClass += ' warn';
          statClass += ' warn';
          statText = `${check.passes}/2`;
        }
      }
      return el(
        'div',
        { className: 'target-row' },
        el(
          'div',
          { className: 'target-left' },
          el('span', { className: dotClass }),
          el('span', { className: 'target-name' }, label)
        ),
        el('span', { className: statClass }, statText)
      );
    });

    const summaryExtras = [];
    if (state.status === 'testing' && state.progress) {
      const pct = Math.round(((state.progress.index + 0.3) / state.progress.total) * 100);
      summaryExtras.push(
        el(
          'div',
          { className: 'progress-wrap' },
          el(
            'div',
            { className: 'progress-track' },
            el('div', { className: 'progress-fill', style: { width: `${Math.min(100, pct)}%` } })
          ),
          el(
            'div',
            { className: 'progress-caption' },
            `${state.progress.strategy} · этап ${state.progress.index + 1} из ${state.progress.total}`
          )
        )
      );
    } else if (state.suggested) {
      summaryExtras.push(
        el('div', { className: 'eyebrow' }, 'Рекомендованная стратегия'),
        el('div', { className: 'strategy-highlight is-mint' }, state.suggested),
        el(
          'p',
          { className: 'hint' },
          running && state.activeStrategy === state.suggested
            ? 'Рекомендованная стратегия запущена.'
            : 'Автоподбор не применяет рекомендацию сам.'
        )
      );
    } else if (running && state.activeStrategy) {
      summaryExtras.push(
        el('div', { className: 'eyebrow' }, 'Активная стратегия'),
        el('div', { className: 'strategy-highlight is-mint' }, state.activeStrategy)
      );
    } else if (state.trials.length === 0) {
      summaryExtras.push(
        el('div', { className: 'eyebrow' }, 'Стратегия'),
        el('div', { className: 'strategy-highlight' }, state.manual),
        el('p', { className: 'hint' }, 'Запустите автоподбор, чтобы сравнить стратегии.')
      );
    } else {
      summaryExtras.push(
        el('div', { className: 'eyebrow' }, 'Результат подбора'),
        el('div', { className: 'strategy-highlight' }, 'Без рекомендации'),
        el('p', { className: 'hint' }, 'Смотрите детали отдельных проверок в диагностике.')
      );
    }

    const sidePanel = el(
      'aside',
      { className: 'card' },
      el(
        'div',
        { className: 'panel-header' },
        el('h3', { className: 'section-heading' }, 'Последняя проверка'),
        el(
          'div',
          { className: 'panel-header-actions' },
          el(
            'button',
            {
              type: 'button',
              className: 'btn-link',
              disabled: state.quickBusy || state.autoFixBusy || state.status === 'testing',
              onClick: () => void runQuickCheck(),
            },
            state.quickBusy ? 'Проверка…' : 'Проверить'
          ),
          el('span', { className: 'eyebrow' }, 'СЕТЬ')
        )
      ),
      el('div', { className: 'target-list' }, targetRows),
      state.quickCheck &&
        state.quickCheck.stun &&
        state.platform === 'win32' &&
        el(
          'div',
          { className: `diag-subcheck ${state.quickCheck.stun.ok ? 'ok' : 'warn'}` },
          `Голос Discord (UDP/STUN): ${
            state.quickCheck.stun.ok
              ? `OK · ${state.quickCheck.stun.latencyMs} мс`
              : state.quickCheck.stun.error || 'недоступен'
          }`
        ),
      el('div', { className: 'panel-divider' }),
      summaryExtras,
      el(
        'div',
        { className: 'panel-footer' },
        el(
          'button',
          {
            type: 'button',
            className: 'btn-link',
            onClick: () => setPage('diagnostics'),
          },
          'Открыть диагностику →'
        ),
        typeof api.autoFix === 'function' &&
          el(
            'button',
            {
              type: 'button',
              className: 'btn-link',
              disabled: state.autoFixBusy || state.status === 'testing',
              onClick: () => {
                setPage('diagnostics');
                void handleRunAutoFix();
              },
            },
            state.autoFixBusy ? 'Автофикс…' : 'Автофикс'
          )
      )
    );

    return el(
      'div',
      null,
      el(
        'header',
        { className: 'page-header' },
        el('h1', { className: 'page-title' }, 'Wakizashi'),
        el(
          'p',
          { className: 'page-subtitle' },
          'Спокойное управление Flowseal Zapret без консоли'
        )
      ),
      el('div', { className: 'home-grid' }, el('div', { className: 'home-main' }, statusCard, profileSection), sidePanel)
    );
  }

  function buildProfiles() {
    const gameCheck = validateGameInputClient(state.game);

    const presetPills =
      state.gamePresets.length > 0
        ? el(
            'div',
            { className: 'preset-row' },
            state.gamePresets.map((preset) =>
              el(
                'div',
                {
                  className: `preset-pill${state.game.trim() === preset.addr ? ' active' : ''}`,
                },
                el(
                  'button',
                  {
                    type: 'button',
                    className: 'preset-select',
                    disabled: isBusy(),
                    onClick: () => {
                      void persistConfig({ game: preset.addr });
                      invalidateSearch();
                      render();
                    },
                  },
                  `${preset.name} · ${preset.addr}`
                ),
                el(
                  'button',
                  {
                    type: 'button',
                    className: 'preset-del',
                    title: 'Удалить пресет',
                    disabled: isBusy(),
                    onClick: () => {
                      const next = state.gamePresets.filter((p) => p.id !== preset.id);
                      void persistConfig({ gamePresets: next });
                      render();
                    },
                  },
                  '×'
                )
              )
            )
          )
        : null;

    const gameCard = el(
      'section',
      { className: 'card' },
      el('h3', { className: 'section-heading' }, 'Игровой сервер'),
      el(
        'p',
        { className: 'section-desc' },
        'Игра ограничена указанным IP и портом. Для общего профиля это необязательное дополнение.'
      ),
      el(
        'div',
        { className: 'field-row' },
        el('input', {
          type: 'text',
          className: 'input',
          value: state.game,
          placeholder: '192.0.2.10:27015',
          disabled: isBusy(),
          onInput: (e) => {
            state.game = e.target.value;
            invalidateSearch();
            const pill = document.getElementById('game-valid-pill');
            if (pill) {
              const res = validateGameInputClient(state.game);
              pill.className = `status-pill ${res.empty ? '' : res.valid ? 'ok' : 'warn'}`;
              pill.textContent = res.empty
                ? 'Не задан (опционально для «Для всего»)'
                : res.message;
            }
          },
          onBlur: () => void persistConfig({ game: state.game.trim() }),
        })
      ),
      el(
        'div',
        {
          id: 'game-valid-pill',
          className: `status-pill ${gameCheck.empty ? '' : gameCheck.valid ? 'ok' : 'warn'}`,
        },
        gameCheck.empty ? 'Не задан (опционально для «Для всего»)' : gameCheck.message
      ),
      presetPills,
      el(
        'div',
        { className: 'preset-add-row' },
        el('input', {
          type: 'text',
          className: 'input input-compact',
          value: state.presetName,
          placeholder: 'Название пресета (напр. CS2)',
          disabled: isBusy(),
          onInput: (e) => {
            state.presetName = e.target.value;
          },
        }),
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-secondary tactile',
            disabled: isBusy(),
            onClick: () => {
              const res = validateGameInputClient(state.game);
              if (res.empty || !res.valid) {
                state.error = 'Сначала укажите корректный IP:порт сервера.';
                updateErrorBanner();
                return;
              }
              const name = state.presetName.trim() || 'Сервер';
              const next = [
                ...state.gamePresets,
                { id: String(Date.now()), name, addr: state.game.trim() },
              ];
              state.presetName = '';
              void persistConfig({ game: state.game.trim(), gamePresets: next });
              showToast(`Пресет «${name}» сохранён`);
              render();
            },
          },
          '+ Сохранить пресет'
        )
      ),
      el(
        'p',
        { className: 'hint' },
        'Проверяется только TCP-подключение. UDP, вход в игру и игровой пинг не проверяются.'
      )
    );

    const allStrategies = getAvailableStrategies();

    const buildStrategyChips = () => {
      const q = state.strategyQuery.trim().toLowerCase();
      const filtered = q
        ? allStrategies.filter((s) => s.toLowerCase().includes(q))
        : allStrategies;
      if (filtered.length === 0) {
        return [el('p', { className: 'hint' }, 'Совпадений не найдено.')];
      }
      return filtered.map((strat) => {
        const picked = state.manual === strat;
        return el(
          'button',
          {
            type: 'button',
            className: `strategy-chip tactile${picked ? ' selected' : ''}`,
            disabled: isBusy(),
            onClick: () => {
              void persistConfig({ manual: strat });
              render();
            },
          },
          el('span', null, strat),
          el('span', { className: 'eyebrow' }, picked ? '✓' : '')
        );
      });
    };

    const manualCard = el(
      'section',
      { className: 'card' },
      el(
        'div',
        { className: 'panel-header' },
        el('h3', { className: 'section-heading' }, 'Ручной выбор'),
        el('span', { className: 'eyebrow' }, `${allStrategies.length} СТРАТЕГИЙ`)
      ),
      el('p', { className: 'section-desc' }, 'Запустить конкретную конфигурацию Flowseal 2.0.0'),
      allStrategies.length > 6 &&
        el(
          'div',
          { className: 'strategy-search' },
          el('input', {
            type: 'text',
            className: 'input input-compact',
            value: state.strategyQuery,
            placeholder: 'Фильтр стратегий (например ALT, FAKE TLS)…',
            onInput: (e) => {
              state.strategyQuery = e.target.value;
              const root = document.getElementById('strategy-grid-root');
              if (root) {
                root.replaceChildren(...buildStrategyChips());
              }
            },
          })
        ),
      el(
        'div',
        { className: allStrategies.length > 6 ? 'strategy-scroll' : '' },
        el('div', { id: 'strategy-grid-root', className: 'strategy-grid' }, buildStrategyChips())
      ),
      el(
        'div',
        { className: 'field-row' },
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-primary tactile',
            disabled: isBusy(),
            onClick: () => requestAction({ type: 'launch', strategy: state.manual }),
          },
          'Запустить выбранную'
        ),
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-secondary tactile',
            disabled: isBusy(),
            onClick: () =>
              requestAction({ type: 'test', onlyStrategy: state.manual }),
          },
          'Проверить выбранную'
        ),
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-ghost tactile',
            onClick: () => void openArgsPreview(),
          },
          'Показать аргументы'
        )
      )
    );

    const isDomainPresetActive = (listText, domains) => {
      if (!Array.isArray(domains) || domains.length === 0) return false;
      const set = new Set();
      for (const rawLine of String(listText || '').split(/\r?\n/)) {
        const clean = rawLine.trim().toLowerCase();
        if (clean && !clean.startsWith('#')) set.add(clean);
      }
      return domains.every((d) => set.has(String(d).trim().toLowerCase()));
    };

    const toggleDomainPresetText = (listText, domains) => {
      const targets = (domains || []).map((d) => String(d).trim().toLowerCase()).filter(Boolean);
      const targetSet = new Set(targets);
      const rawLines = String(listText || '').split(/\r?\n/);
      if (isDomainPresetActive(listText, targets)) {
        const kept = rawLines.filter((line) => {
          const clean = line.trim().toLowerCase();
          return !clean || clean.startsWith('#') || !targetSet.has(clean);
        });
        return kept.some((l) => l.trim().length > 0) ? `${kept.join('\n').replace(/^\n+|\n+$/g, '')}\n` : '';
      }
      const existing = new Set();
      const kept = [];
      for (const line of rawLines) {
        const clean = line.trim().toLowerCase();
        if (clean && !clean.startsWith('#')) existing.add(clean);
        if (line.trim() !== '' || kept.length > 0) kept.push(line.replace(/\r$/, ''));
      }
      while (kept.length > 0 && kept[kept.length - 1].trim() === '') kept.pop();
      for (const d of targets) {
        if (!existing.has(d)) kept.push(d);
      }
      return kept.length > 0 ? `${kept.join('\n')}\n` : '';
    };

    const presetCategories = Array.isArray(state.domainPresets?.categories)
      ? state.domainPresets.categories
      : [];
    const includePresetsAll = Array.isArray(state.domainPresets?.include)
      ? state.domainPresets.include
      : [];
    const includePresets =
      state.presetCategory === 'all'
        ? includePresetsAll
        : includePresetsAll.filter((p) => p.category === state.presetCategory);
    const excludePresets = Array.isArray(state.domainPresets?.exclude)
      ? state.domainPresets.exclude
      : [];
    const starterIds = Array.isArray(state.domainPresets?.starterIds)
      ? state.domainPresets.starterIds
      : [];

    const appendMissingDomainsText = (listText, domains) => {
      const targets = (domains || []).map((d) => String(d).trim().toLowerCase()).filter(Boolean);
      const existing = new Set();
      const kept = [];
      for (const line of String(listText || '').split(/\r?\n/)) {
        const clean = line.trim().toLowerCase();
        if (clean && !clean.startsWith('#')) existing.add(clean);
        if (line.trim() !== '' || kept.length > 0) kept.push(line.replace(/\r$/, ''));
      }
      while (kept.length > 0 && kept[kept.length - 1].trim() === '') kept.pop();
      for (const d of targets) {
        if (!existing.has(d)) {
          existing.add(d);
          kept.push(d);
        }
      }
      return kept.length > 0 ? `${kept.join('\n')}\n` : '';
    };

    const hasFolder = Boolean(state.folderStatus && state.folderStatus.ok);
    const listsCard = el(
      'section',
      { className: 'card' },
      el(
        'div',
        { className: 'panel-header' },
        el('h3', { className: 'section-heading' }, 'Свои домены и исключения'),
        starterIds.length > 0 &&
          el(
            'button',
            {
              type: 'button',
              className: 'btn-link',
              disabled: !hasFolder || isBusy(),
              onClick: () => {
                let next = state.listsInclude;
                for (const id of starterIds) {
                  const found = includePresetsAll.find((p) => p.id === id);
                  if (found) next = appendMissingDomainsText(next, found.domains);
                }
                state.listsInclude = next;
                state.listsStatus = null;
                showToast('Добавлен базовый набор сервисов для РФ — нажмите «Сохранить списки»');
                render();
              },
            },
            'Выбрать базовый набор РФ'
          )
      ),
      el(
        'p',
        { className: 'section-desc' },
        '25+ пресетов заблокированных сервисов для list-general-user.txt и исключения для РФ-сайтов в list-exclude-user.txt'
      ),
      el(
        'div',
        { className: 'list-editor-grid' },
        el(
          'div',
          null,
          el('label', { className: 'field-label' }, 'Добавить в обход (list-general-user.txt)'),
          presetCategories.length > 0 &&
            el(
              'div',
              { className: 'preset-cat-tabs' },
              presetCategories.map((cat) =>
                el(
                  'button',
                  {
                    type: 'button',
                    className: `domain-chip tactile${
                      state.presetCategory === cat.id ? ' active' : ''
                    }`,
                    onClick: () => {
                      state.presetCategory = cat.id;
                      render();
                    },
                  },
                  cat.label
                )
              )
            ),
          includePresets.length > 0 &&
            el(
              'div',
              { className: 'domain-preset-bar' },
              includePresets.map((preset) => {
                const active = isDomainPresetActive(state.listsInclude, preset.domains);
                return el(
                  'button',
                  {
                    type: 'button',
                    className: `domain-chip tactile${active ? ' active' : ''}`,
                    disabled: !hasFolder || isBusy(),
                    onClick: () => {
                      state.listsInclude = toggleDomainPresetText(state.listsInclude, preset.domains);
                      state.listsStatus = null;
                      render();
                    },
                  },
                  `${active ? '✓ ' : '+ '}${preset.label}`
                );
              })
            ),
          el('textarea', {
            className: 'textarea',
            value: state.listsInclude,
            placeholder: 'example.com',
            disabled: !hasFolder || isBusy(),
            onInput: (e) => {
              state.listsInclude = e.target.value;
              state.listsStatus = null;
            },
          })
        ),
        el(
          'div',
          null,
          el('label', { className: 'field-label' }, 'Исключения (list-exclude-user.txt)'),
          excludePresets.length > 0 &&
            el(
              'div',
              { className: 'domain-preset-bar' },
              excludePresets.map((preset) => {
                const active = isDomainPresetActive(state.listsExclude, preset.domains);
                return el(
                  'button',
                  {
                    type: 'button',
                    className: `domain-chip tactile${active ? ' active' : ''}`,
                    disabled: !hasFolder || isBusy(),
                    onClick: () => {
                      state.listsExclude = toggleDomainPresetText(state.listsExclude, preset.domains);
                      state.listsStatus = null;
                      render();
                    },
                  },
                  `${active ? '✓ ' : '+ '}${preset.label}`
                );
              })
            ),
          el('textarea', {
            className: 'textarea',
            value: state.listsExclude,
            placeholder: 'internal.local',
            disabled: !hasFolder || isBusy(),
            onInput: (e) => {
              state.listsExclude = e.target.value;
              state.listsStatus = null;
            },
          })
        )
      ),
      el(
        'div',
        { className: 'field-row' },
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-secondary tactile',
            disabled: !hasFolder || isBusy(),
            onClick: async () => {
              const res = await api.saveUserLists({
                folder: state.folder,
                include: state.listsInclude,
                exclude: state.listsExclude,
              });
              if (res && res.ok) {
                state.listsStatus = {
                  ok: true,
                  text: `Сохранено (${res.includeCount} / ${res.excludeCount})`,
                };
                showToast('Списки доменов сохранены');
              } else {
                state.listsStatus = {
                  ok: false,
                  text: (res && res.error) || 'Не удалось сохранить списки.',
                };
              }
              render();
            },
          },
          'Сохранить списки'
        ),
        !hasFolder &&
          el('span', { className: 'hint' }, 'Укажите или скачайте папку Flowseal в «Настройках».'),
        state.listsStatus &&
          el(
            'span',
            { className: `status-pill ${state.listsStatus.ok ? 'ok' : 'warn'}` },
            state.listsStatus.text
          )
      )
    );

    const dnsSt = state.dnsStatus || {};
    const dnsList = Array.isArray(state.dnsPresets) ? state.dnsPresets : [];
    const activeDnsPreset = dnsList.find((p) => p.id === dnsSt.activePresetId);
    const dnsBadgeText = !dnsSt.supported
      ? 'Windows'
      : dnsSt.activePresetId === 'custom' && Array.isArray(dnsSt.activeServers) && dnsSt.activeServers.length > 0
      ? dnsSt.activeServers.join(', ')
      : activeDnsPreset
      ? activeDnsPreset.label.split('(')[0].trim()
      : 'Авто (DHCP)';

    const dnsAdaptersSummary =
      Array.isArray(dnsSt.adapters) && dnsSt.adapters.length > 0
        ? `Адаптеры: ${dnsSt.adapters.map((a) => a.name).join(', ')}`
        : dnsSt.supported
        ? 'Активные Ethernet / Wi-Fi адаптеры не обнаружены'
        : 'Настройка системного DNS доступна только в Windows';

    const handleProbeDns = async () => {
      if (state.dnsBusy || typeof api.probeDns !== 'function') return;
      state.dnsBusy = true;
      render();
      try {
        state.dnsProbe = await api.probeDns();
      } finally {
        state.dnsBusy = false;
        render();
      }
    };

    const handleApplyDns = async (presetId, customServers = []) => {
      if (state.dnsBusy || typeof api.applyDns !== 'function') return;
      state.dnsBusy = true;
      render();
      try {
        const res = await api.applyDns({ presetId, customServers });
        if (res && res.ok) {
          if (res.status) state.dnsStatus = res.status;
          showToast(
            res.servers && res.servers.length > 0
              ? `DNS изменён на ${res.servers.join(', ')}`
              : 'DNS сброшен на Авто (DHCP)'
          );
        } else if (res && res.error) {
          state.error = res.error;
          showToast(res.error, 'warn');
        }
      } finally {
        state.dnsBusy = false;
        render();
      }
    };

    const aiHs = state.aiHostsStatus || {};
    const tgSt = state.tgProxy || {};

    const handleApplyAiHosts = async () => {
      if (state.aiHostsBusy || typeof api.applyAiHostsFix !== 'function') return;
      state.aiHostsBusy = true;
      render();
      try {
        const res = await api.applyAiHostsFix({
          includeAi: true,
          includeTelegram: true,
          includeDiscord: true,
        });
        if (res && res.ok) {
          if (res.status) state.aiHostsStatus = res.status;
          showToast(
            res.gatewayIp
              ? `Hosts обновлён: ИИ (${res.gatewayIp}) + Telegram/Discord`
              : 'Hosts обновлён для Telegram/Discord'
          );
        } else if (res && res.error) {
          showToast(res.error, 'warn');
        }
      } finally {
        state.aiHostsBusy = false;
        render();
      }
    };

    const handleClearAiHosts = async () => {
      if (state.aiHostsBusy || typeof api.clearAiHostsFix !== 'function') return;
      state.aiHostsBusy = true;
      render();
      try {
        const res = await api.clearAiHostsFix();
        if (res && res.ok) {
          if (res.status) state.aiHostsStatus = res.status;
          showToast('Записи ИИ и Telegram удалены из hosts');
        } else if (res && res.error) {
          showToast(res.error, 'warn');
        }
      } finally {
        state.aiHostsBusy = false;
        render();
      }
    };

    const dnsCard = el(
      'section',
      { className: 'card' },
      el(
        'div',
        { className: 'panel-header' },
        el('h3', { className: 'section-heading' }, 'Нейросети и Telegram (Malw DNS + Hosts гео-шлюз)'),
        el(
          'span',
          {
            className: `badge ${
              dnsSt.activePresetId === 'malw-dns' || dnsSt.activePresetId === 'comss-dns' || aiHs.present
                ? 'badge-mint'
                : 'badge-info'
            }`,
          },
          aiHs.present && aiHs.gatewayIp ? `Hosts · ${aiHs.gatewayIp}` : dnsBadgeText
        )
      ),
      el(
        'p',
        { className: 'section-desc' },
        'Malw AI DNS (164.5.224.81 / 179.254.166.171) и Comss.one DNS открывают ChatGPT, Claude, Gemini, Copilot и Grok без VPN. Запись в системный hosts дополнительно обходит DoH браузера и DNS-спуфинг провайдера для ИИ и Telegram.'
      ),
      el(
        'div',
        { className: 'field-row' },
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-secondary tactile',
            disabled: state.dnsBusy,
            onClick: () => void handleProbeDns(),
          },
          state.dnsBusy ? 'Проверка…' : 'Проверить пинг DNS'
        ),
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-ghost tactile',
            disabled: state.dnsBusy || !dnsSt.supported,
            onClick: () => void handleApplyDns('auto'),
          },
          'Сбросить на Авто (DHCP)'
        )
      ),
      el('p', { className: 'hint' }, dnsAdaptersSummary),
      dnsList.length > 0 &&
        el(
          'div',
          { className: 'dns-list' },
          dnsList.map((preset) => {
            const isCurrent = Boolean(dnsSt.supported && dnsSt.activePresetId === preset.id);
            const probeRes = state.dnsProbe?.results?.[preset.id] || null;
            return el(
              'div',
              { className: `dns-row${isCurrent ? ' is-current' : ''}` },
              el(
                'div',
                { className: 'release-main' },
                el(
                  'div',
                  { className: 'release-head' },
                  el('span', { className: 'release-title' }, preset.label),
                  preset.badge && el('span', { className: 'badge badge-info' }, preset.badge),
                  probeRes &&
                    el(
                      'span',
                      { className: `badge ${probeRes.ok ? 'badge-mint' : 'badge-warn'}` },
                      probeRes.ok ? `${probeRes.latencyMs} мс` : probeRes.error || 'Не отвечает'
                    )
                ),
                el(
                  'div',
                  { className: 'dns-ips' },
                  preset.servers.length > 0 ? preset.servers.join(' · ') : 'Авто от роутера / провайдера'
                ),
                el('div', { className: 'release-desc' }, preset.description)
              ),
              isCurrent
                ? el('span', { className: 'badge badge-mint' }, 'Активен')
                : el(
                    'button',
                    {
                      type: 'button',
                      className: 'btn btn-secondary tactile',
                      disabled: state.dnsBusy || !dnsSt.supported,
                      onClick: () => void handleApplyDns(preset.id),
                    },
                    'Применить'
                  )
            );
          })
        ),
      el(
        'div',
        { className: 'field-row', style: { marginTop: '14px' } },
        el('input', {
          type: 'text',
          className: 'input',
          value: state.dnsCustomPrimary,
          placeholder: 'Основной DNS (например 164.5.224.81)',
          disabled: state.dnsBusy || !dnsSt.supported,
          onInput: (e) => {
            state.dnsCustomPrimary = e.target.value;
          },
        }),
        el('input', {
          type: 'text',
          className: 'input',
          value: state.dnsCustomSecondary,
          placeholder: 'Резервный DNS (необязательно)',
          disabled: state.dnsBusy || !dnsSt.supported,
          onInput: (e) => {
            state.dnsCustomSecondary = e.target.value;
          },
        }),
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-ghost tactile',
            disabled: state.dnsBusy || !dnsSt.supported || !state.dnsCustomPrimary.trim(),
            onClick: () =>
              void handleApplyDns('custom', [
                state.dnsCustomPrimary.trim(),
                state.dnsCustomSecondary.trim(),
              ]),
          },
          'Применить свой DNS'
        )
      ),
      el('div', { className: 'status-divider' }),
      el(
        'div',
        { className: 'field-row' },
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-primary tactile',
            disabled: state.aiHostsBusy,
            onClick: () => void handleApplyAiHosts(),
          },
          state.aiHostsBusy
            ? 'Проверка и запись…'
            : aiHs.present
            ? 'Обновить гео-шлюз ИИ + Telegram в hosts'
            : 'Прописать ИИ + Telegram в hosts (обход DoH)'
        ),
        aiHs.present &&
          el(
            'button',
            {
              type: 'button',
              className: 'btn btn-ghost tactile',
              disabled: state.aiHostsBusy,
              onClick: () => void handleClearAiHosts(),
            },
            'Убрать ИИ/Telegram из hosts'
          )
      ),
      el(
        'p',
        { className: 'hint' },
        aiHs.present
          ? `В hosts активно: ИИ (${aiHs.aiCount || 0} доменов${aiHs.gatewayIp ? ` -> ${aiHs.gatewayIp}` : ''}), Telegram (${aiHs.telegramCount || 0}), Discord (${aiHs.discordCount || 0}).`
          : 'Если браузер пишет «недоступно в этом регионе» даже с DNS — нажмите «Прописать ИИ + Telegram в hosts»: это обойдёт встроенный DoH Chrome/Edge/Firefox.'
      )
    );

    const tgProxyCard = el(
      'section',
      { className: 'card' },
      el(
        'div',
        { className: 'panel-header' },
        el('h3', { className: 'section-heading' }, 'Telegram · Встроенный WebSocket прокси (MTProto)'),
        el(
          'span',
          { className: `badge ${tgSt.running ? 'badge-mint' : 'badge-warn'}` },
          tgSt.running ? `Активен · ${tgSt.proxyUrl || '127.0.0.1:1443'}` : 'Выключен'
        )
      ),
      el(
        'p',
        { className: 'section-desc' },
        'Туннелирует трафик Telegram Desktop через WebSocket (kws*.web.telegram.org) в обход блокировки и замедления ТСПУ, работает независимо от WinDivert.'
      ),
      el(
        'div',
        { className: 'toggle-row' },
        el(
          'div',
          null,
          el('div', { className: 'toggle-title' }, 'Локальный Telegram WS-прокси'),
          el(
            'div',
            { className: 'toggle-desc' },
            tgSt.running
              ? `Адрес: ${tgSt.proxyUrl || '127.0.0.1:1443'} · Активных: ${tgSt.activeConnections || 0} · WS: ${tgSt.wsConnections || 0} · TCP-резерв: ${tgSt.tcpFallbackConnections || 0}`
              : 'Включите прокси и подключите в Telegram Desktop в один клик'
          )
        ),
        makeSwitch(Boolean(tgSt.running), state.tgProxyBusy, async () => {
          if (state.tgProxyBusy || typeof api.toggleTgProxy !== 'function') return;
          state.tgProxyBusy = true;
          render();
          try {
            const res = await api.toggleTgProxy({
              enabled: !tgSt.running,
              port: state.tgProxyPort || 1443,
              secret: state.tgProxySecret || '',
            });
            if (res && res.status) state.tgProxy = res.status;
            if (res && !res.ok && res.error) showToast(res.error, 'warn');
          } finally {
            state.tgProxyBusy = false;
            render();
          }
        })
      ),
      el(
        'div',
        { className: 'field-row' },
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-primary tactile',
            disabled: state.tgProxyBusy,
            onClick: async () => {
              if (typeof api.openTgProxyInTelegram !== 'function') return;
              const res = await api.openTgProxyInTelegram();
              if (res && res.status) state.tgProxy = res.status;
              if (res && res.ok) {
                showToast('Ссылка tg:// открыта и скопирована в буфер');
              } else if (res && res.error) {
                showToast(res.error, 'warn');
              }
              render();
            },
          },
          'Подключить в Telegram 1 кликом'
        ),
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-secondary tactile',
            onClick: async () => {
              const link = tgSt.tgDeepLink || `tg://proxy?server=127.0.0.1&port=${state.tgProxyPort || 1443}`;
              try {
                await navigator.clipboard.writeText(link);
                showToast('Ссылка tg://proxy скопирована');
              } catch {
                showToast(link);
              }
            },
          },
          'Скопировать tg://proxy'
        ),
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-ghost tactile',
            disabled: state.tgProxyBusy,
            onClick: async () => {
              if (typeof api.probeTgProxy !== 'function') return;
              state.tgProxyBusy = true;
              render();
              try {
                state.tgProbeResult = await api.probeTgProxy();
              } finally {
                state.tgProxyBusy = false;
                render();
              }
            },
          },
          state.tgProxyBusy ? 'Проверка…' : 'Проверить шлюзы WS'
        )
      ),
      state.tgProbeResult &&
        el(
          'p',
          { className: 'hint' },
          state.tgProbeResult.ok
            ? `Шлюзы Telegram WebSocket отвечают за ${state.tgProbeResult.latencyMs ?? '—'} мс`
            : state.tgProbeResult.error || 'Шлюзы WebSocket не ответили'
        )
    );

    return el(
      'div',
      { className: 'stack' },
      el(
        'header',
        { className: 'page-header' },
        el('h1', { className: 'page-title' }, 'Профили'),
        el('p', { className: 'page-subtitle' }, 'Профиль определяет охват, стратегия — способ обработки')
      ),
      el(
        'div',
        { className: 'profile-grid' },
        state.profiles.map((p) => buildProfileCard(p))
      ),
      gameCard,
      manualCard,
      listsCard,
      dnsCard,
      tgProxyCard
    );
  }

  async function handleDownloadRelease(version = '2.0.0') {
    if (isBusy()) return;
    state.downloadState = { version, stage: 'downloading', received: 0, total: 0, percent: 0 };
    render();
    const res = await api.downloadFlowseal(version);
    if (res && res.ok) {
      if (Array.isArray(res.releases)) {
        state.releases = res.releases;
      }
      state.folder = res.path;
      invalidateSearch();
      await validateFolderLive(res.path);
      state.downloadState = { version: res.version || version, stage: 'done' };
      showToast(`Установлен пакет Flowseal ${res.version || version}`);
    } else if (res && res.error) {
      state.downloadState = { version, stage: 'error', error: res.error };
      showToast(res.error, 'warn');
    }
    render();
  }

  async function handleActivateRelease(version) {
    if (isBusy()) return;
    const res = await api.activateRelease(version);
    if (res && res.ok) {
      if (Array.isArray(res.releases)) {
        state.releases = res.releases;
      }
      state.folder = res.path;
      invalidateSearch();
      await validateFolderLive(res.path);
      showToast(`Выбран пакет Flowseal ${res.validation?.version || version}`);
    } else if (res && res.error) {
      showToast(res.error, 'warn');
    }
    render();
  }

  async function handleRelaunchAdmin() {
    if (state.relaunchBusy) return;
    state.relaunchBusy = true;
    adminRelaunchBtn.disabled = true;
    render();
    try {
      const res = await api.relaunchAdmin();
      if (res && !res.ok && res.error) {
        if (res.canceled) {
          showToast(res.error, 'warn');
        } else {
          state.error = res.error;
          updateErrorBanner();
        }
      }
    } finally {
      state.relaunchBusy = false;
      adminRelaunchBtn.disabled = false;
      render();
    }
  }

  async function runYtimgScan() {
    if (state.ytimgBusy) return;
    state.ytimgBusy = true;
    render();
    try {
      state.ytimgProbe = await api.probeYtimg();
      state.ytimgHostsStatus = await api.getYtimgStatus();
    } finally {
      state.ytimgBusy = false;
      render();
    }
  }

  async function applyYtimgIp(ip) {
    const res = await api.applyYtimgFix(ip);
    if (res && res.ok) {
      if (res.status) state.ytimgHostsStatus = res.status;
      showToast(`Превью YouTube: прописан IP ${res.ip} в hosts`);
    } else if (res && res.error) {
      state.error = res.error;
      showToast(res.error, 'warn');
    }
    render();
  }

  async function clearYtimgHosts() {
    const res = await api.clearYtimgFix();
    if (res && res.ok) {
      if (res.status) state.ytimgHostsStatus = res.status;
      showToast('Блок превью YouTube удалён из hosts');
    } else if (res && res.error) {
      state.error = res.error;
      showToast(res.error, 'warn');
    }
    render();
  }

  async function runYtimgAutoFix() {
    if (state.ytimgBusy) return;
    state.ytimgBusy = true;
    render();
    try {
      const scan = await api.probeYtimg();
      state.ytimgProbe = scan;
      if (scan && scan.recommendedIp) {
        const res = await api.applyYtimgFix(scan.recommendedIp);
        if (res && res.ok) {
          if (res.status) state.ytimgHostsStatus = res.status;
          showToast(`Превью YouTube: прописан рабочий IP ${res.ip} в hosts`);
        } else {
          showToast((res && res.error) || 'Не удалось записать IP в hosts', 'warn');
        }
      } else {
        showToast('Рабочий CDN IP для превью YouTube не найден.', 'warn');
      }
      state.ytimgHostsStatus = await api.getYtimgStatus();
    } finally {
      state.ytimgBusy = false;
      render();
    }
  }

  async function handleRunAutoFix() {
    if (state.autoFixBusy || typeof api.autoFix !== 'function') return;
    state.autoFixBusy = true;
    state.autoFixProgress = {
      stepIndex: 0,
      totalSteps: 5,
      message: 'Запуск комплексной диагностики и автоисправления…',
    };
    render();
    try {
      const res = await api.autoFix({
        folder: state.folder,
        profile: state.profile,
        game: state.game,
      });
      state.autoFixResult = res;
      if (res && res.activeFolder && res.activeFolder !== state.folder) {
        state.folder = res.activeFolder;
        await validateFolderLive(res.activeFolder);
      }
      if (res && res.ytimgHostsStatus) {
        state.ytimgHostsStatus = res.ytimgHostsStatus;
      }
      if (res && res.dnsStatus) {
        state.dnsStatus = res.dnsStatus;
      }
      if (res && res.fixedCount > 0) {
        showToast(`Автофикс: исправлено проблем — ${res.fixedCount}`);
      } else if (res && res.warnCount > 0) {
        showToast(res.summary || 'Есть замечания — проверьте детали в Диагностике', 'warn');
      } else {
        showToast('Автофикс: все проверки пройдены успешно');
      }
    } catch (err) {
      state.error = err ? err.message : String(err);
      showToast(state.error, 'warn');
    } finally {
      state.autoFixBusy = false;
      state.autoFixProgress = null;
      render();
    }
  }

  async function refreshConflicts(notifyClean = false) {
    if (state.conflictBusy || typeof api.scanConflicts !== 'function') return;
    state.conflictBusy = true;
    try {
      const res = await api.scanConflicts();
      state.conflicts = res;
      if (res && !res.hasConflicts) {
        state.conflictDismissed = false;
        if (notifyClean) {
          showToast('Конфликтующих туннелей и DPI не обнаружено');
        }
      } else if (notifyClean && res && res.hasConflicts) {
        showToast(`Найдены конфликты: ${res.summary}`, 'warn');
      }
      updateConflictBanner();
    } finally {
      state.conflictBusy = false;
    }
  }

  function buildDiagnostics() {
    const maxMs = Math.max(
      120,
      ...state.trials.flatMap((t) =>
        t.checks.map((c) => (typeof c.latencyMs === 'number' ? c.latencyMs : 0))
      )
    );

    const healthCard = el(
      'section',
      { className: 'card' },
      el(
        'div',
        { className: 'panel-header' },
        el('h3', { className: 'section-heading' }, 'Проверка окружения (Health Check)'),
        state.healthCheck &&
          el('span', { className: 'eyebrow' }, formatTime(state.healthCheck.checkedAt))
      ),
      el(
        'p',
        { className: 'section-desc' },
        'Проверяет права UAC, пакет Flowseal, сетевые туннели (Happ, VPN, TUN), конфликтующие DPI/фильтры, прокси, WinDivert и доступность узлов'
      ),
      el(
        'div',
        { className: 'field-row' },
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-primary tactile',
            disabled: state.autoFixBusy || state.healthBusy || state.status === 'testing',
            onClick: () => void handleRunAutoFix(),
          },
          state.autoFixBusy ? 'Автоисправление…' : 'Автофикс проблем'
        ),
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-secondary tactile',
            disabled: state.healthBusy || state.autoFixBusy,
            onClick: async () => {
              state.healthBusy = true;
              render();
              try {
                state.healthCheck = await api.runHealthCheck({
                  folder: state.folder,
                });
                if (state.healthCheck && state.healthCheck.conflicts) {
                  state.conflicts = state.healthCheck.conflicts;
                  updateConflictBanner();
                }
              } finally {
                state.healthBusy = false;
                render();
              }
            },
          },
          state.healthBusy ? 'Проверка…' : 'Проверить систему'
        ),
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-ghost tactile',
            disabled: state.conflictBusy || state.autoFixBusy,
            onClick: async () => {
              state.conflictDismissed = false;
              await refreshConflicts(true);
              render();
            },
          },
          state.conflictBusy ? 'Сканирование…' : 'Проверить туннели и конфликты'
        ),
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-ghost tactile',
            disabled: state.resetBusy || state.autoFixBusy,
            onClick: async () => {
              state.resetBusy = true;
              state.resetNotice = null;
              render();
              try {
                const res = await api.resetNetwork();
                if (res && res.ok) {
                  state.resetNotice = { ok: true, text: res.summary };
                  showToast('WinDivert и DNS сброшены');
                } else {
                  state.resetNotice = { ok: false, text: res?.error || 'Не удалось сбросить WinDivert.' };
                }
              } finally {
                state.resetBusy = false;
                render();
              }
            },
          },
          state.resetBusy ? 'Сброс…' : 'Сброс WinDivert и DNS'
        ),
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-ghost tactile',
            disabled: state.discordCacheBusy || state.autoFixBusy,
            onClick: async () => {
              if (typeof api.clearDiscordCache !== 'function') return;
              state.discordCacheBusy = true;
              state.discordCacheNotice = null;
              render();
              try {
                const res = await api.clearDiscordCache();
                if (res && res.ok) {
                  state.discordCacheNotice = { ok: true, text: res.summary };
                  showToast('Кэш Discord очищен');
                } else {
                  state.discordCacheNotice = {
                    ok: false,
                    text: res?.error || 'Не удалось очистить кэш Discord.',
                  };
                }
              } finally {
                state.discordCacheBusy = false;
                render();
              }
            },
          },
          state.discordCacheBusy ? 'Очистка Discord…' : 'Сбросить RTC-кэш Discord'
        )
      ),
      state.discordCacheNotice &&
        el(
          'div',
          { className: `status-pill ${state.discordCacheNotice.ok ? 'ok' : 'warn'}` },
          state.discordCacheNotice.text
        ),
      state.autoFixBusy &&
        state.autoFixProgress &&
        el(
          'div',
          { className: 'progress-wrap' },
          el(
            'div',
            { className: 'progress-track' },
            el('div', {
              className: 'progress-fill',
              style: {
                width: `${Math.min(
                  100,
                  Math.max(
                    12,
                    Math.round(
                      ((state.autoFixProgress.stepIndex + 1) /
                        Math.max(1, state.autoFixProgress.totalSteps || 6)) *
                        100
                    )
                  )
                )}%`,
              },
            })
          ),
          el(
            'div',
            { className: 'progress-caption' },
            `Шаг ${(state.autoFixProgress.stepIndex || 0) + 1} из ${
              state.autoFixProgress.totalSteps || 6
            }: ${state.autoFixProgress.message || ''}`
          )
        ),
      state.autoFixResult &&
        el(
          'div',
          { className: 'stack' },
          el(
            'div',
            {
              className: `status-pill ${state.autoFixResult.warnCount > 0 ? 'warn' : 'ok'}`,
            },
            `Автофикс (${formatTime(state.autoFixResult.checkedAt)}): ${state.autoFixResult.summary}`
          ),
          Array.isArray(state.autoFixResult.steps) &&
            el(
              'div',
              { className: 'health-grid' },
              state.autoFixResult.steps.map((step) => {
                const badgeCls =
                  step.status === 'ok' || step.status === 'fixed'
                    ? 'badge-mint'
                    : step.status === 'warn'
                    ? 'badge-warn'
                    : 'badge-info';
                const badgeLabel =
                  step.status === 'fixed'
                    ? 'Исправлено'
                    : step.status === 'ok'
                    ? 'OK'
                    : step.status === 'warn'
                    ? 'Внимание'
                    : 'Инфо';
                return el(
                  'div',
                  { className: 'health-row' },
                  el(
                    'div',
                    null,
                    el('div', { className: 'health-title' }, step.title),
                    el('div', { className: 'health-detail' }, step.detail)
                  ),
                  el('span', { className: `badge ${badgeCls}` }, badgeLabel)
                );
              })
            )
        ),
      state.resetNotice &&
        el(
          'div',
          { className: `status-pill ${state.resetNotice.ok ? 'ok' : 'warn'}` },
          state.resetNotice.text
        ),
      state.conflicts &&
        state.conflicts.supported &&
        el(
          'div',
          { className: `status-pill ${state.conflicts.hasConflicts ? 'warn' : 'ok'}` },
          state.conflicts.hasConflicts
            ? `Конфликты и туннели: ${state.conflicts.summary}`
            : 'Туннелей (Happ, VPN, TUN) и конфликтующих DPI не обнаружено'
        ),
      state.healthCheck &&
        el(
          'div',
          { className: 'health-grid' },
          state.healthCheck.items.map((item) => {
            const badgeCls =
              item.status === 'ok'
                ? 'badge-mint'
                : item.status === 'warn'
                ? 'badge-warn'
                : 'badge-info';
            const badgeLabel =
              item.status === 'ok' ? 'OK' : item.status === 'warn' ? 'Внимание' : 'Инфо';
            return el(
              'div',
              { className: 'health-row' },
              el(
                'div',
                null,
                el('div', { className: 'health-title' }, item.title),
                el('div', { className: 'health-detail' }, item.detail)
              ),
              el('span', { className: `badge ${badgeCls}` }, badgeLabel)
            );
          })
        )
    );

    const hs = state.ytimgHostsStatus || {};
    const pr = state.ytimgProbe;
    const ytimgCard = el(
      'section',
      { className: 'card' },
      el(
        'div',
        { className: 'panel-header' },
        el('h3', { className: 'section-heading' }, 'Доп. проверка YouTube · превью (i.ytimg.com)'),
        el(
          'span',
          { className: `badge ${hs.active ? 'badge-mint' : 'badge-info'}` },
          hs.active ? `hosts: ${hs.ip}` : 'hosts не изменён'
        )
      ),
      el(
        'p',
        { className: 'section-desc' },
        'Фикс из Flowseal Discussion #19465: проверяет IP-адреса CDN картинок превью через curl и прописывает рабочий IP в системный файл hosts (для записи требуются права администратора).'
      ),
      el(
        'div',
        { className: 'field-row' },
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-secondary tactile',
            disabled: state.ytimgBusy,
            onClick: () => void runYtimgAutoFix(),
          },
          state.ytimgBusy ? 'Поиск IP…' : 'Автофикс превью (hosts)'
        ),
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-ghost tactile',
            disabled: state.ytimgBusy,
            onClick: () => void runYtimgScan(),
          },
          state.ytimgBusy ? 'Проверка IP…' : 'Проверить IP через curl'
        ),
        pr &&
          pr.recommendedIp &&
          el(
            'button',
            {
              type: 'button',
              className: 'btn btn-primary tactile',
              disabled: state.ytimgBusy,
              onClick: () => void applyYtimgIp(pr.recommendedIp),
            },
            `Прописать лучший (${pr.recommendedIp})`
          ),
        hs.active &&
          el(
            'button',
            {
              type: 'button',
              className: 'btn btn-ghost tactile',
              onClick: () => void clearYtimgHosts(),
            },
            'Убрать из hosts'
          )
      ),
      hs.active &&
        el(
          'p',
          { className: 'hint' },
          `Прописано для доменов: ${(hs.domains || []).join(', ')}`
        ),
      pr &&
        Array.isArray(pr.results) &&
        el(
          'div',
          { className: 'ytimg-grid' },
          pr.results.map((r) =>
            el(
              'div',
              { className: 'ytimg-row' },
              el(
                'div',
                { className: 'ytimg-left' },
                el('span', { className: `target-dot ${r.ok ? 'ok' : 'warn'}` }),
                el('span', { className: 'ytimg-ip' }, r.ip)
              ),
              el(
                'div',
                { className: 'ytimg-actions' },
                el(
                  'span',
                  { className: `badge ${r.ok ? 'badge-mint' : 'badge-warn'}` },
                  r.ok ? `HTTP ${r.httpCode} · ${r.latencyMs} мс` : r.error || 'Таймаут'
                ),
                r.ok &&
                  el(
                    'button',
                    {
                      type: 'button',
                      className: 'btn btn-ghost tactile',
                      onClick: () => void applyYtimgIp(r.ip),
                    },
                    hs.active && hs.ip === r.ip ? 'Активен' : 'Применить'
                  )
              )
            )
          )
        )
    );

    const children = [
      el(
        'header',
        { className: 'page-header' },
        el('h1', { className: 'page-title' }, 'Диагностика'),
        el(
          'p',
          { className: 'page-subtitle' },
          'Две попытки на цель · при одинаковом результате учитывается время ответа'
        )
      ),
      healthCard,
      ytimgCard,
    ];

    children.push(
      el(
        'p',
        { className: 'hint' },
        'HTTPS проверяет ответ сайта, не видео и не голос. Тест TCP не проверяет игровой UDP.'
      )
    );

    if (state.trials.length === 0) {
      children.push(
        el(
          'section',
          { className: 'card' },
          el('p', { className: 'page-subtitle' }, 'Нет завершённых проверок стратегий.'),
          el(
            'div',
            { className: 'panel-footer' },
            el(
              'button',
              {
                type: 'button',
                className: 'btn btn-secondary tactile',
                disabled: isBusy(),
                onClick: () => requestAction({ type: 'test' }),
              },
              'Запустить автоподбор'
            )
          )
        )
      );
    } else {
      const list = el(
        'div',
        { className: 'diag-list' },
        state.trials.map((trial, idx) => {
          const isWinner = state.suggested && trial.strategy === state.suggested;
          const allPassed = trial.checks.length > 0 && trial.checks.every((c) => c.passes === 2);

          return el(
            'article',
            {
              className: `card diag-card${isWinner ? ' is-winner' : ''}`,
              style: { animationDelay: `${Math.min(idx, 10) * 40}ms` },
            },
            el(
              'div',
              { className: 'diag-head' },
              el('div', { className: 'diag-title' }, trial.strategy),
              isWinner
                ? el('span', { className: 'badge badge-mint' }, 'Рекомендуется')
                : el(
                    'span',
                    { className: `badge ${allPassed ? 'badge-mint' : 'badge-warn'}` },
                    allPassed ? 'Все цели 2/2' : 'Неполный проход'
                  )
            ),
            el(
              'div',
              { className: 'diag-checks' },
              trial.checks.map((c) => {
                const ok = c.passes === 2;
                const widthPct =
                  c.latencyMs !== null ? Math.max(12, Math.round((c.latencyMs / maxMs) * 100)) : 8;
                const statLabel = `${c.passes}/2 · ${
                  c.latencyMs !== null ? `${c.latencyMs} мс` : '—'
                }`;
                return el(
                  'div',
                  { className: 'diag-check-group' },
                  el(
                    'div',
                    { className: 'diag-check-row' },
                    el('span', { className: 'target-name' }, c.label),
                    el(
                      'div',
                      { className: 'bar-track' },
                      el('div', {
                        className: `bar-fill${ok ? '' : ' warn'}`,
                        style: { width: `${widthPct}%` },
                      })
                    ),
                    el('span', { className: `target-stat ${ok ? 'ok' : 'warn'}` }, statLabel)
                  ),
                  c.extra &&
                    el(
                      'div',
                      { className: `diag-subcheck ${c.extra.ok ? 'ok' : 'warn'}` },
                      `Доп. проверка YouTube (${c.extra.label}): ${
                        c.extra.ok
                          ? `OK · ${c.extra.latencyMs} мс`
                          : 'недоступно (hosts-фикс выше)'
                      }`
                    )
                );
              })
            )
          );
        })
      );
      children.push(list);
    }

    return el('div', { className: 'stack' }, children);
  }

  async function validateFolderLive(folderPath) {
    if (!folderPath.trim()) {
      state.folderStatus = null;
      state.strategies = state.defaultStrategies;
      state.listsInclude = '';
      state.listsExclude = '';
      updateModeBadge();
      updateAdminBanner();
      return;
    }
    const res = await api.validateFolder(folderPath);
    state.folderStatus = res;
    if (res && res.ok) {
      if (res.version) state.version = res.version;
      if (res.strategies && res.strategies.length > 0) {
        state.strategies = res.strategies;
        if (!state.strategies.includes(state.manual)) {
          void persistConfig({ manual: state.strategies[0] });
        }
      }
      const lists = await api.getUserLists(folderPath);
      if (lists && lists.ok) {
        state.listsInclude = lists.include || '';
        state.listsExclude = lists.exclude || '';
      }
    } else {
      state.strategies = state.defaultStrategies;
      state.listsInclude = '';
      state.listsExclude = '';
    }
    updateModeBadge();
    updateAdminBanner();
  }

  function makeSwitch(checked, disabled, onToggle) {
    return el(
      'button',
      {
        type: 'button',
        role: 'switch',
        className: 'switch',
        disabled,
        'aria-checked': String(Boolean(checked)),
        onClick: onToggle,
      },
      el('span', { className: 'switch-knob' })
    );
  }

  function buildSettings() {
    const folderPill = state.folderStatus
      ? el(
          'div',
          { className: `status-pill ${state.folderStatus.ok ? 'ok' : 'warn'}` },
          state.folderStatus.ok
            ? `Flowseal ${state.folderStatus.version} (${state.folderStatus.executable}) · стратегий: ${
                state.folderStatus.strategies?.length || state.strategies.length
              }`
            : state.folderStatus.error
        )
      : el('div', { className: 'status-pill' }, 'Путь к папке не проверен');

    const dl = state.downloadState;
    const isDownloading = dl && (dl.stage === 'downloading' || dl.stage === 'extracting');

    const downloadBox = dl
      ? el(
          'div',
          { className: 'download-box' },
          isDownloading
            ? [
                el(
                  'div',
                  { className: 'progress-track' },
                  el('div', {
                    className: 'progress-fill',
                    style: { width: `${dl.percent ?? 100}%` },
                  })
                ),
                el(
                  'div',
                  { className: 'progress-caption' },
                  dl.stage === 'extracting'
                    ? `Flowseal ${dl.version || ''} · проверка SHA-256 пройдена, распаковка…`
                    : `Загрузка Flowseal ${dl.version || ''} с GitHub… ${
                        dl.percent !== null ? `${dl.percent}%` : `${Math.round(dl.received / 1024)} КБ`
                      }`
                ),
              ]
            : dl.stage === 'done'
            ? el('span', { className: 'status-pill ok' }, `Flowseal ${dl.version || ''} загружен и проверен`)
            : el('span', { className: 'status-pill warn' }, dl.error || 'Ошибка загрузки')
        )
      : null;

    const updatePill = state.updateCheck
      ? el(
          'div',
          {
            className: `status-pill ${
              !state.updateCheck.ok
                ? 'warn'
                : state.updateCheck.isUpToDate
                ? 'ok'
                : 'warn'
            }`,
          },
          state.updateCheck.ok
            ? state.updateCheck.note
            : state.updateCheck.error || 'Не удалось проверить релизы GitHub'
        )
      : null;

    const normalizedFolder = (state.folder || '').trim().replace(/[\\/]+$/, '').toLowerCase();
    const releaseRows =
      Array.isArray(state.releases) && state.releases.length > 0
        ? el(
            'div',
            { className: 'release-list' },
            state.releases.map((rel) => {
              const relPathNorm = (rel.path || '').trim().replace(/[\\/]+$/, '').toLowerCase();
              const isCurrent = Boolean(relPathNorm && normalizedFolder === relPathNorm);
              return el(
                'div',
                { className: `release-row${isCurrent ? ' is-current' : ''}` },
                el(
                  'div',
                  { className: 'release-main' },
                  el(
                    'div',
                    { className: 'release-head' },
                    el('span', { className: 'release-title' }, rel.label),
                    el('span', { className: 'badge badge-info' }, rel.badge),
                    rel.installed &&
                      rel.strategiesCount > 0 &&
                      el('span', { className: 'badge badge-mint' }, `${rel.strategiesCount} стратегий`)
                  ),
                  el('div', { className: 'release-desc' }, rel.description)
                ),
                isCurrent
                  ? el('span', { className: 'badge badge-mint' }, 'Активен')
                  : rel.installed
                  ? el(
                      'button',
                      {
                        type: 'button',
                        className: 'btn btn-secondary tactile',
                        disabled: isBusy() || isDownloading,
                        onClick: () => void handleActivateRelease(rel.id),
                      },
                      'Выбрать'
                    )
                  : el(
                      'button',
                      {
                        type: 'button',
                        className: 'btn btn-secondary tactile',
                        disabled: isBusy() || isDownloading,
                        onClick: () => void handleDownloadRelease(rel.id),
                      },
                      'Скачать'
                    )
              );
            })
          )
        : null;

    const isLegacyV1 = Boolean(state.folderStatus && state.folderStatus.ok && state.folderStatus.engineType === 'v1');

    const engineCard = el(
      'section',
      { className: 'card' },
      el('h3', { className: 'section-heading' }, 'Движок и пакеты стратегий Flowseal'),
      el(
        'p',
        { className: 'section-desc' },
        'Можно держать сразу несколько версий: актуальную 2.0.0 (winws2) и проверенные старые стратегии 1.10.4 / 1.9.9d (winws).'
      ),
      releaseRows,
      el('div', { className: 'status-divider' }),
      el(
        'div',
        { className: 'toggle-row' },
        el(
          'div',
          null,
          el('div', { className: 'toggle-title' }, 'YouTube WS (Flowseal 2.x)'),
          el(
            'div',
            { className: 'toggle-desc' },
            isLegacyV1
              ? 'Не используется в ветке 1.x (winws.exe)'
              : 'Фикс загрузки видео и превью googlevideo (Discussion #19465)'
          )
        ),
        el(
          'div',
          { className: 'seg-group' },
          [
            { id: 'ws-disorder', label: 'ws-disorder' },
            { id: 'ws-disorder2', label: 'ws-disorder2' },
            { id: 'ws-fake', label: 'ws-fake' },
            { id: 'disabled', label: 'Выкл' },
          ].map((m) =>
            el(
              'button',
              {
                type: 'button',
                className: `seg-btn${(state.youtubeWsMode || 'ws-disorder') === m.id ? ' active' : ''}`,
                disabled: isBusy() || isLegacyV1,
                onClick: () => {
                  void persistConfig({ youtubeWsMode: m.id });
                  render();
                },
              },
              m.label
            )
          )
        )
      ),
      el(
        'div',
        { className: 'toggle-row' },
        el(
          'div',
          null,
          el('div', { className: 'toggle-title' }, 'Усиленный режим Discord Voice (RTC 50000–65535 + DTLS)'),
          el(
            'div',
            { className: 'toggle-desc' },
            'Расширяет UDP-диапазон до 3478,19294–19344,50000–65535 и добавляет desync DTLS-пакетов от ошибки «не установлен маршрут»'
          )
        ),
        makeSwitch(state.discordVoiceBoost !== false, isBusy(), () => {
          void persistConfig({ discordVoiceBoost: state.discordVoiceBoost === false });
          render();
        })
      ),
      el(
        'div',
        { className: 'toggle-row' },
        el(
          'div',
          null,
          el('div', { className: 'toggle-title' }, 'Режим IPSet (lists\\ipset-all.txt)'),
          el(
            'div',
            { className: 'toggle-desc' },
            'Помогает для голосовых серверов Discord и заблокированных IP: «any» пропускает любые не исключённые подсети'
          )
        ),
        el(
          'div',
          { className: 'seg-group' },
          [
            { id: 'none', label: 'Только домены' },
            { id: 'loaded', label: 'База IP' },
            { id: 'any', label: 'Весь (any)' },
          ].map((m) =>
            el(
              'button',
              {
                type: 'button',
                className: `seg-btn${(state.ipset?.mode || 'none') === m.id ? ' active' : ''}`,
                disabled: state.ipsetBusy || !state.folder,
                onClick: async () => {
                  if (typeof api.setIpsetMode !== 'function') return;
                  state.ipsetBusy = true;
                  render();
                  try {
                    const res = await api.setIpsetMode(m.id);
                    if (res && res.ok) {
                      state.ipset = { ...state.ipset, mode: res.mode, lines: res.lines };
                      showToast(`Режим IPSet: ${m.label}`);
                    } else if (res && res.message) {
                      showToast(res.message, 'warn');
                    } else if (res && res.error) {
                      showToast(res.error, 'warn');
                    }
                  } finally {
                    state.ipsetBusy = false;
                    render();
                  }
                },
              },
              m.label
            )
          )
        )
      ),
      el(
        'div',
        { className: 'toggle-row' },
        el(
          'div',
          null,
          el('div', { className: 'toggle-title' }, 'Автоперезапуск при падении winws / winws2'),
          el(
            'div',
            { className: 'toggle-desc' },
            'До 3 попыток повторного запуска при неожиданном завершении процесса'
          )
        ),
        makeSwitch(state.autoRestart, false, () => {
          void persistConfig({ autoRestart: !state.autoRestart });
          render();
        })
      ),
      el(
        'div',
        { className: 'toggle-row' },
        el(
          'div',
          null,
          el('div', { className: 'toggle-title' }, 'Автовосстановление при смене VPN/сети и зависании'),
          el(
            'div',
            { className: 'toggle-desc' },
            'Перезапускает WinDivert и сбрасывает DNS после переподключения VPN или при потере отклика'
          )
        ),
        makeSwitch(state.netWatchdog, false, () => {
          void persistConfig({ netWatchdog: !state.netWatchdog });
          render();
        })
      ),
      el(
        'div',
        { className: 'toggle-row' },
        el(
          'div',
          null,
          el('div', { className: 'toggle-title' }, 'Автопауза при включении VPN (Smart VPN Pause)'),
          el(
            'div',
            { className: 'toggle-desc' },
            'Освобождает WinDivert при запуске Happ / WireGuard / VPN и автоматически возобновляет обход после отключения'
          )
        ),
        makeSwitch(state.vpnAutoPause, false, () => {
          void persistConfig({ vpnAutoPause: !state.vpnAutoPause });
          render();
        })
      ),
      el(
        'div',
        { className: 'toggle-row' },
        el(
          'div',
          null,
          el('div', { className: 'toggle-title' }, 'Автопереключение на резервную стратегию'),
          el(
            'div',
            { className: 'toggle-desc' },
            Array.isArray(state.fallbackStrategies) && state.fallbackStrategies.length > 0
              ? `Если текущая стратегия перестаёт работать, переключится на резерв (сохранено: ${state.fallbackStrategies.length})`
              : 'Если 3 восстановления подряд не помогли, пробует другую рабочую стратегию из пакета'
          )
        ),
        makeSwitch(state.autoFallback, false, () => {
          void persistConfig({ autoFallback: !state.autoFallback });
          render();
        })
      ),
      el('div', { className: 'status-divider' }),
      el(
        'p',
        { className: 'section-desc' },
        'Или укажите собственную папку распакованного релиза вручную'
      ),
      el(
        'div',
        { className: 'field-row' },
        el('input', {
          type: 'text',
          className: 'input',
          value: state.folder,
          placeholder: 'C:\\zapret',
          disabled: isBusy() || isDownloading,
          onInput: (e) => {
            state.folder = e.target.value;
            invalidateSearch();
          },
          onBlur: async () => {
            await persistConfig({ folder: state.folder.trim() });
            await validateFolderLive(state.folder);
            render();
          },
        }),
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-secondary tactile',
            disabled: isBusy() || isDownloading,
            onClick: async () => {
              const res = await api.browseFolder();
              if (res && !res.canceled) {
                await persistConfig({ folder: res.path });
                await validateFolderLive(res.path);
                invalidateSearch();
                render();
              }
            },
          },
          'Выбрать папку…'
        ),
        isDownloading &&
          el(
            'button',
            {
              type: 'button',
              className: 'btn btn-ghost tactile',
              onClick: () => api.cancelDownload(),
            },
            'Отменить'
          ),
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-ghost tactile',
            disabled: state.flowsealUpdateBusy,
            onClick: async () => {
              state.flowsealUpdateBusy = true;
              render();
              try {
                state.updateCheck = await api.checkUpdates();
                if (state.updateCheck && state.updateCheck.ok) {
                  showToast(state.updateCheck.note || 'Проверка Flowseal завершена');
                } else if (state.updateCheck && state.updateCheck.error) {
                  showToast(state.updateCheck.error, 'warn');
                }
              } finally {
                state.flowsealUpdateBusy = false;
                render();
              }
            },
          },
          state.flowsealUpdateBusy ? 'Проверка…' : 'Проверить обновления'
        ),
        state.updateCheck &&
          typeof api.openReleasePage === 'function' &&
          el(
            'button',
            {
              type: 'button',
              className: 'btn btn-ghost tactile',
              onClick: () =>
                void api.openReleasePage(
                  state.updateCheck?.htmlUrl ||
                    'https://github.com/Flowseal/zapret-discord-youtube/releases'
                ),
            },
            'Открыть GitHub'
          )
      ),
      folderPill,
      downloadBox,
      updatePill,
      state.canElevate &&
        el(
          'div',
          { className: 'field-row', style: { marginTop: '14px' } },
          el(
            'span',
            { className: `status-pill ${state.isElevated ? 'ok' : 'warn'}` },
            state.isElevated ? 'Права администратора: активны' : 'Права администратора: отсутствуют'
          ),
          !state.isElevated &&
            el(
              'button',
              {
                type: 'button',
                className: 'btn btn-secondary tactile',
                disabled: state.relaunchBusy,
                onClick: () => void handleRelaunchAdmin(),
              },
              state.relaunchBusy ? 'Запрос UAC…' : 'Перезапустить от имени администратора'
            )
        ),
      el(
        'p',
        { className: 'hint' },
        'Для работы WinDivert и записи в hosts нужны Windows x64 и права администратора.'
      )
    );

    const automationCard = el(
      'section',
      { className: 'card' },
      el('h3', { className: 'section-heading' }, 'Автоматизация и уведомления'),
      el(
        'div',
        { className: 'toggle-row' },
        el(
          'div',
          null,
          el('div', { className: 'toggle-title' }, 'Запускать вместе с Windows'),
          el(
            'div',
            { className: 'toggle-desc' },
            state.autostartSupported
              ? 'Задача в Планировщике заданий с повышенными правами (без окна UAC при входе)'
              : 'Доступно только в Windows'
          )
        ),
        makeSwitch(state.autoStart, !state.autostartSupported, async () => {
          const res = await api.setAutostart(!state.autoStart);
          if (res && res.ok) {
            state.autoStart = res.enabled;
          } else if (res && res.error) {
            state.error = res.error;
          }
          render();
        })
      ),
      el(
        'div',
        { className: 'toggle-row' },
        el(
          'div',
          null,
          el('div', { className: 'toggle-title' }, 'Запускать свёрнутым в трей'),
          el(
            'div',
            { className: 'toggle-desc' },
            'При автозапуске вместе с системой не показывать окно'
          )
        ),
        makeSwitch(state.startMinimized, false, () => {
          void persistConfig({ startMinimized: !state.startMinimized });
          render();
        })
      ),
      el(
        'div',
        { className: 'toggle-row' },
        el(
          'div',
          null,
          el('div', { className: 'toggle-title' }, 'Автоматически включать обход при автозапуске'),
          el(
            'div',
            { className: 'toggle-desc' },
            'Запустит выбранную стратегию и профиль при входе в Windows'
          )
        ),
        makeSwitch(state.autoConnectOnLaunch, false, () => {
          void persistConfig({ autoConnectOnLaunch: !state.autoConnectOnLaunch });
          render();
        })
      ),
      el(
        'div',
        { className: 'toggle-row' },
        el(
          'div',
          null,
          el('div', { className: 'toggle-title' }, 'Системные уведомления'),
          el(
            'div',
            { className: 'toggle-desc' },
            'Уведомлять о завершении фонового подбора, ошибках и горячей клавише'
          )
        ),
        makeSwitch(state.notifications, false, () => {
          void persistConfig({ notifications: !state.notifications });
          render();
        })
      ),
      el('div', { className: 'status-divider' }),
      el(
        'div',
        { className: 'toggle-row' },
        el(
          'div',
          null,
          el('div', { className: 'toggle-title' }, 'Глобальная горячая клавиша'),
          el(
            'div',
            { className: 'toggle-desc' },
            'Мгновенно включает или останавливает обход из любого окна'
          )
        ),
        makeSwitch(state.hotkeyEnabled, false, async () => {
          await persistConfig({ hotkeyEnabled: !state.hotkeyEnabled });
          render();
        })
      ),
      el(
        'div',
        { className: 'field-row', style: { marginTop: '6px' } },
        el(
          'select',
          {
            className: 'hotkey-select',
            disabled: !state.hotkeyEnabled,
            value: state.hotkey,
            onChange: async (e) => {
              await persistConfig({ hotkey: e.target.value });
              render();
            },
          },
          HOTKEY_OPTIONS.map((opt) =>
            el('option', { value: opt.value, selected: state.hotkey === opt.value }, opt.label)
          )
        ),
        state.hotkeyEnabled &&
          el(
            'span',
            { className: `status-pill ${state.hotkeyRegistered ? 'ok' : 'warn'}` },
            state.hotkeyRegistered ? 'Комбинация активна' : 'Не удалось зарегистрировать'
          )
      )
    );

    const uiCard = el(
      'section',
      { className: 'card' },
      el('h3', { className: 'section-heading' }, 'Интерфейс и окно'),
      el(
        'div',
        { className: 'toggle-row' },
        el(
          'div',
          null,
          el('div', { className: 'toggle-title' }, 'Тема оформления'),
          el('div', { className: 'toggle-desc' }, 'Тёмная, светлая или по настройке системы')
        ),
        el(
          'div',
          { className: 'segmented' },
          [
            { id: 'dark', label: 'Тёмная' },
            { id: 'light', label: 'Светлая' },
            { id: 'system', label: 'Система' },
          ].map((t) =>
            el(
              'button',
              {
                type: 'button',
                className: `seg-btn${state.theme === t.id ? ' active' : ''}`,
                onClick: () => {
                  void persistConfig({ theme: t.id });
                  applyThemeAndAccent();
                  render();
                },
              },
              t.label
            )
          )
        )
      ),
      el(
        'div',
        { className: 'toggle-row' },
        el(
          'div',
          null,
          el('div', { className: 'toggle-title' }, 'Цветовой акцент'),
          el('div', { className: 'toggle-desc' }, 'Подсветка кнопок, индикаторов и активного профиля')
        ),
        el(
          'div',
          { className: 'swatch-row' },
          ACCENT_OPTIONS.map((sw) =>
            el('button', {
              type: 'button',
              className: `swatch ${sw.cls}${state.accent === sw.id ? ' active' : ''}`,
              title: sw.label,
              'aria-label': sw.label,
              onClick: () => {
                void persistConfig({ accent: sw.id });
                applyThemeAndAccent();
                render();
              },
            })
          )
        )
      ),
      el(
        'div',
        { className: 'toggle-row' },
        el(
          'div',
          null,
          el('div', { className: 'toggle-title' }, 'Типографика'),
          el('div', { className: 'toggle-desc' }, 'Шрифтовая пара для заголовков и интерфейса')
        ),
        el(
          'div',
          { className: 'seg-group' },
          [
            { id: 'editorial', label: 'Сакура' },
            { id: 'serif', label: 'Антиква' },
            { id: 'modern', label: 'Минимал' },
          ].map((f) =>
            el(
              'button',
              {
                type: 'button',
                className: `seg-btn${(state.fontStyle || 'editorial') === f.id ? ' active' : ''}`,
                onClick: () => {
                  void persistConfig({ fontStyle: f.id });
                  applyThemeAndAccent();
                  render();
                },
              },
              f.label
            )
          )
        )
      ),
      el(
        'div',
        { className: 'toggle-row' },
        el(
          'div',
          null,
          el('div', { className: 'toggle-title' }, 'Лепестки сакуры'),
          el(
            'div',
            { className: 'toggle-desc' },
            'Плавный листопад на фоне (автоматически приостанавливается в трее)'
          )
        ),
        makeSwitch(state.sakuraPetals, false, () => {
          const next = !state.sakuraPetals;
          void persistConfig({ sakuraPetals: next });
          sakuraField.sync();
          render();
        })
      ),
      el(
        'div',
        { className: 'toggle-row' },
        el(
          'div',
          null,
          el('div', { className: 'toggle-title' }, 'Звуковые отклики'),
          el(
            'div',
            { className: 'toggle-desc' },
            'Тихие сигналы при запуске, остановке и завершении подбора'
          )
        ),
        makeSwitch(state.soundEnabled, false, () => {
          const next = !state.soundEnabled;
          void persistConfig({ soundEnabled: next });
          if (next) playCue('done');
          render();
        })
      ),
      el(
        'div',
        { className: 'toggle-row' },
        el(
          'div',
          null,
          el('div', { className: 'toggle-title' }, 'Сворачивать в трей при закрытии'),
          el(
            'div',
            { className: 'toggle-desc' },
            'При нажатии на крестик окно скрывается в системный трей, а обход продолжает работать'
          )
        ),
        makeSwitch(state.minimizeToTray, false, () => {
          void persistConfig({ minimizeToTray: !state.minimizeToTray });
          render();
        })
      ),
      el(
        'div',
        { className: 'toggle-row' },
        el(
          'div',
          null,
          el('div', { className: 'toggle-title' }, 'Уменьшить движение'),
          el('div', { className: 'toggle-desc' }, 'Отключает пружинные переходы и свечение')
        ),
        makeSwitch(state.reducedMotion, false, () => {
          const next = !state.reducedMotion;
          document.body.classList.toggle('reduced-motion', next);
          void persistConfig({ reducedMotion: next });
          sakuraField.sync();
          render();
        })
      ),
      el('div', { className: 'status-divider' }),
      el(
        'div',
        { className: 'field-row' },
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-secondary tactile',
            onClick: async () => {
              const res = await api.exportConfig();
              if (res && res.ok) showToast('Резервная копия настроек сохранена');
            },
          },
          'Экспорт настроек…'
        ),
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-ghost tactile',
            disabled: isBusy(),
            onClick: async () => {
              const res = await api.importConfig();
              if (res && res.ok && res.config) {
                Object.assign(state, res.config);
                if (typeof res.hotkeyRegistered === 'boolean') {
                  state.hotkeyRegistered = res.hotkeyRegistered;
                }
                document.body.classList.toggle('reduced-motion', state.reducedMotion);
                if (state.folder) await validateFolderLive(state.folder);
                showToast('Настройки импортированы');
                render();
              } else if (res && res.error) {
                showToast(res.error, 'warn');
              }
            },
          },
          'Импорт настроек…'
        )
      )
    );

    const upd = state.appUpdateCheck;
    const updProg = state.appUpdateProgress;
    const isUpdDownloading = updProg && updProg.stage === 'downloading';

    const appUpdateCard = el(
      'section',
      { className: 'card' },
      el(
        'div',
        { className: 'panel-header' },
        el('h3', { className: 'section-heading' }, 'Обновление Wakizashi'),
        el('span', { className: 'badge badge-info' }, `v${state.appVersion}`)
      ),
      el(
        'p',
        { className: 'section-desc' },
        'Проверка новых релизов на GitHub с обязательной сверкой SHA256SUMS.txt перед установкой'
      ),
      el(
        'div',
        { className: 'field-row' },
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-secondary tactile',
            disabled: state.appUpdateBusy || isUpdDownloading,
            onClick: async () => {
              state.appUpdateBusy = true;
              render();
              try {
                state.appUpdateCheck = await api.checkAppUpdate();
                if (state.appUpdateCheck && state.appUpdateCheck.ok) {
                  showToast(
                    state.appUpdateCheck.hasUpdate
                      ? `Доступна Wakizashi v${state.appUpdateCheck.latestVersion}`
                      : `Установлена актуальная версия v${state.appUpdateCheck.currentVersion}`
                  );
                } else if (state.appUpdateCheck && state.appUpdateCheck.error) {
                  showToast(state.appUpdateCheck.error, 'warn');
                }
              } finally {
                state.appUpdateBusy = false;
                render();
              }
            },
          },
          state.appUpdateBusy ? 'Проверка…' : 'Проверить обновления приложения'
        ),
        upd &&
          typeof api.openReleasePage === 'function' &&
          el(
            'button',
            {
              type: 'button',
              className: 'btn btn-ghost tactile',
              onClick: () =>
                void api.openReleasePage(
                  upd.releaseUrl || 'https://github.com/zondaxxx/Wakizashi/releases'
                ),
            },
            'Открыть на GitHub'
          ),
        upd &&
          upd.ok &&
          upd.hasUpdate &&
          upd.installerUrl &&
          el(
            'button',
            {
              type: 'button',
              className: 'btn btn-primary tactile',
              disabled: isUpdDownloading,
              onClick: async () => {
                state.appUpdateProgress = { stage: 'downloading', percent: 0, received: 0 };
                render();
                const res = await api.installAppUpdate({
                  installerUrl: upd.installerUrl,
                  installerName: upd.installerName,
                  checksumsUrl: upd.checksumsUrl,
                });
                if (!res || !res.ok) {
                  state.appUpdateProgress = {
                    stage: 'error',
                    error: res?.error || 'Ошибка загрузки обновления',
                  };
                  render();
                }
              },
            },
            `Установить v${upd.latestVersion}`
          )
      ),
      upd &&
        el(
          'div',
          {
            className: `status-pill ${!upd.ok ? 'warn' : upd.hasUpdate ? 'warn' : 'ok'}`,
          },
          !upd.ok
            ? upd.error || 'Не удалось проверить обновления Wakizashi'
            : upd.hasUpdate
            ? `Доступна новая версия Wakizashi v${upd.latestVersion}`
            : `Установлена актуальная версия Wakizashi v${upd.currentVersion}`
        ),
      isUpdDownloading &&
        el(
          'div',
          { className: 'download-box' },
          el(
            'div',
            { className: 'progress-track' },
            el('div', {
              className: 'progress-fill',
              style: { width: `${updProg.percent ?? 100}%` },
            })
          ),
          el(
            'div',
            { className: 'progress-caption' },
            `Загрузка установщика Wakizashi… ${
              updProg.percent !== null ? `${updProg.percent}%` : ''
            }`
          )
        ),
      updProg &&
        updProg.stage === 'error' &&
        el('div', { className: 'status-pill warn' }, updProg.error || 'Ошибка обновления')
    );

    return el(
      'div',
      { className: 'stack' },
      el(
        'header',
        { className: 'page-header' },
        el('h1', { className: 'page-title' }, 'Настройки'),
        el('p', { className: 'page-subtitle' }, 'Движок, автозапуск, горячие клавиши и внешний вид')
      ),
      engineCard,
      automationCard,
      uiCard,
      appUpdateCard
    );
  }

  function buildJournal() {
    const entries = state.logs.slice().reverse();
    return el(
      'div',
      { className: 'stack' },
      el(
        'header',
        { className: 'page-header' },
        el('h1', { className: 'page-title' }, 'Журнал'),
        el('p', { className: 'page-subtitle' }, 'До 100 событий текущей сессии и экспорт отчёта')
      ),
      el(
        'section',
        { className: 'card' },
        el(
          'div',
          { className: 'field-row', style: { marginBottom: '14px' } },
          el(
            'button',
            {
              type: 'button',
              className: 'btn btn-secondary tactile',
              onClick: async () => {
                const res = await api.exportReport({
                  mode: 'text',
                  health: state.healthCheck,
                  conflicts: state.conflicts,
                  logs: state.logs,
                });
                if (res && res.ok && res.report) {
                  await navigator.clipboard.writeText(res.report);
                  state.reportNotice = 'Отчёт скопирован в буфер (пути обезличены)';
                  showToast('Отчёт скопирован в буфер');
                  render();
                }
              },
            },
            'Скопировать отчёт'
          ),
          el(
            'button',
            {
              type: 'button',
              className: 'btn btn-ghost tactile',
              onClick: async () => {
                const res = await api.exportReport({
                  mode: 'save',
                  health: state.healthCheck,
                  conflicts: state.conflicts,
                  logs: state.logs,
                });
                if (res && res.ok) {
                  state.reportNotice = 'Отчёт сохранён в файл';
                  showToast('Отчёт сохранён в файл');
                  render();
                }
              },
            },
            'Сохранить в файл…'
          ),
          entries.length > 0 &&
            el(
              'button',
              {
                type: 'button',
                className: 'btn btn-ghost tactile',
                onClick: () => {
                  state.logs = [];
                  render();
                },
              },
              'Очистить журнал'
            ),
          state.reportNotice && el('span', { className: 'status-pill ok' }, state.reportNotice)
        ),
        entries.length === 0
          ? el('p', { className: 'page-subtitle' }, 'Событий пока нет.')
          : el(
              'div',
              { className: 'journal-list' },
              entries.map((item) =>
                el(
                  'div',
                  { className: 'journal-entry' },
                  el('span', { className: 'journal-time' }, formatTime(item.time)),
                  el('span', null, item.message)
                )
              )
            )
      )
    );
  }

  function patchTelemetryDom() {
    const strip = document.getElementById('telemetry-strip');
    if (!strip || !state.metrics) return false;
    const ram = document.getElementById('telemetry-ram');
    if (ram) {
      ram.textContent = state.metrics.memoryMb !== null ? `${state.metrics.memoryMb} МБ` : '—';
    }
    const cpuWrap = document.getElementById('telemetry-cpu-wrap');
    const cpu = document.getElementById('telemetry-cpu');
    if (cpuWrap && cpu) {
      if (state.metrics.cpuPercent !== null) {
        cpuWrap.style.display = '';
        cpu.textContent = `${state.metrics.cpuPercent}%`;
      } else {
        cpuWrap.style.display = 'none';
      }
    }
    const restarts = document.getElementById('telemetry-restarts');
    if (restarts) {
      if (state.restarts > 0) {
        restarts.style.display = '';
        restarts.textContent = `Перезапусков: ${state.restarts}`;
      } else {
        restarts.style.display = 'none';
      }
    }
    const slot = document.getElementById('telemetry-sparkline-slot');
    if (slot) {
      slot.replaceChildren(buildSparkline(state.metricsHistory));
    }
    return true;
  }

  async function openArgsPreview() {
    const res = await api.previewArgs({
      folder: state.folder,
      profile: state.profile,
      game: state.game,
      strategy: state.manual,
      youtubeWsMode: state.youtubeWsMode,
    });
    if (!res || !res.ok) {
      showToast((res && res.error) || 'Не удалось собрать аргументы.', 'warn');
      return;
    }
    argsTitle.textContent = `${state.manual} · ${getProfileTitle(state.profile)}`;
    argsCode.textContent = `${res.executable} ${res.args.join(' ')}`;
    document.body.classList.add('modal-open');
    argsModal.classList.remove('hidden');
  }

  function closeArgsModal() {
    argsModal.classList.add('hidden');
    if (confirmModal.classList.contains('hidden') && paletteModal.classList.contains('hidden')) {
      document.body.classList.remove('modal-open');
    }
  }

  function buildPaletteCommands() {
    const cmds = [
      { id: 'nav-home', title: 'Перейти: Главная', sub: 'Alt+1', run: () => setPage('home') },
      { id: 'nav-profiles', title: 'Перейти: Профили', sub: 'Alt+2', run: () => setPage('profiles') },
      {
        id: 'nav-diag',
        title: 'Перейти: Диагностика',
        sub: 'Alt+3',
        run: () => setPage('diagnostics'),
      },
      { id: 'nav-set', title: 'Перейти: Настройки', sub: 'Alt+4', run: () => setPage('settings') },
      { id: 'nav-log', title: 'Перейти: Журнал', sub: 'Alt+5', run: () => setPage('journal') },
      {
        id: 'toggle-compact',
        title: state.compactMode ? 'Открыть полное окно' : 'Компактный режим',
        sub: 'Виджет',
        run: () => void toggleCompactMode(),
      },
      {
        id: 'toggle-theme',
        title: 'Переключить тему (Ёдзакура / Ваcи)',
        sub: 'Оформление',
        run: () => {
          const next = document.body.dataset.theme === 'light' ? 'dark' : 'light';
          void persistConfig({ theme: next });
          applyThemeAndAccent();
          render();
        },
      },
      {
        id: 'toggle-petals',
        title: state.sakuraPetals ? 'Скрыть лепестки сакуры' : 'Включить лепестки сакуры',
        sub: 'Анимация',
        run: () => {
          const next = !state.sakuraPetals;
          void persistConfig({ sakuraPetals: next });
          sakuraField.sync();
          render();
        },
      },
    ];

    if (state.status === 'off') {
      const target = state.suggested || state.manual;
      cmds.push({
        id: 'start',
        title: `Запустить (${target})`,
        sub: getProfileTitle(state.profile),
        run: () => requestAction({ type: 'launch', strategy: target }),
      });
      cmds.push({
        id: 'test-fast',
        title: 'Автоподбор (Быстрый)',
        sub: '4 стратегии',
        run: () => {
          void persistConfig({ autotestMode: 'fast' });
          requestAction({ type: 'test' });
        },
      });
      cmds.push({
        id: 'test-full',
        title: 'Автоподбор (Полный)',
        sub: `${getFullModeCount()} стратегий`,
        run: () => {
          void persistConfig({ autotestMode: 'full' });
          requestAction({ type: 'test' });
        },
      });
    } else if (state.status === 'paused') {
      cmds.push({
        id: 'resume',
        title: 'Возобновить обход',
        sub: state.pausedReason || 'Пауза (VPN)',
        run: () => void api.resume(),
      });
      cmds.push({
        id: 'stop',
        title: 'Остановить Zapret',
        sub: state.activeStrategy || '',
        run: () => void stopAction(),
      });
    } else {
      if (state.status === 'active') {
        cmds.push({
          id: 'restart',
          title: 'Переподключить обход (WinDivert + DNS)',
          sub: state.activeStrategy || '',
          run: () => void api.restart(),
        });
      }
      cmds.push({
        id: 'stop',
        title: state.status === 'active' ? 'Остановить Zapret' : 'Отменить операцию',
        sub: state.activeStrategy || '',
        run: () => void stopAction(),
      });
    }

    cmds.push({
      id: 'quick-check',
      title: 'Проверить обход сейчас (YouTube, Discord, голос UDP)',
      sub: 'Быстрая проверка',
      run: () => void runQuickCheck(),
    });

    if (!isBusy()) {
      for (const p of state.profiles) {
        cmds.push({
          id: `prof-${p.id}`,
          title: `Профиль: ${p.title}`,
          sub: p.subtitle,
          run: () => {
            void persistConfig({ profile: p.id });
            invalidateSearch();
            render();
            showToast(`Выбран профиль «${p.title}»`);
          },
        });
      }
    }

    cmds.push({
      id: 'autofix',
      title: 'Автофикс: проверить и исправить обход, превью YouTube и DNS',
      sub: 'Автоисправление проблем',
      run: async () => {
        if (state.compactMode) await toggleCompactMode(false);
        setPage('diagnostics');
        await handleRunAutoFix();
      },
    });

    cmds.push({
      id: 'health',
      title: 'Запустить Health Check окружения',
      sub: 'Диагностика',
      run: async () => {
        if (state.compactMode) await toggleCompactMode(false);
        setPage('diagnostics');
        state.healthBusy = true;
        render();
        state.healthCheck = await api.runHealthCheck({ folder: state.folder });
        if (state.healthCheck && state.healthCheck.conflicts) {
          state.conflicts = state.healthCheck.conflicts;
          updateConflictBanner();
        }
        state.healthBusy = false;
        render();
      },
    });

    cmds.push({
      id: 'conflicts',
      title: 'Проверить сетевые туннели и конфликты (Happ, VPN, DPI)',
      sub: 'Диагностика',
      run: async () => {
        state.conflictDismissed = false;
        if (state.compactMode) await toggleCompactMode(false);
        setPage('diagnostics');
        await refreshConflicts(true);
        render();
      },
    });

    cmds.push({
      id: 'dns-xbox',
      title: 'Включить Xbox DNS (176.99.11.77 · ChatGPT / Claude / Gemini)',
      sub: 'Системный DNS',
      run: async () => {
        const res = await api.applyDns({ presetId: 'xbox-dns' });
        showToast(res?.ok ? 'Включён Xbox DNS' : res?.error || 'Не удалось сменить DNS', res?.ok ? 'ok' : 'warn');
      },
    });

    cmds.push({
      id: 'dns-comss',
      title: 'Включить Comss.one DNS (резерв для нейросетей)',
      sub: 'Системный DNS',
      run: async () => {
        const res = await api.applyDns({ presetId: 'comss-dns' });
        showToast(res?.ok ? 'Включён Comss.one DNS' : res?.error || 'Не удалось сменить DNS', res?.ok ? 'ok' : 'warn');
      },
    });

    cmds.push({
      id: 'dns-auto',
      title: 'Сбросить системный DNS на Авто (DHCP)',
      sub: 'Системный DNS',
      run: async () => {
        const res = await api.applyDns({ presetId: 'auto' });
        showToast(res?.ok ? 'DNS сброшен на Авто (DHCP)' : res?.error || 'Не удалось сбросить DNS', res?.ok ? 'ok' : 'warn');
      },
    });

    cmds.push({
      id: 'dns-probe',
      title: 'Проверить пинг DNS-серверов (Xbox DNS, Comss, Cloudflare)',
      sub: 'Профили',
      run: async () => {
        if (state.compactMode) await toggleCompactMode(false);
        setPage('profiles');
        state.dnsBusy = true;
        render();
        try {
          state.dnsProbe = await api.probeDns();
        } finally {
          state.dnsBusy = false;
          render();
        }
      },
    });

    cmds.push({
      id: 'ytimg-fix',
      title: 'Доп. проверка YouTube: превью (i.ytimg.com)',
      sub: 'Discussion #19465',
      run: async () => {
        if (state.compactMode) await toggleCompactMode(false);
        setPage('diagnostics');
        await runYtimgScan();
      },
    });

    cmds.push({
      id: 'reset-windivert',
      title: 'Аварийный сброс WinDivert и кэша DNS',
      sub: 'Диагностика',
      run: async () => {
        const res = await api.resetNetwork();
        showToast(res && res.ok ? 'WinDivert и DNS сброшены' : res?.error || 'Не выполнено', res?.ok ? 'ok' : 'warn');
      },
    });

    cmds.push({
      id: 'app-update',
      title: 'Проверить обновления Wakizashi на GitHub',
      sub: `v${state.appVersion}`,
      run: async () => {
        if (state.compactMode) await toggleCompactMode(false);
        setPage('settings');
        state.appUpdateBusy = true;
        render();
        try {
          state.appUpdateCheck = await api.checkAppUpdate();
        } finally {
          state.appUpdateBusy = false;
          render();
        }
      },
    });

    cmds.push({
      id: 'legacy-1-10-4',
      title: 'Переключить / скачать старые стратегии Flowseal 1.10.4',
      sub: 'winws.exe',
      run: async () => {
        if (state.compactMode) await toggleCompactMode(false);
        setPage('settings');
        const rel = (state.releases || []).find((r) => r.id === '1.10.4');
        if (rel && rel.installed) {
          await handleActivateRelease('1.10.4');
        } else {
          await handleDownloadRelease('1.10.4');
        }
      },
    });

    cmds.push({
      id: 'args',
      title: 'Показать аргументы winws / winws2',
      sub: state.manual,
      run: () => void openArgsPreview(),
    });

    cmds.push({
      id: 'copy-report',
      title: 'Скопировать диагностический отчёт',
      sub: 'Буфер обмена',
      run: async () => {
        const res = await api.exportReport({
          mode: 'text',
          health: state.healthCheck,
          conflicts: state.conflicts,
          logs: state.logs,
        });
        if (res && res.ok && res.report) {
          await navigator.clipboard.writeText(res.report);
          showToast('Отчёт скопирован в буфер');
        }
      },
    });

    return cmds;
  }

  function renderPaletteList() {
    const q = (paletteInput.value || '').trim().toLowerCase();
    const all = buildPaletteCommands();
    paletteItems = q
      ? all.filter(
          (c) => c.title.toLowerCase().includes(q) || (c.sub && c.sub.toLowerCase().includes(q))
        )
      : all;
    if (paletteIndex >= paletteItems.length) paletteIndex = 0;

    if (paletteItems.length === 0) {
      paletteList.replaceChildren(el('div', { className: 'palette-empty' }, 'Команды не найдены'));
      return;
    }

    paletteList.replaceChildren(
      ...paletteItems.map((item, idx) =>
        el(
          'button',
          {
            type: 'button',
            className: `palette-item${idx === paletteIndex ? ' selected' : ''}`,
            onClick: () => {
              closePalette();
              item.run();
            },
          },
          el('span', null, item.title),
          item.sub && el('span', { className: 'palette-sub' }, item.sub)
        )
      )
    );
  }

  function openPalette() {
    if (!paletteModal) return;
    paletteIndex = 0;
    paletteInput.value = '';
    document.body.classList.add('modal-open');
    paletteModal.classList.remove('hidden');
    renderPaletteList();
    requestAnimationFrame(() => paletteInput.focus());
  }

  function closePalette() {
    paletteModal.classList.add('hidden');
    if (confirmModal.classList.contains('hidden') && argsModal.classList.contains('hidden')) {
      document.body.classList.remove('modal-open');
    }
  }

  function updateModeBadge() {
    const ok = Boolean(state.folderStatus && state.folderStatus.ok);
    modeBadge.classList.toggle('real', ok);
    modeBadgeText.textContent = ok
      ? `${state.folderStatus.version} · ${state.folderStatus.executable.replace('.exe', '')}`
      : 'Релиз не выбран';
  }

  function updateAdminBanner() {
    const show = state.canElevate && !state.isElevated && !state.compactMode;
    adminBanner.classList.toggle('hidden', !show);
  }

  function updateErrorBanner() {
    if (state.error) {
      errorBannerText.textContent = state.error;
      errorBanner.classList.remove('hidden');
    } else {
      errorBanner.classList.add('hidden');
    }
  }

  function updateAmbientStatus() {
    document.body.dataset.status = state.status;
    document.body.dataset.platform = state.platform;
  }

  function syncUptimeTicker() {
    if (uptimeTimer) {
      clearInterval(uptimeTimer);
      uptimeTimer = null;
    }
    if (state.status === 'active' && (state.page === 'home' || state.compactMode)) {
      uptimeTimer = setInterval(() => {
        const meta = document.getElementById('live-status-meta');
        if (meta && state.status === 'active') {
          if (state.compactMode) {
            meta.textContent = `${state.activeStrategy || '—'} · ${formatDuration(state.startedAt)}`;
          } else {
            const pidPart = state.pid > 0 ? ` · PID ${state.pid}` : '';
            meta.textContent = `${getProfileTitle(state.profile)} · ${
              state.activeStrategy || '—'
            } · ${formatDuration(state.startedAt)}${pidPart}`;
          }
        }
      }, 1000);
    }
  }

  function updateConflictBanner() {
    if (!conflictBanner || !conflictBannerText) return;
    const show = Boolean(
      state.conflicts &&
        state.conflicts.hasConflicts &&
        !state.conflictDismissed &&
        !state.compactMode
    );
    if (show) {
      conflictBannerText.textContent = `Обнаружены туннели или конфликтующие приложения (${state.conflicts.summary}) — могут мешать работе Zapret.`;
    }
    conflictBanner.classList.toggle('hidden', !show);
  }

  function render() {
    applyThemeAndAccent();
    updateAmbientStatus();
    updateModeBadge();
    updateAdminBanner();
    updateConflictBanner();
    updateErrorBanner();

    let view;
    if (state.compactMode) {
      view = buildCompactWidget();
    } else if (state.page === 'home') view = buildHome();
    else if (state.page === 'profiles') view = buildProfiles();
    else if (state.page === 'diagnostics') view = buildDiagnostics();
    else if (state.page === 'settings') view = buildSettings();
    else view = buildJournal();

    if (!state.compactMode && lastPageRendered !== state.page && !state.reducedMotion) {
      view.classList.add('page-enter');
    }
    lastPageRendered = state.compactMode ? '__compact__' : state.page;

    pageRoot.replaceChildren(view);
    syncUptimeTicker();
  }

  navList.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => setPage(btn.dataset.page));
  });

  document.querySelectorAll('[data-win]').forEach((btn) => {
    btn.addEventListener('click', () => api.windowAction(btn.dataset.win));
  });

  if (compactToggleBtn) {
    compactToggleBtn.addEventListener('click', () => {
      void toggleCompactMode();
    });
  }

  adminRelaunchBtn.addEventListener('click', () => {
    void handleRelaunchAdmin();
  });

  if (conflictRecheckBtn) {
    conflictRecheckBtn.addEventListener('click', () => {
      void refreshConflicts(true).then(() => render());
    });
  }
  if (conflictOpenDiagBtn) {
    conflictOpenDiagBtn.addEventListener('click', () => {
      setPage('diagnostics');
    });
  }
  if (conflictDismissBtn) {
    conflictDismissBtn.addEventListener('click', () => {
      state.conflictDismissed = true;
      updateConflictBanner();
    });
  }

  errorBannerClose.addEventListener('click', () => {
    state.error = null;
    updateErrorBanner();
  });

  confirmCancel.addEventListener('click', closeModal);
  confirmModal.addEventListener('click', (e) => {
    if (e.target === confirmModal) closeModal();
  });
  confirmOk.addEventListener('click', () => {
    const action = state.pendingAction;
    closeModal();
    if (action) executeAction(action);
  });

  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (paletteModal.classList.contains('hidden')) openPalette();
      else closePalette();
      return;
    }

    if (e.key === 'Escape') {
      if (!paletteModal.classList.contains('hidden')) {
        closePalette();
        return;
      }
      if (!argsModal.classList.contains('hidden')) {
        closeArgsModal();
        return;
      }
      if (!confirmModal.classList.contains('hidden')) {
        closeModal();
        return;
      }
    }

    if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !state.compactMode) {
      const pages = ['home', 'profiles', 'diagnostics', 'settings', 'journal'];
      const idx = Number(e.key) - 1;
      if (idx >= 0 && idx < pages.length) {
        e.preventDefault();
        setPage(pages[idx]);
      }
    }
  });

  if (cmdTriggerBtn) {
    cmdTriggerBtn.addEventListener('click', openPalette);
  }
  if (paletteModal) {
    paletteModal.addEventListener('click', (e) => {
      if (e.target === paletteModal) closePalette();
    });
    paletteInput.addEventListener('input', () => {
      paletteIndex = 0;
      renderPaletteList();
    });
    paletteInput.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (paletteItems.length > 0) {
          paletteIndex = (paletteIndex + 1) % paletteItems.length;
          renderPaletteList();
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (paletteItems.length > 0) {
          paletteIndex = (paletteIndex - 1 + paletteItems.length) % paletteItems.length;
          renderPaletteList();
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const item = paletteItems[paletteIndex];
        if (item) {
          closePalette();
          item.run();
        }
      }
    });
  }

  if (argsModal) {
    argsModal.addEventListener('click', (e) => {
      if (e.target === argsModal) closeArgsModal();
    });
    argsClose.addEventListener('click', closeArgsModal);
    argsCopy.addEventListener('click', async () => {
      await navigator.clipboard.writeText(argsCode.textContent || '');
      showToast('Аргументы скопированы');
    });
  }

  api.onEvent((ev) => {
    if (!ev || !ev.type) return;
    if (ev.type === 'progress') {
      if (state.status !== 'stopping') {
        state.status = 'testing';
        state.progress = { index: ev.index, total: ev.total, strategy: ev.strategy };
      }
      render();
    } else if (ev.type === 'trial') {
      state.trials.push(ev.trial);
      render();
    } else if (ev.type === 'log') {
      if (state.logs.length >= 100) state.logs.shift();
      state.logs.push({ time: ev.time, message: ev.message });
      if (state.page === 'journal' && !state.compactMode) render();
    } else if (ev.type === 'metrics') {
      state.metrics = {
        memoryMb: ev.memoryMb,
        cpuPercent: ev.cpuPercent,
        uptimeSec: ev.uptimeSec,
        restarts: ev.restarts || 0,
      };
      if (typeof ev.memoryMb === 'number') {
        state.metricsHistory.push(ev.memoryMb);
        if (state.metricsHistory.length > 20) state.metricsHistory.shift();
      }
      if (state.page === 'home' || state.compactMode) {
        if (!patchTelemetryDom()) {
          render();
        }
      }
    } else if (ev.type === 'restarting') {
      state.status = 'restarting';
      state.restarts = ev.attempt || state.restarts + 1;
      render();
    } else if (ev.type === 'done') {
      if (state.status !== 'stopping') {
        state.suggested = ev.recommended;
      }
      state.status = 'off';
      state.progress = null;
      playCue('done');
      render();
    } else if (ev.type === 'active') {
      if (state.status !== 'stopping') {
        state.status = 'active';
        state.pausedReason = null;
        state.pid = ev.pid || 0;
        state.startedAt = ev.startedAt || Date.now();
        state.activeStrategy = ev.strategy || state.activeStrategy;
        state.restarts = ev.restarts || 0;
        playCue('start');
      }
      render();
      if (state.status === 'active') {
        sakuraField.burst();
      }
    } else if (ev.type === 'paused') {
      if (state.status !== 'stopping') {
        state.status = 'paused';
        state.pausedReason = ev.reason || 'VPN';
        state.pid = 0;
        state.startedAt = null;
        state.metrics = null;
        state.metricsHistory = [];
      }
      render();
    } else if (ev.type === 'quickCheck') {
      state.quickCheck = { checkedAt: ev.checkedAt, strategy: ev.strategy, checks: ev.checks };
      if (state.page === 'home' && !state.compactMode) render();
    } else if (ev.type === 'appUpdate') {
      state.appUpdateProgress = ev;
      if (state.page === 'settings' && !state.compactMode) render();
    } else if (ev.type === 'stopped') {
      state.status = 'off';
      state.pausedReason = null;
      state.pid = 0;
      state.startedAt = null;
      state.progress = null;
      state.metrics = null;
      state.metricsHistory = [];
      playCue('stop');
      render();
    } else if (ev.type === 'error') {
      state.status = 'off';
      state.pausedReason = null;
      state.pid = 0;
      state.startedAt = null;
      state.progress = null;
      state.metrics = null;
      state.metricsHistory = [];
      state.error = ev.message;
      playCue('error');
      render();
    } else if (ev.type === 'download') {
      state.downloadState = ev;
      if (state.page === 'settings' && !state.compactMode) render();
    } else if (ev.type === 'conflicts' && ev.conflicts) {
      state.conflicts = ev.conflicts;
      updateConflictBanner();
    } else if (ev.type === 'autoFixProgress') {
      state.autoFixProgress = ev;
      if (state.page === 'diagnostics' && !state.compactMode) render();
    } else if (ev.type === 'dns' && ev.dnsStatus) {
      state.dnsStatus = ev.dnsStatus;
      if (state.page === 'profiles' && !state.compactMode) render();
    } else if (ev.type === 'tgProxy' && ev.tgProxy) {
      state.tgProxy = ev.tgProxy;
      if (state.page === 'profiles' && !state.compactMode) render();
    } else if (ev.type === 'aiHosts' && ev.aiHostsStatus) {
      state.aiHostsStatus = ev.aiHostsStatus;
      if (state.page === 'profiles' && !state.compactMode) render();
    } else if (ev.type === 'config' && ev.config) {
      Object.assign(state, ev.config);
      render();
    }
  });

  async function bootstrap() {
    const info = await api.init();
    state.platform = info.platform || 'win32';
    state.appVersion = info.appVersion || state.appVersion;
    state.version = info.version || '2.0.0';
    state.domainPresets = info.domainPresets || state.domainPresets;
    state.dnsPresets = Array.isArray(info.dnsPresets) ? info.dnsPresets : [];
    state.dnsStatus = info.dnsStatus || state.dnsStatus;
    state.defaultStrategies = info.defaultStrategies || state.defaultStrategies;
    state.strategies = info.strategies || state.strategies;
    state.releases = Array.isArray(info.releases) ? info.releases : [];
    state.ytimgHostsStatus = info.ytimgHostsStatus || state.ytimgHostsStatus;
    state.aiHostsStatus = info.aiHostsStatus || state.aiHostsStatus;
    state.tgProxy = info.tgProxy || state.tgProxy;
    state.ipset = info.ipset || state.ipset;
    state.profiles = info.profiles || state.profiles;
    state.isElevated = Boolean(info.isElevated);
    state.canElevate = Boolean(info.canElevate);
    state.autostartSupported = Boolean(info.autostartStatus && info.autostartStatus.supported);
    state.hotkeyRegistered = Boolean(info.hotkeyRegistered);

    if (info.config) {
      state.folder = info.config.folder || '';
      state.profile = info.config.profile || 'all';
      state.game = info.config.game || '';
      state.manual = info.config.manual || state.manual;
      state.autotestMode = info.config.autotestMode || 'fast';
      state.youtubeWsMode = info.config.youtubeWsMode || 'ws-disorder';
      state.discordVoiceBoost =
        typeof info.config.discordVoiceBoost === 'boolean' ? info.config.discordVoiceBoost : true;
      state.tgProxyEnabled =
        typeof info.config.tgProxyEnabled === 'boolean' ? info.config.tgProxyEnabled : true;
      state.tgProxyPort = info.config.tgProxyPort || 1443;
      state.tgProxySecret = info.config.tgProxySecret || '';
      state.reducedMotion = Boolean(info.config.reducedMotion);
      state.minimizeToTray =
        typeof info.config.minimizeToTray === 'boolean' ? info.config.minimizeToTray : true;
      state.autoRestart =
        typeof info.config.autoRestart === 'boolean' ? info.config.autoRestart : true;
      state.netWatchdog =
        typeof info.config.netWatchdog === 'boolean' ? info.config.netWatchdog : true;
      state.vpnAutoPause =
        typeof info.config.vpnAutoPause === 'boolean' ? info.config.vpnAutoPause : true;
      state.autoFallback =
        typeof info.config.autoFallback === 'boolean' ? info.config.autoFallback : true;
      state.fallbackStrategies = Array.isArray(info.config.fallbackStrategies)
        ? info.config.fallbackStrategies
        : [];
      state.autoStart = Boolean(info.config.autoStart);
      state.startMinimized = Boolean(info.config.startMinimized);
      state.autoConnectOnLaunch = Boolean(info.config.autoConnectOnLaunch);
      state.hotkeyEnabled =
        typeof info.config.hotkeyEnabled === 'boolean' ? info.config.hotkeyEnabled : true;
      state.hotkey = info.config.hotkey || state.hotkey;
      state.notifications =
        typeof info.config.notifications === 'boolean' ? info.config.notifications : true;
      state.theme = info.config.theme || 'dark';
      state.accent = LEGACY_ACCENT_MAP[info.config.accent] || info.config.accent || 'sakura';
      state.fontStyle = info.config.fontStyle || 'editorial';
      state.sakuraPetals =
        typeof info.config.sakuraPetals === 'boolean' ? info.config.sakuraPetals : true;
      state.soundEnabled = Boolean(info.config.soundEnabled);
      state.compactMode = Boolean(info.config.compactMode);
      state.gamePresets = Array.isArray(info.config.gamePresets) ? info.config.gamePresets : [];
    }

    document.body.classList.toggle('reduced-motion', state.reducedMotion);

    if (info.snapshot) {
      state.status = info.snapshot.status || 'off';
      state.pausedReason = info.snapshot.pausedReason || null;
      state.quickCheck = info.snapshot.lastQuickCheck || null;
      state.pid = info.snapshot.pid || 0;
      state.startedAt = info.snapshot.startedAt || null;
      state.activeStrategy = info.snapshot.strategy || null;
      state.trials = info.snapshot.trials || [];
      state.suggested = info.snapshot.recommended || null;
      state.logs = info.snapshot.logs || [];
      state.restarts = info.snapshot.restarts || 0;
      state.metrics = info.snapshot.metrics || null;
    }

    if (state.folder) {
      await validateFolderLive(state.folder);
    }

    render();
    if (!state.compactMode) {
      requestAnimationFrame(() => syncNavPill(true));
    }
    if (state.platform === 'win32') {
      void refreshConflicts(false);
    }
  }

  bootstrap().catch((err) => {
    state.error = err ? err.message : String(err);
    render();
  });
})();
