'use strict';

const net = require('node:net');
const path = require('node:path');
const crypto = require('node:crypto');
const dgram = require('node:dgram');
const { execFile } = require('node:child_process');

const DNS_PRESETS = Object.freeze([
  Object.freeze({
    id: 'malw-dns',
    label: 'Malw AI DNS (ChatGPT / Claude / Gemini)',
    badge: 'ИИ · Проверен',
    servers: Object.freeze(['164.5.224.81', '179.254.166.171']),
    description:
      'Рабочий умный DNS (dns.malw.link): проксирует ChatGPT, Claude, Gemini, Copilot, Grok и Xbox в обход региональных ограничений.',
  }),
  Object.freeze({
    id: 'comss-dns',
    label: 'Comss.one DNS (Нейросети + резерв)',
    badge: 'ИИ · Резерв',
    servers: Object.freeze(['212.109.195.93', '212.109.221.20']),
    description:
      'Умный DNS (dns.comss.one): маршрутизирует ChatGPT и Copilot с базовой фильтрацией рекламы.',
  }),
  Object.freeze({
    id: 'cloudflare',
    label: 'Cloudflare DNS',
    badge: 'Быстрый',
    servers: Object.freeze(['1.1.1.1', '1.0.0.1']),
    description: 'Быстрый публичный резолвер Cloudflare без фильтрации провайдера.',
  }),
  Object.freeze({
    id: 'google',
    label: 'Google Public DNS',
    badge: 'Классика',
    servers: Object.freeze(['8.8.8.8', '8.8.4.4']),
    description: 'Стабильный глобальный DNS от Google.',
  }),
  Object.freeze({
    id: 'adguard',
    label: 'AdGuard DNS',
    badge: 'Без рекламы',
    servers: Object.freeze(['94.140.14.14', '94.140.15.15']),
    description: 'Блокировка рекламы и трекеров на уровне DNS.',
  }),
  Object.freeze({
    id: 'auto',
    label: 'Авто (DHCP / провайдер)',
    badge: 'Сброс',
    servers: Object.freeze([]),
    description: 'Возвращает автоматическое получение DNS от роутера и провайдера.',
  }),
]);

const LEGACY_DEAD_DNS_IPS = Object.freeze([
  '176.99.11.77',
  '80.78.247.254',
  '109.73.193.146',
  '111.88.96.54',
  '111.88.96.55',
]);

const DNS_PRESET_ALIASES = Object.freeze({
  'xbox-dns': 'malw-dns',
});

function resolveDnsPresetId(presetId) {
  const key = String(presetId || '').trim();
  return DNS_PRESET_ALIASES[key] || key;
}

function hasLegacyDeadDns(servers) {
  if (!Array.isArray(servers)) return false;
  return servers.some((s) => LEGACY_DEAD_DNS_IPS.includes(String(s || '').trim()));
}

/** Skip a compressed or uncompressed DNS name inside a DNS wire message, returning next offset. */
function skipDnsName(msg, startOffset) {
  let offset = startOffset;
  let steps = 0;
  while (offset < msg.length && steps < 128) {
    steps += 1;
    const len = msg[offset];
    if (len === 0) return offset + 1;
    if ((len & 0xc0) === 0xc0) {
      return offset + 2;
    }
    offset += 1 + len;
  }
  return -1;
}

/** Parse IPv4 A records from an RFC 1035 DNS wire response. */
function parseDnsARecords(msg) {
  if (!Buffer.isBuffer(msg) || msg.length < 12) return [];
  const qdCount = msg.readUInt16BE(4);
  const anCount = msg.readUInt16BE(6);
  if (anCount === 0) return [];

  let offset = 12;
  for (let i = 0; i < qdCount; i += 1) {
    offset = skipDnsName(msg, offset);
    if (offset < 0 || offset + 4 > msg.length) return [];
    offset += 4;
  }

  const ips = [];
  for (let i = 0; i < anCount; i += 1) {
    offset = skipDnsName(msg, offset);
    if (offset < 0 || offset + 10 > msg.length) break;
    const type = msg.readUInt16BE(offset);
    const cls = msg.readUInt16BE(offset + 2);
    const rdLength = msg.readUInt16BE(offset + 8);
    offset += 10;
    if (offset + rdLength > msg.length) break;
    if (type === 1 && cls === 1 && rdLength === 4) {
      ips.push(`${msg[offset]}.${msg[offset + 1]}.${msg[offset + 2]}.${msg[offset + 3]}`);
    }
    offset += rdLength;
  }
  return ips;
}

const SKIP_ADAPTER_RE =
  /loopback|hyper-v|vethernet|wsl|vmware|virtualbox|wintun|wireguard|amnezia|happ|sing-?box|sing-?tun|tap-windows|openvpn|tailscale|zerotier|clash|mihomo|nekobox|hiddify|adguard|mullvad|nordlynx|proton|outline|tun2socks|\bvpn\b/i;

/** Build an RFC 1035 standard UDP A-record DNS query packet. */
function buildDnsQueryPacket(hostname = 'openai.com', txId = crypto.randomBytes(2)) {
  const labels = String(hostname || 'openai.com')
    .trim()
    .split('.')
    .filter(Boolean);
  const qnameChunks = [];
  for (const label of labels) {
    const b = Buffer.from(label, 'ascii');
    if (b.length === 0 || b.length > 63) continue;
    qnameChunks.push(Buffer.from([b.length]), b);
  }
  qnameChunks.push(Buffer.from([0]));
  const qname = Buffer.concat(qnameChunks);

  const header = Buffer.alloc(12);
  Buffer.from(txId).copy(header, 0, 0, 2);
  header.writeUInt16BE(0x0100, 2); // Standard query, Recursion Desired
  header.writeUInt16BE(1, 4); // QDCOUNT = 1

  const tail = Buffer.alloc(4);
  tail.writeUInt16BE(1, 0); // QTYPE = A
  tail.writeUInt16BE(1, 2); // QCLASS = IN

  return Buffer.concat([header, qname, tail]);
}

/** Probe a single DNS server over UDP/53 and verify QR response + matching txId + non-sinkhole A record. */
function probeDnsServer(
  ip,
  {
    timeoutMs = 2000,
    dgramImpl = dgram,
    hostname = 'chatgpt.com',
    rejectSinkhole = true,
  } = {}
) {
  return new Promise((resolve) => {
    if (!ip || net.isIP(ip) !== 4) {
      resolve({ ip: ip || '', ok: false, latencyMs: null, resolvedIps: [], error: 'Некорректный IPv4' });
      return;
    }

    let settled = false;
    let socket;
    let timer = null;
    const txId = crypto.randomBytes(2);
    const packet = buildDnsQueryPacket(hostname, txId);
    const started = Date.now();

    const finish = (ok, detail = '', resolvedIps = []) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (socket) {
        try {
          socket.close();
        } catch {
          // ignore close errors
        }
      }
      resolve({
        ip,
        ok,
        latencyMs: ok ? Date.now() - started : null,
        resolvedIps,
        error: ok ? null : detail || 'Не отвечает',
      });
    };

    try {
      socket = dgramImpl.createSocket('udp4');
    } catch (err) {
      finish(false, err ? err.message : 'UDP недоступен');
      return;
    }

    timer = setTimeout(() => finish(false, 'Таймаут'), timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();

    socket.once('error', (err) => finish(false, err ? err.message : 'Ошибка UDP'));
    socket.on('message', (msg) => {
      if (!Buffer.isBuffer(msg) || msg.length < 12) return;
      if (!msg.subarray(0, 2).equals(txId)) return;
      if ((msg[2] & 0x80) === 0) return;
      const ips = parseDnsARecords(msg);
      if (rejectSinkhole && ips.length > 0 && ips.every((addr) => addr === '0.0.0.0' || addr === '127.0.0.1')) {
        finish(false, `Sinkhole (${ips[0]})`, ips);
        return;
      }
      finish(true, '', ips);
    });

    try {
      socket.send(packet, 53, ip, (err) => {
        if (err) finish(false, err.message);
      });
    } catch (err) {
      finish(false, err ? err.message : 'Ошибка отправки');
    }
  });
}

/** Query a DNS A record over TCP/53 (bypasses ISP transparent UDP/53 interception). */
function queryDnsTcp(ip, hostname = 'chatgpt.com', { timeoutMs = 2500, netImpl = net } = {}) {
  return new Promise((resolve) => {
    if (!ip || net.isIP(ip) !== 4) {
      resolve({ ip: ip || '', ok: false, latencyMs: null, resolvedIps: [], error: 'Некорректный IPv4' });
      return;
    }

    let settled = false;
    let socket = null;
    let timer = null;
    const chunks = [];
    const txId = crypto.randomBytes(2);
    const packet = buildDnsQueryPacket(hostname, txId);
    const framed = Buffer.alloc(packet.length + 2);
    framed.writeUInt16BE(packet.length, 0);
    packet.copy(framed, 2);
    const started = Date.now();

    const finish = (ok, detail = '', resolvedIps = []) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (socket) {
        try {
          socket.destroy();
        } catch {
          // ignore
        }
      }
      resolve({
        ip,
        ok,
        latencyMs: ok ? Date.now() - started : null,
        resolvedIps,
        error: ok ? null : detail || 'Нет ответа по TCP/53',
      });
    };

    timer = setTimeout(() => finish(false, 'Таймаут TCP/53'), timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();

    try {
      socket = netImpl.connect({ host: ip, port: 53 }, () => {
        socket.write(framed);
      });
    } catch (err) {
      finish(false, err ? err.message : 'Ошибка подключения TCP/53');
      return;
    }

    socket.once('error', (err) => finish(false, err ? err.message : 'Ошибка TCP/53'));
    socket.on('data', (chunk) => {
      chunks.push(chunk);
      const buf = Buffer.concat(chunks);
      if (buf.length < 2) return;
      const msgLen = buf.readUInt16BE(0);
      if (buf.length < 2 + msgLen) return;
      const msg = buf.subarray(2, 2 + msgLen);
      if (msg.length < 12 || !msg.subarray(0, 2).equals(txId) || (msg[2] & 0x80) === 0) {
        finish(false, 'Некорректный DNS-ответ');
        return;
      }
      const ips = parseDnsARecords(msg);
      if (ips.length === 0) {
        finish(false, 'Пустой A-ответ', []);
        return;
      }
      if (ips.every((addr) => addr === '0.0.0.0' || addr === '127.0.0.1')) {
        finish(false, `Sinkhole (${ips[0]})`, ips);
        return;
      }
      finish(true, '', ips);
    });
  });
}

/** Probe primary DNS server of each static preset in parallel. */
async function probeAllDnsPresets({ timeoutMs = 2000, dgramImpl = dgram } = {}) {
  const staticPresets = DNS_PRESETS.filter((p) => p.servers.length > 0);
  const probes = await Promise.all(
    staticPresets.map(async (preset) => {
      const res = await probeDnsServer(preset.servers[0], { timeoutMs, dgramImpl });
      return [preset.id, res];
    })
  );
  return {
    checkedAt: new Date().toISOString(),
    results: Object.fromEntries(probes),
  };
}

/** Identify which DNS preset matches a list of configured IPv4 servers. */
function matchDnsPreset(servers) {
  const clean = Array.isArray(servers)
    ? servers.map((s) => String(s || '').trim()).filter((s) => net.isIP(s) === 4)
    : [];
  if (clean.length === 0) return 'auto';
  for (const preset of DNS_PRESETS) {
    if (preset.servers.length === 0) continue;
    if (preset.servers.includes(clean[0])) {
      return preset.id;
    }
  }
  return 'custom';
}

function parseDnsAdaptersJson(stdout) {
  const raw = String(stdout || '').trim();
  if (!raw) return [];
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  const items = Array.isArray(parsed) ? parsed : [parsed];
  const out = [];
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const ifIndex = Number(item.InterfaceIndex);
    const name = String(item.Name || item.InterfaceAlias || '').trim();
    const desc = String(item.InterfaceDescription || '').trim();
    if (!Number.isInteger(ifIndex) || ifIndex <= 0 || !name) continue;
    if (SKIP_ADAPTER_RE.test(name) || SKIP_ADAPTER_RE.test(desc)) continue;
    const servers = Array.isArray(item.Servers)
      ? item.Servers.map((s) => String(s || '').trim()).filter((s) => net.isIP(s) === 4)
      : [];
    out.push({
      interfaceIndex: ifIndex,
      name,
      description: desc || name,
      servers,
    });
  }
  return out;
}

function execPsAsync(execFileImpl, cmd, args, { env = process.env, timeout = 5000 } = {}) {
  return new Promise((resolve) => {
    try {
      execFileImpl(
        cmd,
        args,
        { windowsHide: true, timeout, maxBuffer: 4 * 1024 * 1024, env },
        (err, stdout, stderr) => {
          resolve({
            ok: !err,
            stdout: String(stdout || ''),
            stderr: String(stderr || ''),
            error: err ? err.message : '',
          });
        }
      );
    } catch (err) {
      resolve({ ok: false, stdout: '', stderr: '', error: err ? err.message : '' });
    }
  });
}

function getPsAndIpconfig(env = process.env) {
  const sysRoot = env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows';
  const sys32 = path.win32.join(sysRoot, 'System32');
  return {
    powershellPath: path.win32.join(sys32, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ipconfigPath: path.win32.join(sys32, 'ipconfig.exe'),
  };
}

/** Query active physical Windows adapters and their current IPv4 DNS servers. */
async function getSystemDnsStatus({
  platform = process.platform,
  env = process.env,
  execFileImpl = execFile,
} = {}) {
  if (platform !== 'win32') {
    return {
      supported: false,
      adapters: [],
      activePresetId: 'auto',
      activeServers: [],
    };
  }

  const { powershellPath } = getPsAndIpconfig(env);
  const psScript = [
    '$up = Get-NetAdapter | Where-Object { $_.Status -eq "Up" }',
    '$res = foreach ($a in $up) {',
    '  $cfg = Get-DnsClientServerAddress -InterfaceIndex $a.InterfaceIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue',
    '  $srv = if ($cfg -and $cfg.ServerAddresses) { @($cfg.ServerAddresses) } else { @() }',
    '  [PSCustomObject]@{ InterfaceIndex = [int]$a.InterfaceIndex; Name = [string]$a.Name; InterfaceDescription = [string]$a.InterfaceDescription; Servers = $srv }',
    '}',
    '@($res) | ConvertTo-Json -Compress -Depth 3',
  ].join('; ');

  const res = await execPsAsync(
    execFileImpl,
    powershellPath,
    ['-NoProfile', '-NonInteractive', '-Command', psScript],
    { env, timeout: 6000 }
  );
  if (!res.ok) {
    return {
      supported: true,
      adapters: [],
      activePresetId: 'auto',
      activeServers: [],
      error: res.stderr.trim() || res.error || 'Не удалось получить настройки DNS',
    };
  }

  const adapters = parseDnsAdaptersJson(res.stdout);
  const firstStatic = adapters.find((a) => a.servers.length > 0);
  const activeServers = firstStatic ? firstStatic.servers : [];
  return {
    supported: true,
    adapters,
    activePresetId: matchDnsPreset(activeServers),
    activeServers,
  };
}

/** Apply a DNS preset (or DHCP auto / custom IPv4 list) to physical Windows adapters. */
async function applySystemDns({
  presetId = 'malw-dns',
  customServers = [],
  platform = process.platform,
  env = process.env,
  execFileImpl = execFile,
} = {}) {
  if (platform !== 'win32') {
    return {
      ok: false,
      error: 'Настройка системного DNS поддерживается только в Windows.',
    };
  }

  const resolvedId = resolveDnsPresetId(presetId);
  let targetServers = [];
  if (resolvedId === 'custom') {
    const clean = (Array.isArray(customServers) ? customServers : [customServers])
      .map((s) => String(s || '').trim())
      .filter(Boolean);
    if (clean.length === 0 || clean.length > 2 || !clean.every((ip) => net.isIP(ip) === 4)) {
      return { ok: false, error: 'Укажите 1 или 2 корректных IPv4-адреса DNS.' };
    }
    targetServers = clean;
  } else {
    const preset = DNS_PRESETS.find((p) => p.id === resolvedId);
    if (!preset) {
      return { ok: false, error: `Неизвестный DNS-пресет: ${presetId}` };
    }
    targetServers = [...preset.servers];
  }

  const currentStatus = await getSystemDnsStatus({ platform, env, execFileImpl });
  const targetAdapters = currentStatus.adapters || [];
  if (targetAdapters.length === 0) {
    return {
      ok: false,
      error: 'Не найдено активных физических адаптеров (Ethernet / Wi-Fi) для настройки DNS.',
    };
  }

  const { powershellPath, ipconfigPath } = getPsAndIpconfig(env);
  const idList = targetAdapters.map((a) => String(a.interfaceIndex)).join(',');
  const psScript = [
    '$ids = $env:WAK_DNS_IFACES -split "," | ForEach-Object { [int]$_ }',
    '$srv = if ($env:WAK_DNS_SERVERS) { $env:WAK_DNS_SERVERS -split "," } else { @() }',
    'foreach ($id in $ids) {',
    '  if ($srv.Count -eq 0) {',
    '    Set-DnsClientServerAddress -InterfaceIndex $id -ResetServerAddresses -ErrorAction Stop',
    '  } else {',
    '    Set-DnsClientServerAddress -InterfaceIndex $id -ServerAddresses $srv -ErrorAction Stop',
    '  }',
    '}',
  ].join('; ');

  const applyRes = await execPsAsync(
    execFileImpl,
    powershellPath,
    ['-NoProfile', '-NonInteractive', '-Command', psScript],
    {
      env: {
        ...env,
        WAK_DNS_IFACES: idList,
        WAK_DNS_SERVERS: targetServers.join(','),
      },
      timeout: 8000,
    }
  );

  if (!applyRes.ok) {
    const detail = `${applyRes.stderr || ''} ${applyRes.error || ''}`;
    if (/access is denied|отказано в доступе|permission|requested operation requires elevation/i.test(detail)) {
      return {
        ok: false,
        error: 'Нет прав для изменения DNS. Запустите Wakizashi от имени администратора.',
      };
    }
    return {
      ok: false,
      error: detail.trim() || 'Не удалось изменить системный DNS.',
    };
  }

  await execPsAsync(execFileImpl, ipconfigPath, ['/flushdns'], { env, timeout: 4000 });
  const refreshed = await getSystemDnsStatus({ platform, env, execFileImpl });
  return {
    ok: true,
    presetId: resolvedId,
    servers: targetServers,
    status: refreshed,
  };
}

module.exports = {
  DNS_PRESETS,
  LEGACY_DEAD_DNS_IPS,
  DNS_PRESET_ALIASES,
  resolveDnsPresetId,
  hasLegacyDeadDns,
  buildDnsQueryPacket,
  parseDnsARecords,
  probeDnsServer,
  queryDnsTcp,
  probeAllDnsPresets,
  matchDnsPreset,
  parseDnsAdaptersJson,
  getSystemDnsStatus,
  applySystemDns,
};
