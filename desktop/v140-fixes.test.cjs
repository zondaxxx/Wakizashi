'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const EventEmitter = require('node:events');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const {
  compile,
  openBundle,
  getIpsetMode,
  setIpsetMode,
  ensureBundleRuntimeFiles,
  previewStrategy,
} = require('./engine.cjs');
const {
  DNS_PRESETS,
  buildDnsQueryPacket,
  parseDnsARecords,
  probeDnsServer,
  queryDnsTcp,
  hasLegacyDeadDns,
  resolveDnsPresetId,
} = require('./dns-presets.cjs');
const {
  applyAiHostsFix,
  clearAiHostsFix,
  discoverAiGateways,
  getAiHostsStatus,
} = require('./ai-unblock.cjs');
const {
  PROTO_TAG_INTERMEDIATE,
  createTgWsProxy,
  parseClientHandshake,
} = require('./tg-ws-proxy.cjs');
const { clearDiscordCache } = require('./diagnostics.cjs');
const { runAutoFix } = require('./autofix.cjs');
const { createStore } = require('./store.cjs');

const EXP_LIKE_V2_BAT = `@echo off
start "zapret: %~n0" /min "%BIN%winws2.exe" ^
--wf-tcp-out=80,443 ^
--wf-udp-out=443,19294-19344,50000-50100 ^
--ipcache-hostname=1 ^
--ipcache-lifetime=86400 ^
--lua-init=@%LUA%zapret-lib.lua ^
--lua-init=@%LUA%blobs.lua ^
--lua-init="zero256=string.rep('\\0',256)" ^
--blob=tls7:@%BIN%tls_clienthello_www_google_com.bin ^
%YoutubeWSOptions% ^
--template=i ^
--lua-desync=fake:blob=fake_default_quic:repeats=2 ^
--template=h ^
--lua-desync=fake:blob=fake_default_tls:repeats=2 ^
%YoutubeWSProfile% ^
--name="Youtube" ^
--filter-tcp=443 ^
--hostlist=%LISTS%list-google.txt ^
--payload=tls_client_hello ^
--lua-desync=multisplit:pos=1 ^
--new ^
--name="Googlevideo" ^
--filter-tcp=443 ^
--hostlist-domains=googlevideo.com ^
--payload=tls_client_hello ^
--lua-desync=multisplit:pos=2 ^
--new ^
--name="Discord Voice" ^
--template=h ^
--filter-udp=19294-19344,50000-50100 ^
--filter-l7=discord,stun ^
--payload=discord_ip_discovery,stun ^
--lua-desync=fake:blob=ACTIVE_DISCORD:repeats=6 ^
--new ^
--name="Domain Quic" ^
--filter-l7=quic ^
--hostlist=%LISTS%list-general.txt ^
--payload=quic_initial ^
--lua-desync=fake:blob=quic_google:repeats=2
`;

test('compileV2 supports Flowseal 2.0.0 EXP flags, Googlevideo, standalone QUIC, and Discord Voice boost', () => {
  const argsAll = compile(EXP_LIKE_V2_BAT, 'all', null, {
    youtubeWsMode: 'ws-disorder',
    discordVoiceBoost: true,
  });

  // Deduplicates --ipcache-hostname=1 even when present in both script and %YoutubeWSOptions%
  assert.equal(argsAll.filter((a) => a === '--ipcache-hostname=1').length, 1);
  assert.equal(argsAll.includes('--ipcache-lifetime=86400'), true);
  assert.equal(argsAll.includes('--lua-init=zero256=string.rep(\'\\0\',256)'), true);
  assert.equal(argsAll.includes('--blob=tls7:@tls_clienthello_www_google_com.bin'.replace('@', '@')), false);
  assert.equal(argsAll.some((a) => a.startsWith('--blob=tls7:')), true);

  // Standalone --filter-l7=quic without --filter-udp= must open UDP 443 in --wf-udp-out
  const wfUdp = argsAll.find((a) => a.startsWith('--wf-udp-out='));
  assert.ok(wfUdp);
  assert.equal(wfUdp.includes('443'), true);
  assert.equal(wfUdp.includes('3478'), true);
  assert.equal(wfUdp.includes('50000-65535'), true);

  // Discord Voice boost upgrades L7 filter and adds unknown DTLS desync
  assert.equal(argsAll.includes('--filter-l7=discord,stun,unknown'), true);
  assert.equal(argsAll.includes('--payload=unknown'), true);
  assert.equal(argsAll.includes('--lua-desync=fake:blob=quic_google2:repeats=4'), true);

  // Video profile preserves both GooglevideoWS and Googlevideo
  const argsVideo = compile(EXP_LIKE_V2_BAT, 'video', null, { youtubeWsMode: 'ws-disorder' });
  assert.equal(argsVideo.includes('--name=Googlevideo'), true);
  assert.equal(argsVideo.includes('--name=GooglevideoWS'), true);
});

test('ipset mode switches between loaded, none, and any with backup preservation', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wakizashi-ipset-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'bin'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'lua'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'lists'), { recursive: true });
    for (const f of ['winws2.exe', 'WinDivert64.sys', 'WinDivert.dll', 'cygwin1.dll']) {
      fs.writeFileSync(path.join(tmpDir, 'bin', f), 'x');
    }
    for (const f of ['blobs.lua', 'zapret-lib.lua', 'zapret-antidpi.lua']) {
      fs.writeFileSync(path.join(tmpDir, 'lua', f), '-- lua');
    }
    fs.writeFileSync(path.join(tmpDir, 'service.bat'), 'set "LOCAL_VERSION=2.0.0"\r\n');
    fs.writeFileSync(path.join(tmpDir, 'general (EXP).bat'), EXP_LIKE_V2_BAT);
    fs.writeFileSync(path.join(tmpDir, 'lists', 'ipset-all.txt'), '1.1.1.0/24\r\n8.8.8.0/24\r\n');

    ensureBundleRuntimeFiles(tmpDir);
    assert.equal(getIpsetMode(tmpDir).mode, 'loaded');
    assert.equal(getIpsetMode(tmpDir).lines, 2);

    const anyRes = setIpsetMode(tmpDir, 'any');
    assert.equal(anyRes.ok, true);
    assert.equal(getIpsetMode(tmpDir).mode, 'any');
    assert.equal(getIpsetMode(tmpDir).hasBackup, true);

    const noneRes = setIpsetMode(tmpDir, 'none');
    assert.equal(noneRes.ok, true);
    assert.equal(getIpsetMode(tmpDir).mode, 'none');

    const loadedRes = setIpsetMode(tmpDir, 'loaded');
    assert.equal(loadedRes.ok, true);
    assert.equal(getIpsetMode(tmpDir).mode, 'loaded');
    assert.equal(getIpsetMode(tmpDir).lines, 2);

    const preview = previewStrategy({
      folder: tmpDir,
      profile: 'all',
      strategy: 'general (EXP).bat',
    });
    assert.equal(preview.ok, true);
    assert.equal(preview.args.includes('--filter-l7=discord,stun,unknown'), true);
    assert.equal(openBundle(tmpDir).strategies.includes('general (EXP).bat'), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

function buildDnsAResponse(txId, hostname, ipStr) {
  const q = buildDnsQueryPacket(hostname, txId);
  const respHeader = Buffer.from(q.subarray(0, 12));
  respHeader.writeUInt16BE(0x8180, 2);
  respHeader.writeUInt16BE(1, 6); // ANCOUNT = 1
  const question = q.subarray(12);
  const octets = ipStr.split('.').map((n) => parseInt(n, 10));
  const answer = Buffer.from([
    0xc0, 0x0c, // pointer to offset 12
    0x00, 0x01, // TYPE A
    0x00, 0x01, // CLASS IN
    0x00, 0x00, 0x00, 0x3c, // TTL 60
    0x00, 0x04, // RDLENGTH 4
    octets[0], octets[1], octets[2], octets[3],
  ]);
  return Buffer.concat([respHeader, question, answer]);
}

test('dns-presets parses A records, rejects 0.0.0.0 sinkholes, queries TCP/53, and detects legacy dead IPs', async () => {
  assert.equal(resolveDnsPresetId('xbox-dns'), 'malw-dns');
  assert.equal(hasLegacyDeadDns(['176.99.11.77', '80.78.247.254']), true);
  assert.equal(hasLegacyDeadDns(['111.88.96.54']), true);
  assert.equal(hasLegacyDeadDns(['164.5.224.81']), false);

  const txId = Buffer.from([0xab, 0xcd]);
  const realReply = buildDnsAResponse(txId, 'chatgpt.com', '48.102.233.174');
  assert.deepEqual(parseDnsARecords(realReply), ['48.102.233.174']);

  // Sinkhole rejection over UDP mock
  const sinkholeDgram = {
    createSocket() {
      const sock = new EventEmitter();
      sock.close = () => {};
      sock.send = (packet, _port, _ip, cb) => {
        cb(null);
        setTimeout(() => {
          sock.emit('message', buildDnsAResponse(packet.subarray(0, 2), 'chatgpt.com', '0.0.0.0'));
        }, 5);
      };
      return sock;
    },
  };
  const sinkRes = await probeDnsServer('111.88.96.54', {
    timeoutMs: 300,
    dgramImpl: sinkholeDgram,
    hostname: 'chatgpt.com',
  });
  assert.equal(sinkRes.ok, false);
  assert.equal(sinkRes.error.includes('Sinkhole'), true);

  // TCP/53 query against real local TCP mock socket
  const tcpSrv = net.createServer((sock) => {
    sock.once('data', (chunk) => {
      const queryMsg = chunk.subarray(2);
      const reply = buildDnsAResponse(queryMsg.subarray(0, 2), 'claude.ai', '48.102.233.174');
      const framed = Buffer.alloc(2 + reply.length);
      framed.writeUInt16BE(reply.length, 0);
      reply.copy(framed, 2);
      sock.end(framed);
    });
  });
  await new Promise((resolve) => tcpSrv.listen(0, '127.0.0.1', resolve));
  const { port: tcpPort } = tcpSrv.address();
  try {
    const wrappedNet = {
      connect(_opts, cb) {
        return net.connect({ host: '127.0.0.1', port: tcpPort }, cb);
      },
    };
    const tcpRes = await queryDnsTcp('164.5.224.81', 'claude.ai', {
      timeoutMs: 500,
      netImpl: wrappedNet,
    });
    assert.equal(tcpRes.ok, true);
    assert.deepEqual(tcpRes.resolvedIps, ['48.102.233.174']);
  } finally {
    await new Promise((resolve) => tcpSrv.close(resolve));
  }
});

test('ai-unblock discovers gateway, writes AI + Telegram hosts preserving ytimg block, and clears cleanly', async () => {
  const discovered = await discoverAiGateways({
    providers: [{ id: 'malw-dns', label: 'Malw', servers: ['164.5.224.81'] }],
    tcpQueryFn: async (_ip, domain) => ({
      ok: true,
      resolvedIps: [domain === 'chatgpt.com' || domain === 'claude.ai' ? '48.102.233.174' : '48.102.233.174'],
    }),
    httpsProbeFn: async (ip) => ({ ok: ip === '48.102.233.174', statusCode: 200, latencyMs: 12 }),
  });
  assert.equal(discovered.ok, true);
  assert.equal(discovered.gatewayIp, '48.102.233.174');
  assert.equal(discovered.entries.some((e) => e.host === 'chatgpt.com' && e.ip === '48.102.233.174'), true);

  const tmpHostsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wakizashi-hosts-'));
  const hostsPath = path.join(tmpHostsDir, 'hosts');
  try {
    fs.writeFileSync(
      hostsPath,
      '# >>> zapret-ui ytimg >>>\r\n142.251.144.4 i.ytimg.com\r\n# <<< zapret-ui ytimg <<<\r\n',
      'utf8'
    );

    const applied = await applyAiHostsFix({
      hostsPath,
      platform: 'darwin',
      discoverFn: async () => discovered,
    });
    assert.equal(applied.ok, true);
    assert.equal(applied.gatewayIp, '48.102.233.174');

    const content = fs.readFileSync(hostsPath, 'utf8');
    assert.equal(content.includes('142.251.144.4 i.ytimg.com'), true);
    assert.equal(content.includes('48.102.233.174 chatgpt.com'), true);
    assert.equal(content.includes('149.154.167.220 t.me'), true);
    assert.equal(content.includes('162.159.138.232 discord.com'), true);

    const status = getAiHostsStatus({ hostsPath });
    assert.equal(status.present, true);
    assert.equal(status.gatewayIp, '48.102.233.174');
    assert.equal(status.aiCount > 10, true);
    assert.equal(status.telegramCount > 10, true);

    const cleared = await clearAiHostsFix({ hostsPath, platform: 'darwin' });
    assert.equal(cleared.ok, true);
    const afterClear = fs.readFileSync(hostsPath, 'utf8');
    assert.equal(afterClear.includes('142.251.144.4 i.ytimg.com'), true);
    assert.equal(afterClear.includes('chatgpt.com'), false);
    assert.equal(afterClear.includes('t.me'), false);
  } finally {
    fs.rmSync(tmpHostsDir, { recursive: true, force: true });
  }
});

test('tg-ws-proxy performs full MTProto Obfuscated2 <-> RFC6455 WebSocket cryptographic relay', async () => {
  // Local plain-socket mock masquerading as tls.connect for deterministic RFC 6455 handshake & echo test
  const wsEvents = [];
  const wsServer = net.createServer((sock) => {
    let upgraded = false;
    let buf = Buffer.alloc(0);
    let tgDec = null;
    let tgEnc = null;
    let gotRelayInit = false;

    const unmaskWs = (frameBuf) => {
      if (frameBuf.length < 2) return null;
      const opcode = frameBuf[0] & 0x0f;
      const masked = (frameBuf[1] & 0x80) !== 0;
      let len = frameBuf[1] & 0x7f;
      let off = 2;
      if (len === 126) {
        if (frameBuf.length < 4) return null;
        len = frameBuf.readUInt16BE(2);
        off = 4;
      }
      const maskLen = masked ? 4 : 0;
      if (frameBuf.length < off + maskLen + len) return null;
      let payload = Buffer.from(frameBuf.subarray(off + maskLen, off + maskLen + len));
      if (masked) {
        const mask = frameBuf.subarray(off, off + 4);
        for (let i = 0; i < len; i += 1) payload[i] ^= mask[i & 3];
      }
      return { opcode, payload, consumed: off + maskLen + len };
    };

    const sendServerWs = (payload) => {
      const len = payload.length;
      const hdr = Buffer.from([0x82, len]);
      sock.write(Buffer.concat([hdr, payload]));
    };

    sock.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (!upgraded) {
        const idx = buf.indexOf('\r\n\r\n');
        if (idx === -1) return;
        const reqText = buf.subarray(0, idx).toString('latin1');
        wsEvents.push(reqText.split('\r\n')[0]);
        buf = Buffer.from(buf.subarray(idx + 4));
        upgraded = true;
        sock.write(
          'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n'
        );
      }
      while (upgraded && buf.length > 0) {
        const frame = unmaskWs(buf);
        if (!frame) break;
        buf = Buffer.from(buf.subarray(frame.consumed));
        if (frame.opcode !== 0x02) continue;

        if (!gotRelayInit) {
          assert.equal(frame.payload.length, 64);
          gotRelayInit = true;
          const init = frame.payload;
          tgDec = crypto.createCipheriv('aes-256-ctr', init.subarray(8, 40), init.subarray(40, 56));
          const decryptedInit = tgDec.update(init);
          assert.equal(decryptedInit.subarray(56, 60).equals(PROTO_TAG_INTERMEDIATE), true);
          assert.equal(decryptedInit.readInt16LE(60), 2);

          const rev = Buffer.from(init.subarray(8, 56)).reverse();
          tgEnc = crypto.createCipheriv('aes-256-ctr', rev.subarray(0, 32), rev.subarray(32, 48));
        } else {
          const plain = tgDec.update(frame.payload);
          const msgLen = plain.readInt32LE(0);
          const bodyText = plain.subarray(4, 4 + msgLen).toString('utf8');
          const ack = Buffer.from(`OK:${bodyText}`, 'utf8');
          const replyFrame = Buffer.alloc(4 + ack.length);
          replyFrame.writeInt32LE(ack.length, 0);
          ack.copy(replyFrame, 4);
          sendServerWs(tgEnc.update(replyFrame));
        }
      }
    });
  });
  await new Promise((resolve) => wsServer.listen(0, '127.0.0.1', resolve));
  const { port: wsMockPort } = wsServer.address();

  const fakeTls = {
    connect(_opts) {
      const s = net.connect({ host: '127.0.0.1', port: wsMockPort });
      s.once('connect', () => s.emit('secureConnect'));
      return s;
    },
  };

  const proxy = createTgWsProxy({ host: '127.0.0.1', port: 0, tlsImpl: fakeTls });
  try {
    // Pick random high port via net probe first (0 works too in start if allowed, let's test explicit port)
    const tmpSrv = net.createServer();
    await new Promise((r) => tmpSrv.listen(0, '127.0.0.1', r));
    const freePort = tmpSrv.address().port;
    await new Promise((r) => tmpSrv.close(r));

    const st = await proxy.start({ port: freePort });
    assert.equal(st.running, true);
    assert.equal(st.port, freePort);

    // Client constructs real MTProto Obfuscated2 INTERMEDIATE handshake for DC 2
    const init = crypto.randomBytes(64);
    init[0] = 0x11;
    const cltEnc = crypto.createCipheriv('aes-256-ctr', init.subarray(8, 40), init.subarray(40, 56));
    const encStream = cltEnc.update(init);
    const tailPlain = Buffer.concat([PROTO_TAG_INTERMEDIATE, Buffer.from([0x02, 0x00, 0x99, 0x88])]);
    for (let i = 0; i < 8; i += 1) {
      init[56 + i] = tailPlain[i] ^ (encStream[56 + i] ^ init[56 + i]);
    }
    const rev = Buffer.from(init.subarray(8, 56)).reverse();
    const cltDec = crypto.createCipheriv('aes-256-ctr', rev.subarray(0, 32), rev.subarray(32, 48));

    // Sanity check parseClientHandshake unit helper
    const parsedCheck = parseClientHandshake(init, '');
    assert.equal(parsedCheck.ok, true);
    assert.equal(parsedCheck.dc, 2);

    const payload = Buffer.from('ping-mtproto', 'utf8');
    const mtpMsg = Buffer.alloc(4 + payload.length);
    mtpMsg.writeInt32LE(payload.length, 0);
    payload.copy(mtpMsg, 4);

    const clientSock = net.connect({ host: '127.0.0.1', port: freePort }, () => {
      clientSock.write(Buffer.concat([init, cltEnc.update(mtpMsg)]));
    });

    const echoedPlain = await new Promise((resolve, reject) => {
      const chunks = [];
      const timer = setTimeout(() => reject(new Error('Client echo timeout')), 3000);
      clientSock.on('data', (chunk) => {
        chunks.push(cltDec.update(chunk));
        const total = Buffer.concat(chunks);
        if (total.length >= 4) {
          const rLen = total.readInt32LE(0);
          if (total.length >= 4 + rLen) {
            clearTimeout(timer);
            resolve(total.subarray(4, 4 + rLen).toString('utf8'));
          }
        }
      });
      clientSock.once('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    clientSock.destroy();
    assert.equal(echoedPlain, 'OK:ping-mtproto');
    assert.equal(wsEvents[0], 'GET /apiws HTTP/1.1');
    const afterStats = proxy.getStatus();
    assert.equal(afterStats.wsConnections >= 1, true);
  } finally {
    await proxy.stop();
    await new Promise((resolve) => wsServer.close(resolve));
  }
});

test('clearDiscordCache and autofix legacy Xbox DNS rescue behave deterministically', async () => {
  const tmpAppData = fs.mkdtempSync(path.join(os.tmpdir(), 'wakizashi-appdata-'));
  try {
    const dcCache = path.join(tmpAppData, 'discord', 'Cache');
    const dcCodeCache = path.join(tmpAppData, 'discord', 'Code Cache');
    fs.mkdirSync(dcCache, { recursive: true });
    fs.mkdirSync(dcCodeCache, { recursive: true });
    fs.writeFileSync(path.join(dcCache, 'data_0'), 'stale');

    const killed = [];
    const res = await clearDiscordCache({
      platform: 'win32',
      env: { ...process.env, APPDATA: tmpAppData },
      execFileImpl: (cmd, args, _opts, cb) => {
        killed.push({ cmd, args });
        cb(null, '', '');
      },
    });
    assert.equal(res.ok, true);
    assert.equal(res.clearedDirs.length, 2);
    assert.equal(fs.existsSync(dcCache), false);
    assert.equal(killed.some((k) => k.args.includes('Discord.exe')), true);
  } finally {
    fs.rmSync(tmpAppData, { recursive: true, force: true });
  }

  // Legacy dead 176.99.11.77 DNS rescue in runAutoFix
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wakizashi-af-rescue-'));
  try {
    const store = createStore(path.join(tmpDir, 'config.json'), {});
    store.load();
    const rescueDns = [];
    const res = await runAutoFix({
      mode: 'app',
      folder: '',
      isElevated: true,
      platform: 'win32',
      store,
      execFileImpl: (_cmd, _args, _opts, cb) => cb(null, '', ''),
      scanConflictsImpl: async () => ({
        supported: true,
        dpiApps: [],
        services: [],
        trafficFilters: [],
        tunnels: [],
        adapters: [],
        proxy: { enabled: false },
      }),
      listInstalledReleasesImpl: () => [],
      probeUrlImpl: async () => ({ ok: true, code: 200, body: 'loc=RU\n', latencyMs: 25 }),
      getYtimgHostsStatusImpl: () => ({ ok: true, active: true, ip: '142.251.144.4', domains: [] }),
      getSystemDnsStatusImpl: async () => ({
        supported: true,
        adapters: [{ interfaceIndex: 5, name: 'Ethernet' }],
        activePresetId: 'custom',
        activeServers: ['176.99.11.77', '80.78.247.254'],
      }),
      probeAllDnsPresetsImpl: async () => ({
        results: { 'malw-dns': { ok: true, latencyMs: 14 } },
      }),
      applySystemDnsImpl: async ({ presetId }) => {
        rescueDns.push(presetId);
        return {
          ok: true,
          presetId,
          servers: ['164.5.224.81', '179.254.166.171'],
          status: {
            supported: true,
            adapters: [{ interfaceIndex: 5, name: 'Ethernet' }],
            activePresetId: presetId,
            activeServers: ['164.5.224.81', '179.254.166.171'],
          },
        };
      },
      getAiHostsStatusImpl: () => ({ ok: true, present: false, gatewayIp: null }),
      applyAiHostsFixImpl: async () => ({
        ok: true,
        gatewayIp: '48.102.233.174',
        status: { ok: true, present: true, gatewayIp: '48.102.233.174' },
      }),
      probeTelegramWsImpl: async () => ({ ok: true, latencyMs: 16 }),
    });

    assert.equal(res.ok, true);
    assert.deepEqual(rescueDns, ['malw-dns']);
    assert.equal(res.appliedDnsPresetId, 'malw-dns');
    assert.equal(res.steps.length, 6);
    const tgStep = res.steps.find((s) => s.id === 'telegram_ws');
    assert.equal(tgStep.status, 'ok');
    assert.equal(DNS_PRESETS.some((p) => p.id === 'malw-dns'), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('app-updater and downloader fall back from GitHub API 403/network errors to web redirect and win32 curl --noproxy', async () => {
  const { parseTagFromReleaseLocation } = require('./github-http.cjs');
  const { checkAppUpdate, downloadAppUpdate } = require('./app-updater.cjs');
  const { checkFlowsealLatest } = require('./downloader.cjs');

  assert.deepEqual(
    parseTagFromReleaseLocation('https://github.com/zondaxxx/Wakizashi/releases/tag/v1.4.0'),
    { tagName: 'v1.4.0', noReleases: false }
  );
  assert.deepEqual(
    parseTagFromReleaseLocation('https://github.com/Flowseal/zapret-discord-youtube/releases/tag/2.0.0'),
    { tagName: '2.0.0', noReleases: false }
  );
  assert.deepEqual(
    parseTagFromReleaseLocation('https://github.com/zondaxxx/Wakizashi/releases'),
    { tagName: '', noReleases: true }
  );

  // 1. checkAppUpdate survives api.github.com 403 rate-limit via 302 Location redirect
  const appCheck = await checkAppUpdate({
    currentVersion: '1.3.0',
    useFallback: true,
    platform: 'darwin',
    fetchImpl: async (url) => {
      if (String(url).includes('api.github.com')) {
        return { ok: false, status: 403, headers: new Map() };
      }
      return {
        ok: false,
        status: 302,
        headers: new Map([['location', 'https://github.com/zondaxxx/Wakizashi/releases/tag/v1.4.0']]),
      };
    },
  });
  assert.equal(appCheck.ok, true);
  assert.equal(appCheck.hasUpdate, true);
  assert.equal(appCheck.latestVersion, '1.4.0');
  assert.equal(appCheck.installerName, 'Wakizashi-Setup-1.4.0.exe');
  assert.equal(
    appCheck.installerUrl,
    'https://github.com/zondaxxx/Wakizashi/releases/download/v1.4.0/Wakizashi-Setup-1.4.0.exe'
  );
  assert.equal(
    appCheck.checksumsUrl,
    'https://github.com/zondaxxx/Wakizashi/releases/download/v1.4.0/SHA256SUMS.txt'
  );

  // 2. checkFlowsealLatest survives network error on api.github.com via win32 curl --noproxy *
  const curlCalls = [];
  const flowsealCheck = await checkFlowsealLatest({
    useFallback: true,
    platform: 'win32',
    fetchImpl: async () => {
      throw new TypeError('fetch failed');
    },
    execFileImpl: (cmd, args, _opts, cb) => {
      curlCalls.push({ cmd, args });
      cb(null, '302\thttps://github.com/Flowseal/zapret-discord-youtube/releases/tag/2.0.0', '');
    },
  });
  assert.equal(flowsealCheck.latestTag, '2.0.0');
  assert.equal(flowsealCheck.isUpToDate, true);
  assert.equal(curlCalls.some((c) => c.cmd.endsWith('curl.exe') && c.args.includes('--noproxy')), true);

  // 3. downloadAppUpdate verifies SHA-256 even when falling back to win32 curl.exe
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wakizashi-dl-fallback-'));
  try {
    const stubPayload = Buffer.from('wakizashi-1.4.0-exe-stub');
    const stubSha = crypto.createHash('sha256').update(stubPayload).digest('hex');

    const res = await downloadAppUpdate({
      installerUrl: appCheck.installerUrl,
      installerName: appCheck.installerName,
      checksumsUrl: appCheck.checksumsUrl,
      destDir: tmpDir,
      useFallback: true,
      platform: 'win32',
      fetchImpl: async () => {
        throw new TypeError('fetch failed');
      },
      execFileImpl: (_cmd, args, _opts, cb) => {
        const outIdx = args.indexOf('--output');
        if (outIdx !== -1 && args[outIdx + 1]) {
          fs.writeFileSync(args[outIdx + 1], stubPayload);
          cb(null, '', '');
          return;
        }
        cb(null, `${stubSha}  Wakizashi-Setup-1.4.0.exe\n\n__WAK_CODE__:200`, '');
      },
    });
    assert.equal(res.ok, true);
    assert.equal(res.sha256, stubSha);
    assert.equal(fs.existsSync(res.filePath), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
