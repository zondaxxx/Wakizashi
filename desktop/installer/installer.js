'use strict';

(() => {
  const api = window.installerApi;
  const root = document.getElementById('installer-root');
  const btnMin = document.getElementById('btn-min');
  const btnClose = document.getElementById('btn-close');
  const sakuraCanvas = document.getElementById('sakura-canvas');

  const state = {
    view: 'setup', // 'setup' | 'installing' | 'done'
    version: '1.3.0',
    installDir: 'C:\\Program Files\\Wakizashi',
    releases: [
      {
        id: '2.0.0',
        label: 'Flowseal 2.0.0',
        badge: 'Новый · winws2',
        description: 'Актуальная ветка на winws2 + Lua и YouTube WS',
      },
      {
        id: '1.10.4',
        label: 'Flowseal 1.10.4',
        badge: 'Классика · winws',
        description: 'Последняя стабильная ветка 1.x со старыми стратегиями',
      },
      {
        id: '1.9.9d',
        label: 'Flowseal 1.9.9d',
        badge: 'Архив · winws',
        description: 'Ранние стратегии 1.9.x для проблемных провайдеров',
      },
    ],
    selectedReleases: new Set(['2.0.0']),
    createShortcuts: true,
    enableAutostart: false,
    enableAutoFix: true,
    progress: {
      stage: 'prepare',
      percent: 0,
      headline: 'Подготовка установки…',
      detail: '',
    },
    result: null,
    error: null,
  };

  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (k === 'className') node.className = v;
        else if (k === 'disabled') node.disabled = Boolean(v);
        else if (k === 'checked') node.checked = Boolean(v);
        else if (k === 'style' && v && typeof v === 'object') Object.assign(node.style, v);
        else if (k.startsWith('on') && typeof v === 'function') {
          node.addEventListener(k.slice(2).toLowerCase(), v);
        } else if (v !== null && v !== undefined && v !== false) {
          node.setAttribute(k, String(v));
        }
      }
    }
    const append = (c) => {
      if (c === null || c === undefined || c === false) return;
      if (Array.isArray(c)) c.forEach(append);
      else if (c instanceof Node) node.appendChild(c);
      else node.appendChild(document.createTextNode(String(c)));
    };
    children.forEach(append);
    return node;
  }

  function svgEl(nodes, viewBox = '0 0 24 24', w = '24', h = '24', cls = '') {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', viewBox);
    svg.setAttribute('width', w);
    svg.setAttribute('height', h);
    svg.setAttribute('fill', 'none');
    svg.setAttribute('aria-hidden', 'true');
    if (cls) svg.setAttribute('class', cls);
    for (const spec of nodes) {
      const child = document.createElementNS('http://www.w3.org/2000/svg', spec.tag || 'path');
      for (const [k, v] of Object.entries(spec)) {
        if (k !== 'tag') child.setAttribute(k, v);
      }
      svg.appendChild(child);
    }
    return svg;
  }

  function buildEnsoOrb(busy = false) {
    const ringSvg = svgEl(
      [
        {
          d: 'M30 4.2 C44.5 4.2 55.6 15.3 55.8 29.8 C56.0 44.6 44.3 55.8 29.5 55.6 C14.6 55.4 4.2 44.2 4.6 29.6 C4.9 18.8 11.4 10.1 20.8 6.4 C22.1 5.9 23.0 7.6 21.8 8.6 C13.8 12.2 8.7 19.8 8.5 29.4 C8.3 41.6 17.5 51.4 29.8 51.6 C42.4 51.8 52.1 42.2 52.0 29.6 C51.9 16.9 42.2 7.2 29.8 6.8 C27.8 6.7 28.0 4.2 30 4.2 Z',
          class: 'enso-brush-path',
        },
        { tag: 'circle', cx: '25.2', cy: '5.9', r: '1.35', class: 'enso-brush-path' },
      ],
      '0 0 60 60',
      '56',
      '56',
      'enso-ring-svg'
    );
    const petalD =
      'M0 0 C -2.1 -2.4, -4.1 -5.8, -2.6 -8.8 C -1.5 -10.2, -0.6 -9.6, 0 -8.0 C 0.6 -9.6, 1.5 -10.2, 2.6 -8.8 C 4.1 -5.8, 2.1 -2.4, 0 0 Z';
    const sakuraSvg = svgEl(
      [
        { d: petalD, fill: 'currentColor', transform: 'translate(12 12) rotate(0)' },
        { d: petalD, fill: 'currentColor', transform: 'translate(12 12) rotate(72)' },
        { d: petalD, fill: 'currentColor', transform: 'translate(12 12) rotate(144)' },
        { d: petalD, fill: 'currentColor', transform: 'translate(12 12) rotate(216)' },
        { d: petalD, fill: 'currentColor', transform: 'translate(12 12) rotate(288)' },
        { tag: 'circle', cx: '12', cy: '12', r: '1.75', fill: '#f7d07a' },
      ],
      '0 0 24 24',
      '24',
      '24',
      'enso-sakura'
    );
    return el('div', { className: `enso-orb${busy ? ' is-busy' : ''}` }, ringSvg, sakuraSvg);
  }

  // Lightweight 3-layer drifting Hanafubuki canvas
  class PetalCanvas {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas ? canvas.getContext('2d') : null;
      this.petals = [];
      this.lastTs = 0;
      if (this.canvas && this.ctx) {
        this.resize();
        window.addEventListener('resize', () => this.resize());
        for (let i = 0; i < 18; i += 1) {
          this.petals.push(this.makePetal(false));
        }
        this.lastTs = performance.now();
        requestAnimationFrame((ts) => this.tick(ts));
      }
    }

    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.w = window.innerWidth || 780;
      this.h = window.innerHeight || 560;
      this.canvas.width = Math.max(1, Math.floor(this.w * dpr));
      this.canvas.height = Math.max(1, Math.floor(this.h * dpr));
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    makePetal(fromTop = true, custom = null) {
      const layer = custom?.layer ?? (Math.random() < 0.35 ? 0 : Math.random() < 0.78 ? 1 : 2);
      const scale = layer === 0 ? 0.7 : layer === 1 ? 1.0 : 1.32;
      return {
        layer,
        scale,
        x: custom?.x ?? Math.random() * ((this.w || 780) + 120) - 40,
        y: custom?.y ?? (fromTop ? -14 - Math.random() * 35 : Math.random() * (this.h || 560)),
        vx: custom?.vx ?? (-0.32 - Math.random() * 0.42) * scale,
        vy: custom?.vy ?? (0.45 + Math.random() * 0.52) * scale,
        size: (5 + Math.random() * 4) * scale,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.03,
        phase: Math.random() * Math.PI * 2,
        vPhase: 0.02 + Math.random() * 0.025,
        alpha: layer === 0 ? 0.25 : layer === 1 ? 0.46 : 0.68,
        ttl: custom?.ttl ?? Infinity,
      };
    }

    burst(cx = 64, cy = 84) {
      for (let i = 0; i < 28; i += 1) {
        const angle = (Math.PI * 2 * i) / 28 + Math.random() * 0.2;
        const speed = 1.2 + Math.random() * 2.2;
        this.petals.push(
          this.makePetal(false, {
            layer: i % 2 === 0 ? 2 : 1,
            x: cx,
            y: cy,
            vx: Math.cos(angle) * speed - 0.25,
            vy: Math.sin(angle) * speed * 0.7 + 0.3,
            ttl: 180,
          })
        );
      }
    }

    tick(ts) {
      const dt = Math.min((ts - this.lastTs) / 16.67, 2.5);
      this.lastTs = ts;
      const ctx = this.ctx;
      if (!ctx) return;
      ctx.clearRect(0, 0, this.w, this.h);

      for (let i = this.petals.length - 1; i >= 0; i -= 1) {
        const p = this.petals[i];
        p.phase += p.vPhase * dt;
        p.x += (p.vx + Math.sin(p.phase) * 0.35 * p.scale) * dt;
        p.y += p.vy * dt;
        p.rot += p.vRot * dt;
        if (Number.isFinite(p.ttl)) {
          p.ttl -= dt;
          if (p.ttl <= 0) {
            this.petals.splice(i, 1);
            continue;
          }
        }
        if (p.y > this.h + 24 || p.x < -80 || p.x > this.w + 80) {
          if (this.petals.length > 18) {
            this.petals.splice(i, 1);
            continue;
          }
          Object.assign(p, this.makePetal(true));
        }

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.scale(1, 0.3 + 0.7 * Math.abs(Math.cos(p.phase)));
        const s = p.size;
        ctx.beginPath();
        ctx.moveTo(0, s * 0.78);
        ctx.bezierCurveTo(-s * 0.85, s * 0.25, -s * 0.78, -s * 0.62, -s * 0.2, -s * 0.88);
        ctx.lineTo(0, -s * 0.6);
        ctx.lineTo(s * 0.2, -s * 0.88);
        ctx.bezierCurveTo(s * 0.78, -s * 0.62, s * 0.85, s * 0.25, 0, s * 0.78);
        ctx.closePath();

        const fade = Number.isFinite(p.ttl) ? Math.min(1, p.ttl / 45) : 1;
        const grad = ctx.createLinearGradient(0, -s, 0, s * 0.8);
        grad.addColorStop(0, `rgba(255, 240, 246, ${p.alpha * fade})`);
        grad.addColorStop(1, `rgba(229, 115, 153, ${p.alpha * 0.88 * fade})`);
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.restore();
      }

      requestAnimationFrame((nextTs) => this.tick(nextTs));
    }
  }

  const petalCanvas = new PetalCanvas(sakuraCanvas);

  async function startInstall() {
    if (!api || typeof api.startInstall !== 'function') {
      state.error = 'Мост установщика недоступен. Перезапустите установщик.';
      render();
      return;
    }
    state.error = null;
    state.view = 'installing';
    state.progress = {
      stage: 'prepare',
      percent: 4,
      headline: 'Подготовка установки…',
      detail: state.installDir,
    };
    render();

    try {
      const res = await api.startInstall({
        installDir: state.installDir,
        selectedReleases: [...state.selectedReleases],
        createDesktopShortcut: state.createShortcuts,
        createStartMenuShortcut: state.createShortcuts,
        enableAutostart: state.enableAutostart,
        enableAutoFix: state.enableAutoFix,
      });

      if (res && res.ok) {
        state.result = res;
        state.view = 'done';
        petalCanvas.burst(68, 92);
      } else {
        state.view = 'setup';
        state.error = (res && res.error) || 'Установка не завершена.';
      }
    } catch (err) {
      state.view = 'setup';
      state.error = `Ошибка установки: ${err && err.message ? err.message : String(err)}`;
    }
    render();
  }

  function renderSetup() {
    return [
      el(
        'div',
        { className: 'hero-row' },
        buildEnsoOrb(false),
        el(
          'div',
          null,
          el('h1', { className: 'hero-title' }, 'Wakizashi'),
          el(
            'p',
            { className: 'hero-sub' },
            el('span', { className: 'kanji-tag' }, '脇差'),
            `v${state.version} · Установка приложения и загрузка стратегий с GitHub`
          )
        )
      ),
      el(
        'section',
        { className: 'card' },
        el('div', { className: 'section-label' }, 'Папка установки'),
        el(
          'div',
          { className: 'path-row' },
          el('input', {
            type: 'text',
            className: 'input',
            value: state.installDir,
            onInput: (e) => {
              state.installDir = e.target.value;
            },
          }),
          el(
            'button',
            {
              type: 'button',
              className: 'btn',
              onClick: async () => {
                if (!api || typeof api.browseDir !== 'function') return;
                try {
                  const res = await api.browseDir();
                  if (res && !res.canceled && res.path) {
                    state.installDir = res.path;
                    render();
                  }
                } catch (err) {
                  state.error = `Не удалось выбрать папку: ${err && err.message ? err.message : String(err)}`;
                  render();
                }
              },
            },
            'Обзор…'
          )
        )
      ),
      el(
        'section',
        { className: 'card' },
        el(
          'div',
          { className: 'section-label' },
          'Докачать пакеты стратегий Flowseal сразу (SHA-256 проверка)'
        ),
        el(
          'div',
          { className: 'packs-grid' },
          state.releases.map((rel) => {
            const checked = state.selectedReleases.has(rel.id);
            return el(
              'button',
              {
                type: 'button',
                className: `pack-card${checked ? ' checked' : ''}`,
                onClick: () => {
                  if (state.selectedReleases.has(rel.id)) {
                    state.selectedReleases.delete(rel.id);
                  } else {
                    state.selectedReleases.add(rel.id);
                  }
                  render();
                },
              },
              el(
                'div',
                { className: 'pack-top' },
                el('span', { className: 'pack-title' }, rel.label),
                el('span', { className: 'pack-check' }, checked ? '✓' : '')
              ),
              el('span', { className: 'pack-badge' }, rel.badge),
              el('div', { className: 'pack-desc' }, rel.description)
            );
          })
        )
      ),
      el(
        'div',
        { className: 'options-row' },
        el(
          'label',
          { className: 'check-pill' },
          el('input', {
            type: 'checkbox',
            checked: state.createShortcuts,
            onChange: (e) => {
              state.createShortcuts = e.target.checked;
            },
          }),
          'Создать ярлыки (Рабочий стол и Пуск)'
        ),
        el(
          'label',
          { className: 'check-pill' },
          el('input', {
            type: 'checkbox',
            checked: state.enableAutostart,
            onChange: (e) => {
              state.enableAutostart = e.target.checked;
            },
          }),
          'Автозапуск вместе с Windows (без UAC)'
        ),
        el(
          'label',
          { className: 'check-pill' },
          el('input', {
            type: 'checkbox',
            checked: state.enableAutoFix,
            onChange: (e) => {
              state.enableAutoFix = e.target.checked;
            },
          }),
          'Автопроверка и автофикс сети (стратегия, hosts превью, DNS для ИИ)'
        )
      ),
      state.error && el('div', { className: 'error-note' }, state.error),
      el(
        'div',
        { className: 'footer-row' },
        el(
          'span',
          { className: 'hero-sub' },
          state.selectedReleases.size > 0
            ? `Будет скачано пакетов: ${state.selectedReleases.size}`
            : 'Без предзагрузки стратегий (можно скачать позже в настройках)'
        ),
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-primary',
            onClick: () => void startInstall(),
          },
          'Установить Wakizashi'
        )
      ),
    ];
  }

  function renderInstalling() {
    const p = state.progress || {};
    const stageOrder = ['prepare', 'copying', 'fetching', 'verifying', 'registering', 'done'];
    const curIdx = Math.max(0, stageOrder.indexOf(p.stage));
    const stepDefs = [
      { id: 'prepare', label: 'Остановка старых процессов' },
      { id: 'copying', label: 'Копирование Wakizashi' },
      { id: 'fetching', label: 'Загрузка стратегий с GitHub' },
      ...(state.enableAutoFix
        ? [{ id: 'verifying', label: 'Проверка и автофикс сети' }]
        : []),
      { id: 'registering', label: 'Ярлыки и регистрация Windows' },
    ];

    return [
      el(
        'div',
        { className: 'hero-row' },
        buildEnsoOrb(true),
        el(
          'div',
          null,
          el('h1', { className: 'hero-title' }, 'Установка…'),
          el('p', { className: 'hero-sub' }, p.headline || 'Подготовка…')
        )
      ),
      el(
        'section',
        { className: 'card progress-card' },
        el(
          'div',
          { className: 'progress-head' },
          el('span', null, p.detail || ''),
          el('span', { className: 'pct-big' }, `${p.percent ?? 0}%`)
        ),
        el(
          'div',
          { className: 'progress-track' },
          el('div', { className: 'progress-fill', style: { width: `${p.percent ?? 0}%` } })
        ),
        el(
          'div',
          { className: 'steps-list' },
          stepDefs.map((s) => {
            const sIdx = stageOrder.indexOf(s.id);
            const cls = sIdx < curIdx ? 'step-chip done' : sIdx === curIdx ? 'step-chip active' : 'step-chip';
            return el('div', { className: cls }, el('span', { className: 'step-dot' }), s.label);
          })
        )
      ),
      el(
        'div',
        { className: 'footer-row' },
        el('span', { className: 'hero-sub' }, state.installDir),
        el(
          'button',
          {
            type: 'button',
            className: 'btn',
            onClick: () => {
              if (api && typeof api.cancelInstall === 'function') {
                void api.cancelInstall();
              }
            },
          },
          'Отменить'
        )
      ),
    ];
  }

  function renderDone() {
    const r = state.result || {};
    const fetched = Array.isArray(r.installedReleases) ? r.installedReleases : [];
    const warnings = Array.isArray(r.warnings) ? r.warnings : [];
    const autoFix = r.autoFix || null;

    const autoFixRows = [];
    if (autoFix) {
      if (autoFix.recommendedStrategy) {
        autoFixRows.push(
          el(
            'div',
            { className: 'summary-row' },
            el('span', null, 'Подобранная стратегия Zapret'),
            el('span', { className: 'summary-mono' }, autoFix.recommendedStrategy)
          )
        );
      }
      if (autoFix.appliedYtimgIp) {
        autoFixRows.push(
          el(
            'div',
            { className: 'summary-row' },
            el('span', null, 'Фикс превью YouTube (hosts)'),
            el('span', { className: 'summary-mono' }, autoFix.appliedYtimgIp)
          )
        );
      }
      if (autoFix.appliedDnsPresetId) {
        autoFixRows.push(
          el(
            'div',
            { className: 'summary-row' },
            el('span', null, 'Системный DNS для нейросетей'),
            el(
              'span',
              { className: 'summary-mono' },
              autoFix.appliedDnsPresetId === 'xbox-dns' ? 'Xbox DNS' : 'Comss.one DNS'
            )
          )
        );
      }
      if (autoFixRows.length === 0 && autoFix.summary) {
        autoFixRows.push(
          el(
            'div',
            { className: 'summary-row' },
            el('span', null, 'Автопроверка сети'),
            el('span', { className: 'summary-mono' }, autoFix.summary)
          )
        );
      }
    }

    return [
      el(
        'div',
        { className: 'hero-row' },
        buildEnsoOrb(false),
        el(
          'div',
          null,
          el('h1', { className: 'hero-title' }, 'Wakizashi готов'),
          el(
            'p',
            { className: 'hero-sub' },
            'Установка завершена · ярлыки настроены на запуск от имени администратора'
          )
        )
      ),
      el(
        'section',
        { className: 'card' },
        el('div', { className: 'section-label' }, 'Результат установки'),
        el(
          'div',
          { className: 'summary-list' },
          el(
            'div',
            { className: 'summary-row' },
            el('span', null, 'Папка программы'),
            el('span', { className: 'summary-mono' }, r.installDir || state.installDir)
          ),
          fetched.length > 0
            ? fetched.map((pkg) =>
                el(
                  'div',
                  { className: 'summary-row' },
                  el('span', null, `Пакет Flowseal ${pkg.version} (${pkg.executable})`),
                  el('span', { className: 'summary-mono' }, `${pkg.strategiesCount} стратегий`)
                )
              )
            : el(
                'div',
                { className: 'summary-row' },
                el('span', null, 'Стратегии Flowseal'),
                el('span', { className: 'summary-mono' }, 'скачайте в Настройках')
              ),
          ...autoFixRows
        ),
        warnings.length > 0 &&
          el(
            'div',
            { className: 'warn-note', style: { marginTop: '8px' } },
            `Предупреждения при загрузке: ${warnings.join(' · ')}`
          )
      ),
      el(
        'div',
        { className: 'footer-row' },
        el(
          'button',
          {
            type: 'button',
            className: 'btn',
            onClick: () => {
              if (api && typeof api.windowAction === 'function') {
                void api.windowAction('close');
              } else {
                window.close();
              }
            },
          },
          'Закрыть'
        ),
        el(
          'button',
          {
            type: 'button',
            className: 'btn btn-primary',
            onClick: () => {
              if (api && typeof api.launchInstalled === 'function') {
                void api.launchInstalled(r.exePath);
              }
            },
          },
          'Запустить Wakizashi'
        )
      ),
    ];
  }

  function render() {
    if (!root) return;
    const nodes =
      state.view === 'installing'
        ? renderInstalling()
        : state.view === 'done'
        ? renderDone()
        : renderSetup();
    root.replaceChildren(...nodes.filter(Boolean));
  }

  if (btnMin) {
    btnMin.addEventListener('click', () => {
      if (api && typeof api.windowAction === 'function') {
        void api.windowAction('minimize');
      }
    });
  }
  if (btnClose) {
    btnClose.addEventListener('click', () => {
      if (api && typeof api.windowAction === 'function') {
        void api.windowAction('close');
      } else {
        window.close();
      }
    });
  }

  if (api && typeof api.onProgress === 'function') {
    api.onProgress((payload) => {
      state.progress = payload;
      render();
    });
  }

  async function bootstrap() {
    render();
    if (!api || typeof api.init !== 'function') {
      state.error = 'Не удалось инициализировать установщик: preload-мост не загружен.';
      render();
      return;
    }
    try {
      const info = await api.init();
      if (info) {
        state.version = info.version || state.version;
        state.installDir = info.defaultInstallDir || state.installDir;
        if (Array.isArray(info.releases) && info.releases.length > 0) {
          state.releases = info.releases;
        }
      }
    } catch (err) {
      state.error = `Не удалось инициализировать установщик: ${
        err && err.message ? err.message : String(err)
      }`;
    }
    render();
  }

  void bootstrap();
})();
