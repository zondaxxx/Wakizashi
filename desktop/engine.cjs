'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const {
  VERSION,
  VIDEO_HOSTS,
  CHAT_HOSTS,
  STRATEGIES,
  EXTENDED_FAST_STRATEGIES,
  PROFILES,
  YOUTUBE_WS_MODES,
  parseSocketAddr,
  tokenize,
  compile,
  openBundle,
  discoverStrategies,
  naturalSortStrategies,
  isValidStrategyFilename,
  readUserLists,
  writeUserLists,
  getIpsetMode,
  setIpsetMode,
  ensureBundleRuntimeFiles,
  previewStrategy,
  labelsFor,
  recommend,
  createEngine,
} = (() => {
  const net = require('node:net');
  const { spawn, execFile } = require('node:child_process');
  const { EventEmitter } = require('node:events');

  const VERSION = '2.0.0';
  const VIDEO_HOSTS =
    '--hostlist-domains=youtube.com,youtu.be,googlevideo.com,ytimg.com,youtube-nocookie.com,youtubei.googleapis.com,yt3.ggpht.com,yt4.ggpht.com';
  const CHAT_HOSTS =
    '--hostlist-domains=discord.com,discord.gg,discordapp.com,discordapp.net,discord.media';

  const STRATEGIES = Object.freeze([
    'general.bat',
    'general (ALT).bat',
    'general (ALT2).bat',
    'general (ALT3).bat',
  ]);

  const EXTENDED_FAST_STRATEGIES = Object.freeze([
    'general.bat',
    'general (ALT).bat',
    'general (ALT2).bat',
    'general (ALT3).bat',
    'general (ALT4).bat',
    'general (ALT6).bat',
    'general (ALT7).bat',
    'general (FAKE TLS AUTO ALT).bat',
    'general (EXP).bat',
  ]);

  const YOUTUBE_WS_MODES = Object.freeze(['ws-disorder', 'ws-disorder2', 'ws-fake', 'disabled']);

  const PROFILES = Object.freeze([
    Object.freeze({ id: 'all', title: 'Для всего', subtitle: 'Стандартный охват' }),
    Object.freeze({ id: 'games', title: 'Только игры', subtitle: 'По IP сервера' }),
    Object.freeze({ id: 'video', title: 'Видео', subtitle: 'YouTube' }),
    Object.freeze({ id: 'chat', title: 'Мессенджеры', subtitle: 'Discord' }),
  ]);

  const REQUIRED_V2_FILES = Object.freeze([
    'bin/winws2.exe',
    'bin/WinDivert64.sys',
    'bin/WinDivert.dll',
    'bin/cygwin1.dll',
    'lua/blobs.lua',
    'lua/zapret-lib.lua',
    'lua/zapret-antidpi.lua',
  ]);

  const REQUIRED_V1_FILES = Object.freeze([
    'bin/winws.exe',
    'bin/WinDivert64.sys',
    'bin/WinDivert.dll',
    'bin/cygwin1.dll',
  ]);

  const PROFILE_IDS = new Set(PROFILES.map((p) => p.id));

  function isValidStrategyFilename(name) {
    if (typeof name !== 'string' || !name || name.length > 128) return false;
    if (name.includes('/') || name.includes('\\') || name.includes('..')) return false;
    if (path.basename(name) !== name) return false;
    return /^general.*\.bat$/i.test(name);
  }

  function strategySortKey(name) {
    const lower = name.toLowerCase();
    if (lower === 'general.bat') return { group: 0, num: 0, text: lower };
    if (lower === 'general (alt).bat') return { group: 1, num: 1, text: lower };
    const altMatch = lower.match(/^general \(alt(\d+)\)\.bat$/);
    if (altMatch) return { group: 1, num: Number(altMatch[1]), text: lower };
    return { group: 2, num: 0, text: lower };
  }

  function naturalSortStrategies(names) {
    return [...names].sort((a, b) => {
      const ka = strategySortKey(a);
      const kb = strategySortKey(b);
      if (ka.group !== kb.group) return ka.group - kb.group;
      if (ka.group === 1 && ka.num !== kb.num) return ka.num - kb.num;
      return a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });
    });
  }

  function isIpv6Unspecified(ip) {
    const clean = ip.toLowerCase().split('%')[0];
    if (clean === '::') return true;
    if (clean.includes('.')) {
      const lastColon = clean.lastIndexOf(':');
      const prefix = clean.slice(0, lastColon);
      const ipv4Part = clean.slice(lastColon + 1);
      const prefixNums = prefix.split(':').filter(Boolean).every((g) => parseInt(g, 16) === 0);
      return prefixNums && ipv4Part === '0.0.0.0';
    }
    return clean
      .split(':')
      .filter((g) => g.length > 0)
      .every((g) => parseInt(g, 16) === 0);
  }

  function isIpv6Multicast(ip) {
    const clean = ip.toLowerCase().split('%')[0];
    return clean.startsWith('ff');
  }

  function parseSocketAddr(raw) {
    const errMsg = 'Нужен IP:порт, например 192.0.2.10:27015 (для IPv6: [адрес]:порт).';
    if (typeof raw !== 'string') {
      throw new Error(errMsg);
    }
    const input = raw.trim();
    if (!input) {
      throw new Error(errMsg);
    }

    let host = '';
    let portStr = '';

    if (input.startsWith('[')) {
      const closeIdx = input.indexOf(']');
      if (closeIdx === -1 || input[closeIdx + 1] !== ':') {
        throw new Error(errMsg);
      }
      host = input.slice(1, closeIdx);
      portStr = input.slice(closeIdx + 2);
      if (net.isIP(host) !== 6) {
        throw new Error(errMsg);
      }
    } else {
      const firstColon = input.indexOf(':');
      const lastColon = input.lastIndexOf(':');
      if (firstColon === -1 || firstColon !== lastColon) {
        throw new Error(errMsg);
      }
      host = input.slice(0, lastColon);
      portStr = input.slice(lastColon + 1);
      if (net.isIP(host) !== 4) {
        throw new Error(errMsg);
      }
    }

    if (!/^\d+$/.test(portStr)) {
      throw new Error(errMsg);
    }
    const port = Number(portStr);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error(errMsg);
    }

    const family = net.isIP(host);
    if (family === 4) {
      const firstOctet = Number(host.split('.')[0]);
      if (host === '0.0.0.0' || (firstOctet >= 224 && firstOctet <= 239)) {
        throw new Error(errMsg);
      }
    } else if (family === 6) {
      if (isIpv6Unspecified(host) || isIpv6Multicast(host)) {
        throw new Error(errMsg);
      }
    } else {
      throw new Error(errMsg);
    }

    return { ip: host, port, family };
  }

  function tokenize(line) {
    let quoted = false;
    let token = '';
    const args = [];
    for (let i = 0; i < line.length; i += 1) {
      const c = line[i];
      if (c === '"') {
        quoted = !quoted;
      } else if (!quoted && (c === ' ' || c === '\t' || c === '\r' || c === '\n')) {
        if (token.length > 0) {
          args.push(token);
          token = '';
        }
      } else {
        token += c;
      }
    }
    if (quoted) {
      throw new Error('Кавычки в стратегии не закрыты.');
    }
    if (token.length > 0) {
      args.push(token);
    }
    return args;
  }

  function expandV2(arg) {
    return arg.replaceAll('%LUA%', '..\\lua\\').replaceAll('%LISTS%', '..\\lists\\');
  }

  function expandV1(arg) {
    return arg.replaceAll('%BIN%', '').replaceAll('%LISTS%', '..\\lists\\');
  }

  function buildYoutubeWsSpec(mode) {
    if (mode !== 'ws-disorder' && mode !== 'ws-disorder2' && mode !== 'ws-fake') {
      return null;
    }
    const globalArgs = [
      '--wf-tcp-empty=1',
      '--ipcache-hostname=1',
      '--lua-init=@..\\lua\\wssize-compensate.lua',
      '--lua-init=@..\\lua\\wssize-retry.lua',
    ];
    let actionArgs;
    if (mode === 'ws-fake') {
      globalArgs.push('--blob=gz:0x00000000');
      actionArgs = [
        '--lua-desync=fake:blob=gz:tcp_seq=-10000:tcp_ack=-66000:ip_id=zero:repeats=5',
        '--lua-desync=multidisorder:pos=1,midsld:ip_id=zero',
      ];
    } else if (mode === 'ws-disorder2') {
      actionArgs = ['--lua-desync=multidisorder:pos=1,sld+2,midsld+2,endhost-3:ip_id=zero'];
    } else {
      actionArgs = ['--lua-desync=multidisorder:pos=1,midsld-1:ip_id=zero'];
    }
    const profileTokens = [
      '--name=GooglevideoWS',
      '--filter-tcp=443',
      '--hostlist-domains=googlevideo.com',
      '--payload=all',
      '--in-range=-s1',
      '--lua-desync=wssize_first_retry',
      '--lua-desync=wssize_compensate',
      '--in-range=x',
      '--lua-desync=wssize:wsize=1:scale=1',
      '--payload=tls_client_hello',
      ...actionArgs,
      '--new',
    ];
    return { globalArgs, profileTokens };
  }

  function pushUnique(target, ports) {
    for (const port of ports.split(',')) {
      if (!target.includes(port)) {
        target.push(port);
      }
    }
  }

  function splitOnNew(tokens) {
    const groups = [];
    let current = [];
    for (const t of tokens) {
      if (t === '--new') {
        groups.push(current);
        current = [];
      } else {
        current.push(t);
      }
    }
    groups.push(current);
    return groups;
  }

  function extractBatCommand(script, prefix) {
    const lines = script.split(/\r?\n/).map((l) => l.trim());
    let startIdx = -1;
    let startRest = '';
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i].startsWith(prefix)) {
        startIdx = i;
        startRest = lines[i].slice(prefix.length);
        break;
      }
    }
    if (startIdx === -1) return null;

    let command = '';
    for (let i = startIdx; i < lines.length; i += 1) {
      const line = i === startIdx ? startRest : lines[i];
      if (!line) continue;
      if (line.endsWith('^')) {
        command += `${line.slice(0, -1)} `;
      } else {
        command += line;
        break;
      }
    }
    return command;
  }

  function compileV2(command, profile, game, opts = {}) {
    const rawTokens = tokenize(command);
    const hasWsLua = opts.hasYoutubeWsLua !== false;
    const requestedWs =
      hasWsLua && typeof opts.youtubeWsMode === 'string' ? opts.youtubeWsMode : 'disabled';
    const wsSpec = buildYoutubeWsSpec(requestedWs);
    const discordVoiceBoost = opts.discordVoiceBoost === true;

    // Expand %YoutubeWSProfile% BEFORE splitOnNew because its definition ends with `--new`
    const tokens = [];
    for (const t of rawTokens) {
      if (t === '%YoutubeWSProfile%') {
        if (wsSpec) {
          tokens.push(...wsSpec.profileTokens);
        }
      } else {
        tokens.push(t);
      }
    }

    const groups = splitOnNew(tokens);
    const first = groups.shift();
    if (!first) {
      throw new Error('Пустая стратегия.');
    }
    const firstTemplate = first.indexOf('--template=i');
    if (firstTemplate === -1) {
      throw new Error('Изменился шаблон стратегии.');
    }

    const gameEnabled = Boolean(game) && (profile === 'all' || profile === 'games');
    const args = [];
    const pushUniqueArg = (val) => {
      if (!args.includes(val)) {
        args.push(val);
      }
    };
    let addedWsOptions = false;
    for (const arg of first.slice(0, firstTemplate)) {
      if (
        arg.startsWith('--lua-init=') ||
        arg.startsWith('--blob=') ||
        arg.startsWith('--ipcache-hostname=') ||
        arg.startsWith('--ipcache-lifetime=') ||
        arg.startsWith('--wf-tcp-empty=')
      ) {
        pushUniqueArg(expandV2(arg));
      } else if (arg === '%YoutubeWSOptions%') {
        if (wsSpec && !addedWsOptions) {
          for (const wsArg of wsSpec.globalArgs) {
            pushUniqueArg(wsArg);
          }
          addedWsOptions = true;
        }
      } else if (!arg.startsWith('--wf-tcp-out=') && !arg.startsWith('--wf-udp-out=')) {
        throw new Error('Неизвестная глобальная опция Flowseal.');
      }
    }

    const tcp = [];
    const udp = [];
    const blocks = [];
    let selected = 0;

    const rawGroups = [first.slice(firstTemplate), ...groups];
    for (const raw of rawGroups) {
      if (raw.length === 0) continue;
      const nameArg = raw.find((s) => s.startsWith('--name='));
      const name = nameArg ? nameArg.slice('--name='.length) : null;
      const isGame = name === 'GameFilter TCP' || name === 'GameFilter UDP';

      let keep = false;
      if (name === null) {
        if (raw.length > 0 && raw[0].startsWith('--template=')) {
          keep = true;
        } else {
          throw new Error('Профиль без имени в стратегии.');
        }
      } else if (isGame) {
        keep = gameEnabled;
      } else if (profile === 'all') {
        keep = true;
      } else if (profile === 'games') {
        keep = false;
      } else if (profile === 'video') {
        keep =
          name === 'Youtube' ||
          name === 'Domain Quic' ||
          name === 'GooglevideoWS' ||
          name === 'Googlevideo';
      } else if (profile === 'chat') {
        keep =
          name === 'Discord Voice' ||
          name === 'Discord Media' ||
          name === 'Domain TLS' ||
          name === 'Domain Quic';
      }

      if (!keep) {
        continue;
      }
      if (name !== null) {
        selected += 1;
      }

      const block = [];
      let scopedDomain = false;
      let hasUdpFilter = false;
      const isDiscordVoiceBlock = name === 'Discord Voice' && discordVoiceBoost;
      const alreadyHasUnknownL7 = raw.some(
        (a) => a.startsWith('--filter-l7=') && a.includes('unknown')
      );
      for (const arg of raw) {
        if (arg.startsWith('--filter-tcp=')) {
          const proto = arg.slice('--filter-tcp='.length);
          const ports = isGame ? String(game.port) : proto;
          pushUnique(tcp, ports);
          block.push(`--filter-tcp=${ports}`);
        } else if (arg.startsWith('--filter-udp=')) {
          hasUdpFilter = true;
          let proto = arg.slice('--filter-udp='.length);
          if (isDiscordVoiceBlock) {
            if (proto.includes('50000-50100')) {
              proto = proto.replace('50000-50100', '50000-65535');
            }
            if (!proto.split(',').includes('3478')) {
              proto = `3478,${proto}`;
            }
          }
          const ports = isGame ? String(game.port) : proto;
          pushUnique(udp, ports);
          block.push(`--filter-udp=${ports}`);
        } else if (isDiscordVoiceBlock && arg.startsWith('--filter-l7=')) {
          let l7 = arg.slice('--filter-l7='.length);
          if (!l7.split(',').includes('unknown')) {
            l7 = `${l7},unknown`;
          }
          block.push(`--filter-l7=${l7}`);
        } else if (isGame && arg.startsWith('--ipset=')) {
          block.push(`--ipset-ip=${game.ip}`);
        } else if (
          arg.startsWith('--hostlist=') &&
          ((profile === 'video' && (name === 'Youtube' || name === 'Domain Quic')) ||
            (profile === 'chat' && (name === 'Domain Quic' || name === 'Domain TLS')))
        ) {
          if (!scopedDomain) {
            block.push(profile === 'video' ? VIDEO_HOSTS : CHAT_HOSTS);
            scopedDomain = true;
          }
        } else {
          block.push(expandV2(arg));
        }
      }

      if (!hasUdpFilter && raw.some((a) => a === '--filter-l7=quic')) {
        pushUnique(udp, '443');
      }

      if (isDiscordVoiceBlock && !alreadyHasUnknownL7) {
        block.push(
          '--out-range=-n4',
          '--payload=unknown',
          '--lua-desync=fake:blob=ACTIVE_DISCORD:repeats=4',
          '--lua-desync=fake:blob=quic_google2:repeats=4'
        );
      }

      if (isGame && !block.some((a) => a.startsWith('--ipset-ip='))) {
        throw new Error('Не удалось ограничить игровой профиль заданным IP.');
      }
      if (block.some((a) => a.includes('%') || !a.startsWith('--'))) {
        throw new Error('Неподдерживаемая переменная в стратегии.');
      }
      if (blocks.length > 0) {
        blocks.push('--new');
      }
      blocks.push(...block);
    }

    if (selected === 0 || (tcp.length === 0 && udp.length === 0)) {
      throw new Error('Для выбранного профиля не найдено правил.');
    }

    if (tcp.length > 0) {
      args.unshift(`--wf-tcp-out=${tcp.join(',')}`);
    }
    if (udp.length > 0) {
      args.unshift(`--wf-udp-out=${udp.join(',')}`);
    }
    args.push(...blocks);
    return args;
  }

  function compileV1(command, profile, game, opts = {}) {
    const tokens = tokenize(command);
    const discordVoiceBoost = opts.discordVoiceBoost === true;
    const groups = splitOnNew(tokens);
    const first = groups.shift();
    if (!first) {
      throw new Error('Пустая стратегия.');
    }

    const firstFilterIdx = first.findIndex(
      (s) => s.startsWith('--filter-tcp=') || s.startsWith('--filter-udp=') || s.startsWith('--filter-l7=')
    );
    if (firstFilterIdx === -1) {
      throw new Error('Изменился шаблон стратегии.');
    }

    for (const arg of first.slice(0, firstFilterIdx)) {
      if (!arg.startsWith('--wf-tcp=') && !arg.startsWith('--wf-udp=')) {
        throw new Error('Неизвестная глобальная опция Flowseal.');
      }
    }

    const gameEnabled = Boolean(game) && (profile === 'all' || profile === 'games');
    const tcp = [];
    const udp = [];
    const blocks = [];
    let selected = 0;

    const rawGroups = [first.slice(firstFilterIdx), ...groups];
    for (const raw of rawGroups) {
      if (raw.length === 0) continue;
      const isGame =
        raw.includes('--filter-tcp=%GameFilterTCP%') ||
        raw.includes('--filter-udp=%GameFilterUDP%');
      const isDiscordVoice = raw.some(
        (a) => a === '--filter-l7=discord,stun' || a === '--filter-l7=discord'
      );
      const isDiscordMedia = raw.some((a) => a === '--hostlist-domains=discord.media');
      const isYoutube = raw.some((a) => a.startsWith('--hostlist=') && a.includes('list-google.txt'));
      const isDomainQuic =
        raw.includes('--filter-udp=443') &&
        raw.some((a) => a.startsWith('--hostlist=') && a.includes('list-general.txt'));
      const isDomainTls =
        raw.some((a) => a.startsWith('--filter-tcp=')) &&
        raw.some((a) => a.startsWith('--hostlist=') && a.includes('list-general.txt'));

      let keep = false;
      if (isGame) {
        keep = gameEnabled;
      } else if (profile === 'all') {
        keep = true;
      } else if (profile === 'games') {
        keep = false;
      } else if (profile === 'video') {
        keep = isYoutube || isDomainQuic;
      } else if (profile === 'chat') {
        keep = isDiscordVoice || isDiscordMedia || isDomainTls || isDomainQuic;
      }

      if (!keep) {
        continue;
      }
      selected += 1;

      const block = [];
      let scopedDomain = false;
      for (const arg of raw) {
        if (arg.startsWith('--filter-tcp=')) {
          const proto = arg.slice('--filter-tcp='.length);
          const ports = isGame ? String(game.port) : proto;
          pushUnique(tcp, ports);
          block.push(`--filter-tcp=${ports}`);
        } else if (arg.startsWith('--filter-udp=')) {
          let proto = arg.slice('--filter-udp='.length);
          if (isDiscordVoice && discordVoiceBoost) {
            if (proto.includes('50000-50100')) {
              proto = proto.replace('50000-50100', '50000-65535');
            }
            if (!proto.split(',').includes('3478')) {
              proto = `3478,${proto}`;
            }
          }
          const ports = isGame ? String(game.port) : proto;
          pushUnique(udp, ports);
          block.push(`--filter-udp=${ports}`);
        } else if (isGame && arg.startsWith('--ipset=')) {
          block.push(`--ipset-ip=${game.ip}`);
        } else if (
          arg.startsWith('--hostlist=') &&
          ((profile === 'video' && (isYoutube || isDomainQuic)) ||
            (profile === 'chat' && (isDomainQuic || isDomainTls)))
        ) {
          if (!scopedDomain) {
            block.push(profile === 'video' ? VIDEO_HOSTS : CHAT_HOSTS);
            scopedDomain = true;
          }
        } else {
          block.push(expandV1(arg));
        }
      }

      if (isGame && !block.some((a) => a.startsWith('--ipset-ip='))) {
        throw new Error('Не удалось ограничить игровой профиль заданным IP.');
      }
      if (block.some((a) => a.includes('%') || !a.startsWith('--'))) {
        throw new Error('Неподдерживаемая переменная в стратегии.');
      }
      if (blocks.length > 0) {
        blocks.push('--new');
      }
      blocks.push(...block);
    }

    if (selected === 0 || (tcp.length === 0 && udp.length === 0)) {
      throw new Error('Для выбранного профиля не найдено правил.');
    }

    const args = [];
    if (udp.length > 0) {
      args.push(`--wf-udp=${udp.join(',')}`);
    }
    if (tcp.length > 0) {
      args.push(`--wf-tcp=${tcp.join(',')}`);
    }
    args.push(...blocks);
    return args;
  }

  function compile(script, profile, game, opts = {}) {
    if (!PROFILE_IDS.has(profile)) {
      throw new Error('Неизвестный профиль.');
    }
    if (profile === 'games' && !game) {
      throw new Error('Для игрового профиля укажите IP и порт сервера.');
    }

    const v2Cmd = extractBatCommand(script, 'start "zapret: %~n0" /min "%BIN%winws2.exe" ');
    if (v2Cmd !== null) {
      return compileV2(v2Cmd, profile, game, opts);
    }

    const v1Cmd = extractBatCommand(script, 'start "zapret: %~n0" /min "%BIN%winws.exe" ');
    if (v1Cmd !== null) {
      return compileV1(v1Cmd, profile, game, opts);
    }

    throw new Error('Не найдена штатная команда запуска Flowseal (winws / winws2).');
  }

  function isRegularFile(filePath) {
    try {
      return fs.statSync(filePath).isFile();
    } catch {
      return false;
    }
  }

  function discoverStrategies(rootDir) {
    let entries;
    try {
      entries = fs.readdirSync(rootDir, { withFileTypes: true });
    } catch {
      return [];
    }
    const valid = [];
    for (const entry of entries) {
      if (!entry.isFile() || !isValidStrategyFilename(entry.name)) {
        continue;
      }
      try {
        const script = fs.readFileSync(path.join(rootDir, entry.name), 'utf8');
        compile(script, 'all', null);
        valid.push(entry.name);
      } catch {
        // Ignore incompatible or helper .bat files
      }
    }
    return naturalSortStrategies(valid);
  }

  function openBundle(rootDir) {
    if (!rootDir || typeof rootDir !== 'string' || !rootDir.trim()) {
      throw new Error('Укажите папку распакованного релиза в настройках.');
    }
    let root;
    try {
      root = fs.realpathSync(rootDir.trim());
    } catch (err) {
      throw new Error(`Папка Flowseal: ${err.message}`);
    }

    const servicePath = path.join(root, 'service.bat');
    let service;
    try {
      service = fs.readFileSync(servicePath, 'utf8');
    } catch (err) {
      throw new Error(`${servicePath}: ${err.message}`);
    }

    let bundleVersion = VERSION;
    for (const line of service.split(/\r?\n/)) {
      const m = line.trim().match(/^set\s+"LOCAL_VERSION=([^"]+)"$/i);
      if (m) {
        bundleVersion = m[1].trim();
        break;
      }
    }
    if (!/^[12]\./.test(bundleVersion)) {
      throw new Error(`Неподдерживаемая версия Flowseal: ${bundleVersion}.`);
    }

    const hasWinws2 = isRegularFile(path.join(root, 'bin', 'winws2.exe'));
    const hasWinws1 = isRegularFile(path.join(root, 'bin', 'winws.exe'));
    if (!hasWinws2 && !hasWinws1) {
      throw new Error('В папке релиза не найден bin/winws2.exe или bin/winws.exe');
    }

    const engineType = hasWinws2 ? 'v2' : 'v1';
    const executable = hasWinws2 ? 'winws2.exe' : 'winws.exe';
    const required = engineType === 'v2' ? REQUIRED_V2_FILES : REQUIRED_V1_FILES;

    for (const rel of required) {
      const full = path.join(root, ...rel.split('/'));
      if (!isRegularFile(full)) {
        throw new Error(`В папке релиза нет ${rel}`);
      }
    }

    const hasYoutubeWsLua =
      engineType === 'v2' &&
      isRegularFile(path.join(root, 'lua', 'wssize-compensate.lua')) &&
      isRegularFile(path.join(root, 'lua', 'wssize-retry.lua'));

    const binDir = path.join(root, 'bin');
    const strategies = discoverStrategies(root);

    return {
      root,
      binDir,
      version: bundleVersion,
      engineType,
      executable,
      hasYoutubeWsLua,
      strategies,
      args(strategy, profile, game, compileOpts = {}) {
        if (!isValidStrategyFilename(strategy)) {
          throw new Error('Стратегия не поддерживается.');
        }
        const scriptPath = path.join(root, strategy);
        if (!isRegularFile(scriptPath)) {
          throw new Error('Стратегия не поддерживается.');
        }
        let script;
        try {
          script = fs.readFileSync(scriptPath, 'utf8');
        } catch (err) {
          throw new Error(`${scriptPath}: ${err.message}`);
        }
        const compiled = compile(script, profile, game, {
          ...compileOpts,
          hasYoutubeWsLua,
        });
        return compiled.filter((arg) => {
          const eqIdx = arg.lastIndexOf('=');
          const value = eqIdx === -1 ? arg : arg.slice(eqIdx + 1);
          if (value.startsWith('..\\lists\\') && value.endsWith('-user.txt')) {
            const resolved = path.resolve(binDir, ...value.split('\\'));
            return isRegularFile(resolved);
          }
          return true;
        });
      },
    };
  }

  function readUserLists(rootDir) {
    const bundle = openBundle(rootDir);
    const readOpt = (filename) => {
      const full = path.join(bundle.root, 'lists', filename);
      if (!isRegularFile(full)) return '';
      return fs.readFileSync(full, 'utf8');
    };
    return {
      include: readOpt('list-general-user.txt'),
      exclude: readOpt('list-exclude-user.txt'),
    };
  }

  function normalizeUserListText(raw) {
    const text = typeof raw === 'string' ? raw : '';
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)) {
      throw new Error('Недопустимые символы в списке доменов.');
    }
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length > 2000) {
      throw new Error('Максимум 2000 строк в пользовательском списке.');
    }
    return lines;
  }

  function writeUserLists(rootDir, { include = '', exclude = '' } = {}) {
    const bundle = openBundle(rootDir);
    const includeLines = normalizeUserListText(include);
    const excludeLines = normalizeUserListText(exclude);
    const listsDir = path.join(bundle.root, 'lists');
    fs.mkdirSync(listsDir, { recursive: true });

    const writeNormalized = (filename, lines) => {
      const target = path.join(listsDir, filename);
      const body = lines.length > 0 ? `${lines.join('\r\n')}\r\n` : '';
      fs.writeFileSync(target, body, 'utf8');
    };

    writeNormalized('list-general-user.txt', includeLines);
    writeNormalized('list-exclude-user.txt', excludeLines);

    return {
      ok: true,
      includeCount: includeLines.length,
      excludeCount: excludeLines.length,
    };
  }

  function getIpsetMode(rootDir) {
    try {
      const listPath = path.join(path.resolve(String(rootDir || '')), 'lists', 'ipset-all.txt');
      if (!isRegularFile(listPath)) {
        return { mode: 'missing', lines: 0, hasBackup: false };
      }
      const raw = fs.readFileSync(listPath, 'utf8');
      const lines = raw
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const hasBackup = isRegularFile(`${listPath}.backup`);
      if (lines.length === 0) {
        return { mode: 'any', lines: 0, hasBackup };
      }
      if (lines.length === 1 && lines[0] === '203.0.113.113/32') {
        return { mode: 'none', lines: 1, hasBackup };
      }
      return { mode: 'loaded', lines: lines.length, hasBackup };
    } catch {
      return { mode: 'missing', lines: 0, hasBackup: false };
    }
  }

  function setIpsetMode(rootDir, mode) {
    if (!['none', 'loaded', 'any'].includes(mode)) {
      throw new Error('Недопустимый режим IPSet.');
    }
    const root = path.resolve(String(rootDir || ''));
    const listsDir = path.join(root, 'lists');
    const listPath = path.join(listsDir, 'ipset-all.txt');
    const backupPath = `${listPath}.backup`;
    fs.mkdirSync(listsDir, { recursive: true });

    const current = getIpsetMode(root);
    if (current.mode === 'loaded' && isRegularFile(listPath)) {
      fs.copyFileSync(listPath, backupPath);
    }

    if (mode === 'any') {
      fs.writeFileSync(listPath, '', 'utf8');
      return { ok: true, mode: 'any', lines: 0 };
    }
    if (mode === 'none') {
      fs.writeFileSync(listPath, '203.0.113.113/32\r\n', 'utf8');
      return { ok: true, mode: 'none', lines: 1 };
    }
    if (isRegularFile(backupPath)) {
      fs.copyFileSync(backupPath, listPath);
      const next = getIpsetMode(root);
      return { ok: true, mode: next.mode, lines: next.lines };
    }
    if (current.mode === 'loaded') {
      return { ok: true, mode: 'loaded', lines: current.lines };
    }
    return {
      ok: false,
      mode: current.mode,
      reason: 'no_backup',
      message: 'Резервная копия ipset-all.txt.backup не найдена. Используйте «any» или восстановите релиз Flowseal.',
    };
  }

  function ensureBundleRuntimeFiles(rootDir) {
    const root = path.resolve(String(rootDir || ''));
    const listsDir = path.join(root, 'lists');
    fs.mkdirSync(listsDir, { recursive: true });
    const ensureFile = (name, defaultContent) => {
      const target = path.join(listsDir, name);
      if (!isRegularFile(target)) {
        fs.writeFileSync(target, defaultContent, 'utf8');
      }
      return target;
    };
    ensureFile('ipset-exclude.txt', '');
    ensureFile('ipset-all.txt', '203.0.113.113/32\r\n');
    ensureFile('list-general-user.txt', '');
    ensureFile('list-exclude-user.txt', '');
    return { ok: true, ipset: getIpsetMode(root) };
  }

  function previewStrategy({
    folder = '',
    profile = 'all',
    game = '',
    strategy = STRATEGIES[0],
    youtubeWsMode = 'ws-disorder',
    discordVoiceBoost = true,
  } = {}) {
    try {
      if (!PROFILE_IDS.has(profile)) {
        throw new Error('Неизвестный профиль.');
      }
      if (!isValidStrategyFilename(strategy)) {
        throw new Error('Стратегия не поддерживается.');
      }
      const rawGame = typeof game === 'string' ? game.trim() : '';
      let parsedGame = null;
      if (rawGame && (profile === 'games' || profile === 'all')) {
        parsedGame = parseSocketAddr(rawGame);
      }
      if (profile === 'games' && !parsedGame) {
        throw new Error('Для игрового профиля укажите IP и порт сервера.');
      }
      const bundle = openBundle(folder);
      const args = bundle.args(strategy, profile, parsedGame, {
        youtubeWsMode,
        discordVoiceBoost,
      });
      return {
        ok: true,
        source: 'bundle',
        executable: bundle.executable,
        engineType: bundle.engineType,
        version: bundle.version,
        args,
      };
    } catch (err) {
      return {
        ok: false,
        error: err ? err.message : String(err),
      };
    }
  }

  function labelsFor(profile, game) {
    if (profile === 'all') {
      return game
        ? ['YouTube · HTTPS', 'Discord · HTTPS', 'Игра · TCP']
        : ['YouTube · HTTPS', 'Discord · HTTPS'];
    }
    if (profile === 'games') return ['Игра · TCP'];
    if (profile === 'video') return ['YouTube · HTTPS'];
    if (profile === 'chat') return ['Discord · HTTPS'];
    return [];
  }

  function recommend(baseline, trials) {
    if (
      !baseline ||
      !Array.isArray(baseline.checks) ||
      baseline.checks.length === 0 ||
      baseline.checks.every((c) => c.passes === 2)
    ) {
      return null;
    }

    let bestStrategy = null;
    let bestLatency = Infinity;
    for (const trial of trials) {
      if (
        trial.checks.length === baseline.checks.length &&
        trial.checks.every((c) => c.passes === 2)
      ) {
        const totalLatency = trial.checks.reduce(
          (sum, c) => sum + (typeof c.latencyMs === 'number' ? c.latencyMs : 60000),
          0
        );
        if (totalLatency < bestLatency) {
          bestLatency = totalLatency;
          bestStrategy = trial.strategy;
        }
      }
    }
    return bestStrategy;
  }

  class CancelledError extends Error {
    constructor() {
      super('Отменено');
      this.isCancelled = true;
    }
  }

  function checkCancel(signal) {
    if (signal && signal.aborted) {
      throw new CancelledError();
    }
  }

  function sleep(ms, signal) {
    checkCancel(signal);
    if (ms <= 0) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup();
        resolve();
      }, ms);
      const onAbort = () => {
        clearTimeout(timer);
        cleanup();
        reject(new CancelledError());
      };
      const cleanup = () => {
        if (signal) signal.removeEventListener('abort', onAbort);
      };
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  function runCommandWithTimeout(executable, args, timeoutMs, signal) {
    checkCancel(signal);
    return new Promise((resolve, reject) => {
      let settled = false;
      let child;
      try {
        child = spawn(executable, args, {
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'ignore'],
        });
      } catch (err) {
        reject(new Error(err.message));
        return;
      }

      const chunks = [];
      let totalBytes = 0;
      const maxBytes = 1024 * 1024;
      if (child.stdout) {
        child.stdout.on('data', (chunk) => {
          if (totalBytes < maxBytes) {
            const slice = chunk.subarray(0, maxBytes - totalBytes);
            chunks.push(slice);
            totalBytes += slice.length;
          }
        });
      }

      const killChild = () => {
        try {
          if (child.exitCode === null && child.signalCode === null) {
            child.kill();
          }
        } catch {
          // ignore
        }
      };

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          cleanup();
          killChild();
          reject(new Error('Истекло время ожидания системной команды.'));
        }
      }, timeoutMs);

      const onAbort = () => {
        if (!settled) {
          settled = true;
          cleanup();
          killChild();
          reject(new CancelledError());
        }
      };

      const cleanup = () => {
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onAbort);
      };

      if (signal) signal.addEventListener('abort', onAbort, { once: true });

      child.on('error', (err) => {
        if (!settled) {
          settled = true;
          cleanup();
          reject(new Error(err.message));
        }
      });

      child.on('close', (code) => {
        if (!settled) {
          settled = true;
          cleanup();
          resolve({
            code: code ?? -1,
            stdout: Buffer.concat(chunks).toString('utf8'),
          });
        }
      });
    });
  }

  function tcpProbe(ip, port, timeoutMs, signal) {
    checkCancel(signal);
    return new Promise((resolve, reject) => {
      let settled = false;
      const started = Date.now();
      const socket = net.createConnection({ host: ip, port });

      const finish = (ok, err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onAbort);
        socket.destroy();
        if (err) {
          reject(err);
        } else {
          resolve(ok ? Date.now() - started : null);
        }
      };

      const timer = setTimeout(() => finish(false), timeoutMs);
      const onAbort = () => finish(false, new CancelledError());

      if (signal) signal.addEventListener('abort', onAbort, { once: true });
      socket.once('connect', () => finish(true));
      socket.once('error', () => finish(false));
    });
  }

  function parseTasklistMemoryMb(csvOutput) {
    const line = csvOutput
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find(Boolean);
    if (!line) return null;
    const cols = line.split('","');
    const memCol = cols[cols.length - 1] || '';
    const digits = memCol.replace(/[^\d]/g, '');
    if (!digits) return null;
    const kb = Number(digits);
    if (!Number.isFinite(kb) || kb <= 0) return null;
    return Number((kb / 1024).toFixed(1));
  }

  function createEngine({
    platform = process.platform,
    env = process.env,
    metricsIntervalMs = 2000,
    watchdogIntervalMs = 45_000,
    watchdogConfirmDelayMs = 3000,
    watchdogCooldownMs = 30_000,
    restartSettleMs = 650,
    contextFactory = null,
  } = {}) {
    const emitter = new EventEmitter();

    let status = 'off'; // 'off' | 'starting' | 'testing' | 'active' | 'paused' | 'restarting' | 'stopping'
    let activePid = null;
    let activeStrategy = null;
    let activeExecutable = null;
    let activeProfile = 'all';
    let startedAt = null;
    let pausedReason = null;
    let progress = null;
    let trials = [];
    let recommended = null;
    let restarts = 0;
    let crashRestarts = 0;
    let lastMetrics = null;
    let lastQuickCheck = null;
    const logs = [];

    let currentAbort = null;
    let currentTask = null;
    let ownedChild = null;
    let watchedChild = null;
    let childExitListener = null;
    let telemetryTimer = null;
    let telemetryInFlight = false;
    let watchdogTimer = null;
    let watchdogInFlight = false;
    let watchdogTick = 0;
    let watchdogRecoveries = 0;
    let watchdogExhaustedLogged = false;
    let lastRecoveryTs = 0;
    let lastHealthOkAt = null;
    let lastLaunchTs = 0;
    let restartPromise = null;
    let triedFallbackStrategies = new Set();
    let activeBundle = null;
    let activeRealCtx = null;
    let activeSetup = null;
    let lastStartOpts = null;

    function pushLog(message) {
      const entry = {
        time: new Date().toISOString(),
        message,
      };
      if (logs.length >= 100) {
        logs.shift();
      }
      logs.push(entry);
      emitter.emit('event', { type: 'log', message: entry.message, time: entry.time });
    }

    function emitEvent(ev) {
      emitter.emit('event', ev);
    }

    function getSnapshot() {
      return {
        status,
        pid: activePid,
        strategy: activeStrategy,
        executable: activeExecutable,
        profile: activeProfile,
        startedAt,
        pausedReason,
        progress,
        trials: trials.slice(),
        recommended,
        restarts,
        lastHealthOkAt,
        lastQuickCheck,
        metrics: lastMetrics,
        logs: logs.slice(),
        platform,
      };
    }

    function stopTelemetry() {
      if (telemetryTimer) {
        clearInterval(telemetryTimer);
        telemetryTimer = null;
      }
      telemetryInFlight = false;
    }

    function stopWatchdog() {
      if (watchdogTimer) {
        clearInterval(watchdogTimer);
        watchdogTimer = null;
      }
      watchdogInFlight = false;
    }

    function attachRealWatcher(real, bundle, child, strategy, setup, signal) {
      if (childExitListener && watchedChild) {
        watchedChild.removeListener('exit', childExitListener);
      }
      watchedChild = child;
      childExitListener = (code) => {
        if (status !== 'active' || (signal && signal.aborted) || restartPromise) return;
        ownedChild = null;
        watchedChild = null;
        stopTelemetry();
        stopWatchdog();

        if (setup.autoRestart) {
          if (Date.now() - lastLaunchTs > 60_000) {
            crashRestarts = 0;
          }
          if (crashRestarts < 3) {
            crashRestarts += 1;
            restarts += 1;
            status = 'restarting';
            activePid = null;
            pushLog(
              `${bundle.executable} завершился (${code ?? 'unknown'}). Автоперезапуск (${crashRestarts}/3)…`
            );
            emitEvent({ type: 'restarting', attempt: crashRestarts, max: 3, reason: 'crash' });
            restartPromise = (async () => {
              try {
                await sleep(1500, signal);
                checkCancel(signal);
                const nextChild = await real.startProcess(bundle, setup, strategy, signal);
                lastLaunchTs = Date.now();
                status = 'active';
                activePid = nextChild.pid || 0;
                activeExecutable = bundle.executable;
                startedAt = Date.now();
                attachRealWatcher(real, bundle, nextChild, strategy, setup, signal);
                startTelemetry(real, activePid, signal);
                startWatchdog(real, setup, signal);
                pushLog(`${bundle.executable} перезапущен · PID ${activePid}`);
                emitEvent({
                  type: 'active',
                  pid: activePid,
                  strategy,
                  executable: bundle.executable,
                  profile: setup.profile,
                  startedAt,
                  restarts,
                  reason: 'crash',
                });
              } catch (err) {
                await killOwnedChild();
                if (status !== 'stopping') {
                  status = 'off';
                  activePid = null;
                  activeExecutable = null;
                  startedAt = null;
                  currentAbort = null;
                  activeBundle = null;
                  activeRealCtx = null;
                  activeSetup = null;
                  if (err && err.isCancelled) {
                    pushLog('Остановлено');
                    emitEvent({ type: 'stopped' });
                  } else {
                    const msg = err ? err.message : String(err);
                    pushLog(msg);
                    emitEvent({ type: 'error', message: msg });
                  }
                }
              } finally {
                restartPromise = null;
              }
            })();
            return;
          }
        }

        status = 'off';
        activePid = null;
        activeExecutable = null;
        startedAt = null;
        currentAbort = null;
        activeBundle = null;
        activeRealCtx = null;
        activeSetup = null;
        const msg = `${bundle.executable} завершился (${code ?? 'unknown'}). Проверьте права администратора, драйвер WinDivert и файлы релиза.`;
        pushLog(msg);
        emitEvent({ type: 'error', message: msg });
      };
      child.once('exit', childExitListener);
    }

    function startWatchdog(realCtx, setup, signal) {
      stopWatchdog();
      if (!watchdogIntervalMs || watchdogIntervalMs <= 0 || !setup?.netWatchdog) return;

      const check = async () => {
        if (
          status !== 'active' ||
          !activeSetup?.netWatchdog ||
          (signal && signal.aborted) ||
          watchdogInFlight ||
          restartPromise
        ) {
          return;
        }
        watchdogInFlight = true;
        let shouldRecover = false;
        let fallbackTarget = null;
        try {
          let label;
          if (setup.profile === 'all') {
            const cycle = ['YouTube · HTTPS', 'Discord · HTTPS'];
            label = cycle[watchdogTick % cycle.length];
            watchdogTick += 1;
          } else {
            label = labelsFor(setup.profile, setup.game)[0];
          }
          if (!label) return;

          const first = await realCtx.probe(setup, label, signal);
          if (first !== null) {
            watchdogRecoveries = 0;
            watchdogExhaustedLogged = false;
            lastHealthOkAt = Date.now();
            return;
          }

          if (watchdogConfirmDelayMs > 0) {
            await sleep(watchdogConfirmDelayMs, signal);
          }
          if (
            status !== 'active' ||
            !activeSetup?.netWatchdog ||
            (signal && signal.aborted) ||
            restartPromise
          ) {
            return;
          }

          const second = await realCtx.probe(setup, label, signal);
          if (second !== null) {
            watchdogRecoveries = 0;
            watchdogExhaustedLogged = false;
            lastHealthOkAt = Date.now();
            return;
          }

          if (Date.now() - lastRecoveryTs < watchdogCooldownMs) {
            return;
          }
          if (watchdogRecoveries >= 3) {
            if (activeSetup?.autoFallback && activeBundle && triedFallbackStrategies.size < 4) {
              const candidatePool = [
                ...(Array.isArray(activeSetup.fallbackStrategies)
                  ? activeSetup.fallbackStrategies
                  : []),
                ...STRATEGIES,
                ...(Array.isArray(activeBundle.strategies) ? activeBundle.strategies : []),
              ];
              const seenCandidates = new Set();
              for (const cand of candidatePool) {
                if (seenCandidates.has(cand)) continue;
                seenCandidates.add(cand);
                if (
                  Array.isArray(activeBundle.strategies) &&
                  activeBundle.strategies.includes(cand) &&
                  !triedFallbackStrategies.has(cand)
                ) {
                  fallbackTarget = cand;
                  break;
                }
              }
            }
            if (!fallbackTarget) {
              if (!watchdogExhaustedLogged) {
                watchdogExhaustedLogged = true;
                pushLog(
                  'Обход не отвечает после 3 переподключений — проверьте сеть или активный VPN-туннель'
                );
              }
              return;
            }
          } else {
            watchdogRecoveries += 1;
            lastRecoveryTs = Date.now();
            shouldRecover = true;
          }
        } catch {
          // Ignore transient probe/cancellation errors
        } finally {
          watchdogInFlight = false;
        }

        if (
          fallbackTarget &&
          status === 'active' &&
          activeSetup?.netWatchdog &&
          !(signal && signal.aborted) &&
          !restartPromise
        ) {
          triedFallbackStrategies.add(fallbackTarget);
          activeStrategy = fallbackTarget;
          if (lastStartOpts) lastStartOpts.strategy = fallbackTarget;
          watchdogRecoveries = 0;
          watchdogExhaustedLogged = false;
          lastRecoveryTs = Date.now();
          pushLog(`Стратегия не отвечает — автопереключение на резервную ${fallbackTarget}…`);
          void restartActive({ reason: 'fallback', flushDns: true }).catch(() => {});
          return;
        }

        if (
          shouldRecover &&
          status === 'active' &&
          activeSetup?.netWatchdog &&
          !(signal && signal.aborted) &&
          !restartPromise
        ) {
          void restartActive({ reason: 'watchdog', flushDns: true }).catch(() => {});
        }
      };

      watchdogTimer = setInterval(check, watchdogIntervalMs);
      if (typeof watchdogTimer.unref === 'function') {
        watchdogTimer.unref();
      }
    }

    function startTelemetry(realCtx, pid, signal) {
      stopTelemetry();
      if (!metricsIntervalMs || metricsIntervalMs <= 0) return;

      const sample = async () => {
        if (status !== 'active' || (signal && signal.aborted) || telemetryInFlight) return;
        telemetryInFlight = true;
        try {
          const uptimeSec = startedAt ? Math.max(0, Math.floor((Date.now() - startedAt) / 1000)) : 0;
          let memoryMb = null;
          let cpuPercent = null;
          if (realCtx && typeof realCtx.sampleMetrics === 'function') {
            const custom = await realCtx.sampleMetrics(pid, signal);
            if (custom) {
              memoryMb = custom.memoryMb ?? null;
              cpuPercent = custom.cpuPercent ?? null;
            }
          } else if (pid && realCtx && realCtx.tasklistPath) {
            const res = await runCommandWithTimeout(
              realCtx.tasklistPath,
              ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'],
              2500,
              signal
            );
            if (res.code === 0) {
              memoryMb = parseTasklistMemoryMb(res.stdout);
            }
          }
          if (status === 'active') {
            lastMetrics = { memoryMb, cpuPercent, uptimeSec, restarts };
            emitEvent({ type: 'metrics', ...lastMetrics });
          }
        } catch {
          // Ignore transient telemetry errors
        } finally {
          telemetryInFlight = false;
        }
      };

      void sample();
      telemetryTimer = setInterval(sample, metricsIntervalMs);
      if (typeof telemetryTimer.unref === 'function') {
        telemetryTimer.unref();
      }
    }

    async function killOwnedChild() {
      const child = ownedChild;
      ownedChild = null;
      if (!child) return;
      if (childExitListener) {
        if (watchedChild) {
          watchedChild.removeListener('exit', childExitListener);
        }
        child.removeListener('exit', childExitListener);
        childExitListener = null;
      }
      watchedChild = null;
      if (child.exitCode !== null || child.signalCode !== null) {
        return;
      }
      const pid = child.pid;
      await new Promise((resolve) => {
        let taskkillTimer = null;
        const cleanupTimers = () => {
          clearTimeout(timeout);
          if (taskkillTimer) {
            clearTimeout(taskkillTimer);
            taskkillTimer = null;
          }
        };

        const timeout = setTimeout(() => {
          cleanupTimers();
          try {
            child.kill('SIGKILL');
          } catch {
            // ignore
          }
          resolve();
        }, 2500);

        if (platform === 'win32' && pid > 0) {
          taskkillTimer = setTimeout(() => {
            try {
              const sysRoot = env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows';
              const taskkillPath = path.join(sysRoot, 'System32', 'taskkill.exe');
              execFile(
                taskkillPath,
                ['/PID', String(pid), '/T', '/F'],
                { windowsHide: true, timeout: 2000 },
                () => {}
              );
            } catch {
              // ignore taskkill fallback errors
            }
          }, 1000);
        }

        child.once('exit', () => {
          cleanupTimers();
          resolve();
        });

        try {
          child.kill();
        } catch {
          cleanupTimers();
          resolve();
        }
      });
    }

    function createRealContext() {
      if (typeof contextFactory === 'function') {
        return contextFactory({ platform, env });
      }
      if (platform !== 'win32') {
        throw new Error('Запуск winws/winws2 доступен только в Windows.');
      }
      const systemRoot = env.SystemRoot || env.SYSTEMROOT;
      if (!systemRoot) {
        throw new Error('Не найден SystemRoot.');
      }
      const sys32 = path.join(systemRoot, 'System32');
      const curlPath = path.join(sys32, 'curl.exe');
      const tasklistPath = path.join(sys32, 'tasklist.exe');
      const ipconfigPath = path.join(sys32, 'ipconfig.exe');

      return {
        curlPath,
        tasklistPath,
        async flushDns(signal) {
          await runCommandWithTimeout(ipconfigPath, ['/flushdns'], 3500, signal).catch(() => {});
        },
        async ensureIdle(signal) {
          const res = await runCommandWithTimeout(
            tasklistPath,
            ['/FO', 'CSV', '/NH'],
            6000,
            signal
          );
          if (res.code !== 0) {
            throw new Error('Не удалось проверить, запущен ли другой экземпляр Zapret.');
          }
          const running = res.stdout.split(/\r?\n/).some((line) => {
            const first = line.split(',')[0] || '';
            const image = first.replace(/^"|"$/g, '').toLowerCase();
            return image === 'winws.exe' || image === 'winws2.exe';
          });
          if (running) {
            throw new Error(
              'Уже работает другой Zapret. Остановите его вручную перед запуском.'
            );
          }
        },
        async startProcess(bundle, setup, strategy, signal) {
          checkCancel(signal);
          await this.ensureIdle(signal);
          ensureBundleRuntimeFiles(bundle.root);
          const netshPath = path.join(sys32, 'netsh.exe');
          await runCommandWithTimeout(
            netshPath,
            ['interface', 'tcp', 'set', 'global', 'timestamps=enabled'],
            3000,
            signal
          ).catch(() => {});
          const args = bundle.args(strategy, setup.profile, setup.game, {
            youtubeWsMode: setup.youtubeWsMode,
            discordVoiceBoost: setup.discordVoiceBoost !== false,
          });
          const exePath = path.join(bundle.binDir, bundle.executable);
          const childEnv = { ...env };
          delete childEnv.EXEDIR;

          checkCancel(signal);
          let child;
          try {
            child = spawn(exePath, args, {
              cwd: bundle.binDir,
              env: childEnv,
              windowsHide: true,
              stdio: 'ignore',
            });
          } catch (err) {
            throw new Error(`Не удалось запустить ${bundle.executable}: ${err.message}`);
          }

          let spawnError = null;
          let exitedCode = null;
          const onEarlyError = (err) => {
            spawnError = err;
          };
          const onEarlyExit = (code) => {
            exitedCode = code;
          };
          child.once('error', onEarlyError);
          child.once('exit', onEarlyExit);

          ownedChild = child;
          try {
            for (let i = 0; i < 5; i += 1) {
              checkCancel(signal);
              if (spawnError) {
                throw new Error(`Не удалось запустить ${bundle.executable}: ${spawnError.message}`);
              }
              if (exitedCode !== null) {
                throw new Error(
                  `${bundle.executable} завершился (${exitedCode}). Проверьте права администратора, драйвер WinDivert и файлы релиза.`
                );
              }
              await sleep(120, signal);
            }
            if (spawnError) {
              throw new Error(`Не удалось запустить ${bundle.executable}: ${spawnError.message}`);
            }
            if (exitedCode !== null) {
              throw new Error(
                `${bundle.executable} завершился (${exitedCode}). Проверьте права администратора, драйвер WinDivert и файлы релиза.`
              );
            }
          } catch (err) {
            child.removeListener('error', onEarlyError);
            child.removeListener('exit', onEarlyExit);
            await killOwnedChild();
            throw err;
          }

          child.removeListener('error', onEarlyError);
          child.removeListener('exit', onEarlyExit);
          return child;
        },
        async probe(setup, label, signal) {
          if (label === 'Игра · TCP') {
            if (!setup.game) throw new Error('Не задан адрес игры.');
            return tcpProbe(setup.game.ip, setup.game.port, 2000, signal);
          }
          const curlOne = async (url, maxHttp = 400) => {
            const res = await runCommandWithTimeout(
              curlPath,
              [
                '--disable',
                '--silent',
                '--head',
                '--noproxy',
                '*',
                '--connect-timeout',
                '3',
                '--max-time',
                '5',
                '--output',
                'NUL',
                '--write-out',
                '%{http_code}',
                url,
              ],
              6000,
              signal
            );
            checkCancel(signal);
            const code = parseInt(res.stdout.trim(), 10) || 0;
            return res.code === 0 && code >= 200 && code < maxHttp;
          };
          const started = Date.now();
          if (label === 'YouTube · Превью') {
            const ok = await curlOne('https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg');
            return ok ? Date.now() - started : null;
          }
          if (label === 'YouTube · HTTPS') {
            const ok = await curlOne('https://www.youtube.com/');
            return ok ? Date.now() - started : null;
          }
          const okWeb = await curlOne('https://discord.com/');
          if (!okWeb) return null;
          const okGateway = await curlOne('https://gateway.discord.gg/', 500);
          return okGateway ? Date.now() - started : null;
        },
      };
    }

    function validateSetup(opts) {
      const profile = opts?.profile || 'all';
      if (!PROFILE_IDS.has(profile)) {
        throw new Error('Неизвестный профиль.');
      }
      const rawGame = typeof opts?.game === 'string' ? opts.game.trim() : '';
      let game = null;
      if (rawGame && (profile === 'games' || profile === 'all')) {
        game = parseSocketAddr(rawGame);
      }
      if (profile === 'games' && !game) {
        throw new Error('Укажите IP и порт игрового сервера в разделе «Профили».');
      }
      const folder = typeof opts?.folder === 'string' ? opts.folder.trim() : '';
      if (!folder) {
        throw new Error('Укажите или скачайте пакет стратегий Flowseal в настройках.');
      }
      return {
        profile,
        game,
        folder,
        autotestMode: opts?.autotestMode === 'full' ? 'full' : 'fast',
        youtubeWsMode:
          typeof opts?.youtubeWsMode === 'string' ? opts.youtubeWsMode : 'ws-disorder',
        discordVoiceBoost: opts?.discordVoiceBoost !== false,
        autoRestart: typeof opts?.autoRestart === 'boolean' ? opts.autoRestart : true,
        netWatchdog: opts?.netWatchdog !== false,
        autoFallback: opts?.autoFallback !== false,
        fallbackStrategies: Array.isArray(opts?.fallbackStrategies)
          ? opts.fallbackStrategies.filter(isValidStrategyFilename)
          : [],
      };
    }

    async function runTrial(real, bundle, setup, strategy, index, total, signal) {
      const name = strategy || 'Без Zapret';
      progress = { index, total, strategy: name };
      emitEvent({ type: 'progress', index, total, strategy: name });
      pushLog(`Проверка: ${name}`);

      let child = null;
      if (strategy && real) {
        child = await real.startProcess(bundle, setup, strategy, signal);
      }

      const checks = [];
      try {
        const labels = labelsFor(setup.profile, setup.game);
        for (let targetIndex = 0; targetIndex < labels.length; targetIndex += 1) {
          const label = labels[targetIndex];
          let passes = 0;
          let elapsed = 0;
          for (let attempt = 0; attempt < 2; attempt += 1) {
            checkCancel(signal);
            if (child && (child.exitCode !== null || child.signalCode !== null)) {
              throw new Error(
                `${bundle.executable} завершился (${child.exitCode ?? child.signalCode}). Проверьте права администратора, драйвер WinDivert и файлы релиза.`
              );
            }

            const measured = await real.probe(setup, label, signal);
            if (measured !== null) {
              passes += 1;
              elapsed += measured;
            }
          }
          let extra = null;
          if (label === 'YouTube · HTTPS') {
            let previewMs = null;
            try {
              previewMs = await real.probe(setup, 'YouTube · Превью', signal);
            } catch (err) {
              if (err && err.isCancelled) throw err;
              previewMs = null;
            }
            extra = {
              label: 'Превью (i.ytimg.com)',
              ok: previewMs !== null,
              latencyMs: previewMs,
            };
          }
          const checkObj = {
            label,
            passes,
            latencyMs: passes > 0 ? Math.floor(elapsed / passes) : null,
          };
          if (extra) {
            checkObj.extra = extra;
          }
          checks.push(checkObj);
        }
        checkCancel(signal);
        if (child && (child.exitCode !== null || child.signalCode !== null)) {
          throw new Error(
            `${bundle.executable} завершился (${child.exitCode ?? child.signalCode}). Проверьте права администратора, драйвер WinDivert и файлы релиза.`
          );
        }
      } finally {
        if (child) {
          await killOwnedChild();
        }
      }

      const trialObj = { strategy: name, checks };
      trials.push(trialObj);
      emitEvent({ type: 'trial', trial: trialObj });
      return trialObj;
    }

    async function start(opts = {}) {
      if (status !== 'off') {
        throw new Error('Движок уже выполняет операцию.');
      }
      const strategy = opts.strategy || STRATEGIES[0];
      if (!isValidStrategyFilename(strategy)) {
        throw new Error('Стратегия не поддерживается.');
      }

      const setup = validateSetup(opts);
      lastStartOpts = { ...opts, strategy };
      const controller = new AbortController();
      currentAbort = controller;
      status = 'starting';
      activeProfile = setup.profile;
      activeStrategy = strategy;
      activeExecutable = null;
      progress = null;
      pausedReason = null;
      restarts = 0;
      crashRestarts = 0;
      lastMetrics = null;
      watchdogTick = 0;
      watchdogRecoveries = 0;
      watchdogExhaustedLogged = false;
      lastRecoveryTs = 0;
      lastHealthOkAt = null;
      triedFallbackStrategies = new Set([strategy]);
      activeBundle = null;
      activeRealCtx = null;
      activeSetup = setup;

      const taskPromise = (async () => {
        try {
          checkCancel(controller.signal);
          const real = createRealContext();
          activeRealCtx = real;
          await real.ensureIdle(controller.signal);
          const bundle = openBundle(setup.folder);
          activeBundle = bundle;
          const child = await real.startProcess(bundle, setup, strategy, controller.signal);
          const pid = child.pid || 0;
          lastLaunchTs = Date.now();
          attachRealWatcher(real, bundle, child, strategy, setup, controller.signal);

          checkCancel(controller.signal);
          status = 'active';
          activePid = pid;
          activeExecutable = bundle.executable;
          startedAt = Date.now();
          startTelemetry(real, pid, controller.signal);
          startWatchdog(real, setup, controller.signal);
          pushLog(`${bundle.executable} (${bundle.version}) запущен · PID ${pid}`);
          emitEvent({
            type: 'active',
            pid,
            strategy,
            executable: bundle.executable,
            profile: setup.profile,
            startedAt,
            restarts,
          });
        } catch (err) {
          stopTelemetry();
          stopWatchdog();
          await killOwnedChild();
          status = 'off';
          activePid = null;
          activeExecutable = null;
          startedAt = null;
          currentAbort = null;
          activeBundle = null;
          activeRealCtx = null;
          activeSetup = null;
          if (err && err.isCancelled) {
            pushLog('Остановлено');
            emitEvent({ type: 'stopped' });
          } else {
            const message = err ? err.message : String(err);
            pushLog(message);
            emitEvent({ type: 'error', message });
          }
        }
      })();

      currentTask = taskPromise;
      return taskPromise;
    }

    async function autotest(opts = {}) {
      if (status !== 'off') {
        throw new Error('Движок уже выполняет операцию.');
      }

      const setup = validateSetup(opts);
      const onlyStrategy =
        typeof opts.onlyStrategy === 'string' && opts.onlyStrategy.trim()
          ? opts.onlyStrategy.trim()
          : null;
      if (onlyStrategy && !isValidStrategyFilename(onlyStrategy)) {
        throw new Error('Стратегия не поддерживается.');
      }
      setup.onlyStrategy = onlyStrategy;

      const controller = new AbortController();
      currentAbort = controller;
      status = 'testing';
      activeProfile = setup.profile;
      activeStrategy = null;
      activeExecutable = null;
      trials = [];
      recommended = null;
      progress = null;

      const taskPromise = (async () => {
        try {
          checkCancel(controller.signal);
          const real = createRealContext();
          await real.ensureIdle(controller.signal);
          const bundle = openBundle(setup.folder);
          if (bundle.strategies.length === 0) {
            throw new Error('В папке релиза не найдено совместимых стратегий general*.bat.');
          }
          activeExecutable = bundle.executable;

          let pool;
          if (onlyStrategy) {
            if (!bundle.strategies.includes(onlyStrategy)) {
              throw new Error('Стратегия не поддерживается.');
            }
            pool = [onlyStrategy];
          } else if (setup.autotestMode === 'full') {
            pool = bundle.strategies;
          } else {
            const fast = EXTENDED_FAST_STRATEGIES.filter((s) => bundle.strategies.includes(s));
            pool = fast.length > 0 ? fast : bundle.strategies.slice(0, 4);
          }

          const total = pool.length + 1;
          const collected = [];
          const baseline = await runTrial(real, bundle, setup, null, 0, total, controller.signal);
          if (baseline.checks.every((c) => c.passes === 2)) {
            pushLog('Все выбранные проверки прошли без Zapret. Перебор не нужен.');
          } else {
            for (let i = 0; i < pool.length; i += 1) {
              checkCancel(controller.signal);
              const strat = pool[i];
              try {
                const t = await runTrial(
                  real,
                  bundle,
                  setup,
                  strat,
                  i + 1,
                  total,
                  controller.signal
                );
                collected.push(t);
              } catch (err) {
                if (err && err.isCancelled) throw err;
                checkCancel(controller.signal);
                pushLog(`${strat}: ${err.message}`);
              }
            }
          }

          checkCancel(controller.signal);
          const choice = recommend(baseline, collected);
          const passingStrategies = collected
            .filter(
              (t) =>
                Array.isArray(t.checks) &&
                t.checks.length === baseline.checks.length &&
                t.checks.every((c) => c.passes === 2)
            )
            .map((t) => ({
              strategy: t.strategy,
              totalLatency: t.checks.reduce(
                (sum, c) => sum + (typeof c.latencyMs === 'number' ? c.latencyMs : 60000),
                0
              ),
            }))
            .sort((a, b) => a.totalLatency - b.totalLatency)
            .map((x) => x.strategy);
          recommended = choice;
          status = 'off';
          activeExecutable = null;
          progress = null;
          currentAbort = null;
          pushLog(
            choice
              ? `Рекомендация: ${choice}. Ожидает подтверждения.`
              : 'Подбор завершён без рекомендации.'
          );
          emitEvent({ type: 'done', recommended: choice, passingStrategies });
        } catch (err) {
          await killOwnedChild();
          status = 'off';
          activeExecutable = null;
          progress = null;
          currentAbort = null;
          if (err && err.isCancelled) {
            pushLog('Остановлено');
            emitEvent({ type: 'stopped' });
          } else {
            const message = err ? err.message : String(err);
            pushLog(message);
            emitEvent({ type: 'error', message });
          }
        }
      })();

      currentTask = taskPromise;
      return taskPromise;
    }

    async function stop() {
      if (status === 'off') {
        return;
      }
      const wasActive =
        status === 'active' || status === 'restarting' || status === 'paused';
      status = 'stopping';
      pausedReason = null;
      stopTelemetry();
      stopWatchdog();
      if (currentAbort) {
        currentAbort.abort();
      }
      await killOwnedChild();
      if (restartPromise) {
        await restartPromise.catch(() => {});
      }
      if (currentTask) {
        await currentTask.catch(() => {});
      }
      if (wasActive || status !== 'off') {
        status = 'off';
        activePid = null;
        activeExecutable = null;
        startedAt = null;
        pausedReason = null;
        progress = null;
        lastMetrics = null;
        currentAbort = null;
        activeBundle = null;
        activeRealCtx = null;
        activeSetup = null;
        pushLog('Остановлено');
        emitEvent({ type: 'stopped' });
      }
    }

    async function pause({ reason = 'VPN' } = {}) {
      if (status !== 'active') {
        return { ok: false };
      }
      if (restartPromise) {
        await restartPromise.catch(() => {});
      }
      if (status !== 'active') {
        return { ok: false };
      }
      stopTelemetry();
      stopWatchdog();
      await killOwnedChild();
      status = 'paused';
      pausedReason = String(reason || 'VPN');
      activePid = null;
      startedAt = null;
      lastMetrics = null;
      pushLog(`Обход поставлен на паузу (${pausedReason})`);
      emitEvent({ type: 'paused', reason: pausedReason, strategy: activeStrategy });
      return { ok: true, reason: pausedReason };
    }

    async function resume({ flushDns = true } = {}) {
      if (restartPromise) {
        return restartPromise;
      }
      if (
        status !== 'paused' ||
        !lastStartOpts ||
        !activeRealCtx ||
        !activeSetup ||
        !currentAbort
      ) {
        return { ok: false };
      }

      status = 'restarting';
      pausedReason = null;
      restarts += 1;
      const strategy = activeStrategy;
      const setup = activeSetup;
      const realCtx = activeRealCtx;
      const signal = currentAbort.signal;

      pushLog('Возобновление обхода после отключения VPN…');
      emitEvent({ type: 'restarting', attempt: restarts, max: 3, reason: 'resume-vpn' });

      restartPromise = (async () => {
        try {
          checkCancel(signal);
          if (restartSettleMs > 0) {
            await sleep(restartSettleMs, signal);
          }
          if (flushDns && typeof realCtx.flushDns === 'function') {
            try {
              await realCtx.flushDns(signal);
            } catch {
              // ignore DNS flush errors
            }
          }
          checkCancel(signal);
          const bundle = openBundle(setup.folder);
          activeBundle = bundle;
          const nextChild = await realCtx.startProcess(bundle, setup, strategy, signal);
          lastLaunchTs = Date.now();
          status = 'active';
          activePid = nextChild.pid || 0;
          activeExecutable = bundle.executable;
          startedAt = Date.now();
          watchdogRecoveries = 0;
          watchdogExhaustedLogged = false;
          attachRealWatcher(realCtx, bundle, nextChild, strategy, setup, signal);
          startTelemetry(realCtx, activePid, signal);
          startWatchdog(realCtx, setup, signal);
          pushLog(`${bundle.executable} возобновлён после паузы · PID ${activePid}`);
          emitEvent({
            type: 'active',
            pid: activePid,
            strategy,
            executable: bundle.executable,
            profile: setup.profile,
            startedAt,
            restarts,
            reason: 'resume-vpn',
          });
          return { ok: true };
        } catch (err) {
          await killOwnedChild();
          if (status !== 'stopping') {
            status = 'off';
            activePid = null;
            activeExecutable = null;
            startedAt = null;
            currentAbort = null;
            activeBundle = null;
            activeRealCtx = null;
            activeSetup = null;
          }
          if (err && err.isCancelled) {
            if (status !== 'stopping') {
              pushLog('Остановлено');
              emitEvent({ type: 'stopped' });
            }
            return { ok: false, cancelled: true };
          }
          const msg = err ? err.message : String(err);
          if (status !== 'stopping') {
            pushLog(msg);
            emitEvent({ type: 'error', message: msg });
          }
          return { ok: false, error: msg };
        } finally {
          restartPromise = null;
        }
      })();

      return restartPromise;
    }

    async function restartActive({ reason = 'manual', flushDns = false } = {}) {
      if (restartPromise) {
        return restartPromise;
      }
      if (
        status !== 'active' ||
        !lastStartOpts ||
        !activeBundle ||
        !activeRealCtx ||
        !activeSetup ||
        !currentAbort
      ) {
        return { ok: false };
      }

      const reasonMap = {
        'network-change': 'Изменение сети / VPN',
        watchdog: 'Потеря отклика обхода',
        fallback: 'Переключение на резервную стратегию',
        switch: 'Смена стратегии',
        resume: 'Выход из сна',
        manual: 'Ручное переподключение',
      };
      const reasonLabel = reasonMap[reason] || 'Переподключение';
      if (
        reason === 'network-change' ||
        reason === 'manual' ||
        reason === 'resume' ||
        reason === 'fallback' ||
        reason === 'switch'
      ) {
        watchdogRecoveries = 0;
        watchdogExhaustedLogged = false;
      }
      lastRecoveryTs = Date.now();
      status = 'restarting';
      stopTelemetry();
      stopWatchdog();
      restarts += 1;
      activePid = null;
      const execName = activeBundle.executable;
      const strategy = activeStrategy;
      const setup = activeSetup;
      const realCtx = activeRealCtx;
      const signal = currentAbort.signal;

      pushLog(`Переподключение ${execName}: ${reasonLabel}…`);
      emitEvent({ type: 'restarting', attempt: restarts, max: 3, reason });

      restartPromise = (async () => {
        try {
          checkCancel(signal);
          await killOwnedChild();
          if (restartSettleMs > 0) {
            await sleep(restartSettleMs, signal);
          }
          if (flushDns && typeof realCtx.flushDns === 'function') {
            try {
              await realCtx.flushDns(signal);
            } catch {
              // ignore DNS flush errors
            }
          }
          checkCancel(signal);
          const bundle = openBundle(setup.folder);
          activeBundle = bundle;
          const nextChild = await realCtx.startProcess(bundle, setup, strategy, signal);
          lastLaunchTs = Date.now();
          status = 'active';
          activePid = nextChild.pid || 0;
          activeExecutable = bundle.executable;
          startedAt = Date.now();
          attachRealWatcher(realCtx, bundle, nextChild, strategy, setup, signal);
          startTelemetry(realCtx, activePid, signal);
          startWatchdog(realCtx, setup, signal);
          pushLog(`${bundle.executable} переподключён (${reasonLabel}) · PID ${activePid}`);
          emitEvent({
            type: 'active',
            pid: activePid,
            strategy,
            executable: bundle.executable,
            profile: setup.profile,
            startedAt,
            restarts,
            reason,
          });
          return { ok: true };
        } catch (err) {
          await killOwnedChild();
          if (status !== 'stopping') {
            status = 'off';
            activePid = null;
            activeExecutable = null;
            startedAt = null;
            currentAbort = null;
            activeBundle = null;
            activeRealCtx = null;
            activeSetup = null;
          }
          if (err && err.isCancelled) {
            if (status !== 'stopping') {
              pushLog('Остановлено');
              emitEvent({ type: 'stopped' });
            }
            return { ok: false, cancelled: true };
          }
          const msg = err ? err.message : String(err);
          if (status !== 'stopping') {
            pushLog(msg);
            emitEvent({ type: 'error', message: msg });
          }
          return { ok: false, error: msg };
        } finally {
          restartPromise = null;
        }
      })();

      return restartPromise;
    }

    async function switchStrategy(nextStrategy) {
      if (!isValidStrategyFilename(nextStrategy)) {
        throw new Error('Стратегия не поддерживается.');
      }
      if (status === 'paused') {
        activeStrategy = nextStrategy;
        if (lastStartOpts) lastStartOpts.strategy = nextStrategy;
        triedFallbackStrategies = new Set([nextStrategy]);
        pushLog(`Выбрана стратегия ${nextStrategy} (будет запущена после паузы)`);
        return { ok: true, deferred: true };
      }
      if (status !== 'active') {
        return { ok: false };
      }
      activeStrategy = nextStrategy;
      if (lastStartOpts) lastStartOpts.strategy = nextStrategy;
      triedFallbackStrategies = new Set([nextStrategy]);
      watchdogRecoveries = 0;
      watchdogExhaustedLogged = false;
      return restartActive({ reason: 'switch', flushDns: false });
    }

    async function quickCheck(opts = {}) {
      const profile = activeSetup ? activeSetup.profile : opts?.profile || 'all';
      if (!PROFILE_IDS.has(profile)) {
        throw new Error('Неизвестный профиль.');
      }
      let game = activeSetup ? activeSetup.game : null;
      if (!game && typeof opts?.game === 'string' && opts.game.trim()) {
        if (profile === 'games' || profile === 'all') {
          game = parseSocketAddr(opts.game);
        }
      }
      if (profile === 'games' && !game) {
        throw new Error('Укажите IP и порт игрового сервера в разделе «Профили».');
      }

      const setup = { profile, game };
      const realCtx = activeRealCtx || createRealContext();
      const signal = currentAbort ? currentAbort.signal : undefined;
      const labels = labelsFor(profile, game);
      const checks = [];

      for (const label of labels) {
        let measured = null;
        try {
          measured = await realCtx.probe(setup, label, signal);
        } catch (err) {
          if (err && err.isCancelled) throw err;
          measured = null;
        }
        const checkObj = {
          label,
          passes: measured !== null ? 2 : 0,
          latencyMs: measured,
        };
        if (label === 'YouTube · HTTPS') {
          let previewMs = null;
          try {
            previewMs = await realCtx.probe(setup, 'YouTube · Превью', signal);
          } catch (err) {
            if (err && err.isCancelled) throw err;
            previewMs = null;
          }
          checkObj.extra = {
            label: 'Превью (i.ytimg.com)',
            ok: previewMs !== null,
            latencyMs: previewMs,
          };
        }
        checks.push(checkObj);
      }

      const checkedAt = new Date().toISOString();
      lastHealthOkAt = checks.every((c) => c.passes === 2) ? Date.now() : lastHealthOkAt;
      lastQuickCheck = {
        checkedAt,
        strategy: activeStrategy || (typeof opts?.strategy === 'string' ? opts.strategy : null),
        checks,
      };
      emitEvent({ type: 'quickCheck', ...lastQuickCheck });
      return { ok: true, ...lastQuickCheck };
    }

    function setRuntimeOptions({ autoRestart, netWatchdog, autoFallback, fallbackStrategies } = {}) {
      const cleanFallbacks = Array.isArray(fallbackStrategies)
        ? fallbackStrategies.filter(isValidStrategyFilename)
        : null;
      if (lastStartOpts) {
        if (typeof autoRestart === 'boolean') lastStartOpts.autoRestart = autoRestart;
        if (typeof netWatchdog === 'boolean') lastStartOpts.netWatchdog = netWatchdog;
        if (typeof autoFallback === 'boolean') lastStartOpts.autoFallback = autoFallback;
        if (cleanFallbacks) lastStartOpts.fallbackStrategies = cleanFallbacks;
      }
      if (activeSetup) {
        if (typeof autoRestart === 'boolean') activeSetup.autoRestart = autoRestart;
        if (typeof netWatchdog === 'boolean') activeSetup.netWatchdog = netWatchdog;
        if (typeof autoFallback === 'boolean') activeSetup.autoFallback = autoFallback;
        if (cleanFallbacks) activeSetup.fallbackStrategies = cleanFallbacks;
      }
      if (status === 'active' && activeRealCtx && activeSetup && currentAbort) {
        if (typeof netWatchdog === 'boolean') {
          if (netWatchdog) {
            if (!watchdogTimer) {
              startWatchdog(activeRealCtx, activeSetup, currentAbort.signal);
            }
          } else {
            stopWatchdog();
          }
        }
      }
    }

    async function dispose() {
      await stop();
      emitter.removeAllListeners();
    }

    return Object.assign(emitter, {
      getSnapshot,
      start,
      autotest,
      stop,
      pause,
      resume,
      switchStrategy,
      quickCheck,
      restartActive,
      setRuntimeOptions,
      dispose,
    });
  }

  return {
    VERSION,
    VIDEO_HOSTS,
    CHAT_HOSTS,
    STRATEGIES,
    EXTENDED_FAST_STRATEGIES,
    PROFILES,
    YOUTUBE_WS_MODES,
    parseSocketAddr,
    tokenize,
    compile,
    openBundle,
    discoverStrategies,
    naturalSortStrategies,
    isValidStrategyFilename,
    readUserLists,
    writeUserLists,
    getIpsetMode,
    setIpsetMode,
    ensureBundleRuntimeFiles,
    previewStrategy,
    labelsFor,
    recommend,
    createEngine,
  };
})();

module.exports = {
  VERSION,
  VIDEO_HOSTS,
  CHAT_HOSTS,
  STRATEGIES,
  EXTENDED_FAST_STRATEGIES,
  PROFILES,
  YOUTUBE_WS_MODES,
  parseSocketAddr,
  tokenize,
  compile,
  openBundle,
  discoverStrategies,
  naturalSortStrategies,
  isValidStrategyFilename,
  readUserLists,
  writeUserLists,
  getIpsetMode,
  setIpsetMode,
  ensureBundleRuntimeFiles,
  previewStrategy,
  labelsFor,
  recommend,
  createEngine,
};
