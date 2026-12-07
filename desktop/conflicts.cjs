'use strict';

const path = require('node:path');
const { execFile } = require('node:child_process');

const DPI_PROCESSES = Object.freeze({
  'winws.exe': 'Zapret (winws)',
  'winws2.exe': 'Zapret 2 (winws2)',
  'goodbyedpi.exe': 'GoodbyeDPI',
  'byedpi.exe': 'ByeDPI',
  'ciadpi.exe': 'ByeDPI (ciadpi)',
  'spoofdpi.exe': 'SpoofDPI',
});

const TUNNEL_PROCESSES = Object.freeze({
  // Happ (Mihomo / Sing-box based client)
  'happ.exe': 'Happ',
  'happ-desktop.exe': 'Happ',
  'happ_desktop.exe': 'Happ',
  'happ-service.exe': 'Happ',
  // Proxy / TUN cores & clients
  'sing-box.exe': 'Sing-Box',
  'xray.exe': 'Xray',
  'v2ray.exe': 'V2Ray',
  'v2rayn.exe': 'v2rayN',
  'v2rayu.exe': 'V2RayU',
  'nekoray.exe': 'Nekoray',
  'nekobox.exe': 'NekoBox',
  'nekobox_core.exe': 'NekoBox Core',
  'hiddify.exe': 'Hiddify',
  'hiddifycli.exe': 'Hiddify CLI',
  'clash.exe': 'Clash',
  'clash-verge.exe': 'Clash Verge',
  'clash-nyanpasu.exe': 'Clash Nyanpasu',
  'mihomo.exe': 'Mihomo',
  'verge-mihomo.exe': 'Clash Verge (Mihomo)',
  'clash-meta.exe': 'Clash Meta',
  'flclash.exe': 'FlClash',
  'karing.exe': 'Karing',
  'v2box.exe': 'V2Box',
  'throne.exe': 'Throne',
  'invisiblemanxray.exe': 'InvisibleMan XRay',
  'tun2socks.exe': 'tun2socks',
  'tun2proxy.exe': 'tun2proxy',
  'proxifier.exe': 'Proxifier',
  // VPN clients
  'amneziavpn.exe': 'AmneziaVPN',
  'amneziawg.exe': 'AmneziaWG',
  'amneziawg-service.exe': 'AmneziaWG',
  'wireguard.exe': 'WireGuard',
  'warp-svc.exe': 'Cloudflare WARP',
  'cloudflare warp.exe': 'Cloudflare WARP',
  'openvpn.exe': 'OpenVPN',
  'openvpn-gui.exe': 'OpenVPN GUI',
  'openvpnserv.exe': 'OpenVPN Service',
  'openvpnserv2.exe': 'OpenVPN Service',
  'outline.exe': 'Outline VPN',
  'outlineclient.exe': 'Outline VPN',
  'adguardvpn.exe': 'AdGuard VPN',
  'adguardvpnsvc.exe': 'AdGuard VPN',
  'protonvpn.exe': 'Proton VPN',
  'protonvpnservice.exe': 'Proton VPN',
  'nordvpn.exe': 'NordVPN',
  'nordvpn-service.exe': 'NordVPN',
  'mullvad-daemon.exe': 'Mullvad VPN',
  'mullvad-vpn.exe': 'Mullvad VPN',
  'windscribe.exe': 'Windscribe',
  'windscribeservice.exe': 'Windscribe',
  'kasperskyvpn.exe': 'Kaspersky VPN',
  'ksde.exe': 'Kaspersky Secure Connection',
  'tailscaled.exe': 'Tailscale',
  'tailscale-ipn.exe': 'Tailscale',
  'zerotier-one_x64.exe': 'ZeroTier',
});

const TRAFFIC_FILTER_PROCESSES = Object.freeze({
  'adguardsvc.exe': 'AdGuard',
  'adguard.exe': 'AdGuard',
  'killernetworkservice.exe': 'Killer Network',
  'gamefirstservice.exe': 'ASUS GameFirst',
  'cfosspeed.exe': 'cFosSpeed',
});

const CONFLICTING_SERVICES = Object.freeze([
  'GoodbyeDPI',
  'zapret',
  'discordfix_zapret',
  'winws1',
  'winws2',
]);

const TUNNEL_ADAPTER_RE =
  /wintun|wireguard|amnezia|sing-?box|happ|clash|mihomo|nekobox|hiddify|tap-windows|openvpn|cloudflare|warp|tailscale|zerotier|adguard|mullvad|nordlynx|proton|outline|tun2socks|xray|v2ray|utun|\bvpn\b/i;
const BENIGN_ADAPTER_RE = /hyper-v|vmware|virtualbox|vethernet|wsl|loopback/i;

function parseCsvRow(line) {
  const cols = [];
  let inQuotes = false;
  let cur = '';
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cols.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur);
  return cols;
}

function parseTasklistCsv(stdout) {
  if (typeof stdout !== 'string' || !stdout.trim()) return [];
  const entries = [];
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const cols = parseCsvRow(line);
    const image = String(cols[0] || '').trim().toLowerCase();
    const pidNum = Number(String(cols[1] || '').replace(/[^\d]/g, ''));
    if (image) {
      entries.push({
        image,
        pid: Number.isInteger(pidNum) && pidNum > 0 ? pidNum : null,
      });
    }
  }
  return entries;
}

function classifyProcesses(entries, { ownPid = null } = {}) {
  const dpiMap = new Map();
  const tunnelMap = new Map();
  const filterMap = new Map();

  for (const entry of Array.isArray(entries) ? entries : []) {
    const image = String(entry?.image || '').toLowerCase();
    if (!image) continue;
    const pid = typeof entry?.pid === 'number' ? entry.pid : null;

    if (Object.hasOwn(DPI_PROCESSES, image)) {
      if (ownPid && pid === ownPid && (image === 'winws.exe' || image === 'winws2.exe')) {
        continue;
      }
      const key = `${DPI_PROCESSES[image]}|${image}`;
      if (!dpiMap.has(key)) {
        dpiMap.set(key, { name: DPI_PROCESSES[image], process: image, pid });
      }
    } else if (Object.hasOwn(TUNNEL_PROCESSES, image)) {
      const key = TUNNEL_PROCESSES[image];
      if (!tunnelMap.has(key)) {
        tunnelMap.set(key, { name: TUNNEL_PROCESSES[image], process: image, pid });
      }
    } else if (Object.hasOwn(TRAFFIC_FILTER_PROCESSES, image)) {
      const key = TRAFFIC_FILTER_PROCESSES[image];
      if (!filterMap.has(key)) {
        filterMap.set(key, { name: TRAFFIC_FILTER_PROCESSES[image], process: image, pid });
      }
    }
  }

  return {
    dpiApps: [...dpiMap.values()],
    tunnels: [...tunnelMap.values()],
    trafficFilters: [...filterMap.values()],
  };
}

function parseTunnelAdaptersJson(stdout) {
  if (typeof stdout !== 'string' || !stdout.trim()) return [];
  let parsed;
  try {
    parsed = JSON.parse(stdout.trim());
  } catch {
    return [];
  }
  const items = Array.isArray(parsed) ? parsed : parsed && typeof parsed === 'object' ? [parsed] : [];
  const result = [];
  const seen = new Set();

  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const name = String(item.Name || item.name || '').trim();
    const desc = String(item.InterfaceDescription || item.interfaceDescription || '').trim();
    const combined = `${name} ${desc}`.trim();
    if (!combined) continue;
    if (BENIGN_ADAPTER_RE.test(combined)) continue;
    if (!TUNNEL_ADAPTER_RE.test(combined)) continue;
    const key = `${name.toLowerCase()}|${desc.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      result.push({
        name: name || desc,
        description: desc || name,
      });
    }
  }

  return result;
}

function parseProxyRegistry(enableStdout, serverStdout) {
  const enabled = /ProxyEnable[\s\S]*0x1\b/i.test(String(enableStdout || ''));
  let server = '';
  const m = String(serverStdout || '').match(/ProxyServer\s+REG_\w+\s+(.+)/i);
  if (m) {
    server = m[1].trim();
  }
  return { enabled, server };
}

function execAsync(execFileImpl, cmd, args, timeout = 4000) {
  return new Promise((resolve) => {
    try {
      execFileImpl(
        cmd,
        args,
        { windowsHide: true, timeout, maxBuffer: 4 * 1024 * 1024 },
        (err, stdout, stderr) => {
        resolve({
          ok: !err,
          stdout: String(stdout || ''),
          stderr: String(stderr || ''),
        });
      });
    } catch {
      resolve({ ok: false, stdout: '', stderr: '' });
    }
  });
}

async function scanConflicts({
  platform = process.platform,
  env = process.env,
  ownPid = null,
  execFileImpl = execFile,
} = {}) {
  const scannedAt = new Date().toISOString();
  if (platform !== 'win32') {
    return {
      supported: false,
      scannedAt,
      hasConflicts: false,
      dpiApps: [],
      services: [],
      tunnels: [],
      adapters: [],
      trafficFilters: [],
      proxy: { enabled: false, server: '' },
      summary: '',
    };
  }

  const sysRoot = env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows';
  const sys32 = path.join(sysRoot, 'System32');
  const tasklistPath = path.join(sys32, 'tasklist.exe');
  const scPath = path.join(sys32, 'sc.exe');
  const regPath = path.join(sys32, 'reg.exe');
  const powershellPath = path.join(sys32, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const inetKey = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';

  const [tlRes, netRes, proxyEnableRes, proxyServerRes, ...svcResults] = await Promise.all([
    execAsync(execFileImpl, tasklistPath, ['/FO', 'CSV', '/NH'], 4000),
    execAsync(
      execFileImpl,
      powershellPath,
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        'Get-NetAdapter | Where-Object { $_.Status -eq "Up" } | Select-Object Name, InterfaceDescription | ConvertTo-Json -Compress',
      ],
      4500
    ),
    execAsync(execFileImpl, regPath, ['query', inetKey, '/v', 'ProxyEnable'], 3000),
    execAsync(execFileImpl, regPath, ['query', inetKey, '/v', 'ProxyServer'], 3000),
    ...CONFLICTING_SERVICES.map(async (svcName) => {
      const res = await execAsync(execFileImpl, scPath, ['query', svcName], 3000);
      return {
        name: svcName,
        running: res.ok && /RUNNING/i.test(res.stdout),
      };
    }),
  ]);

  const entries = tlRes.ok ? parseTasklistCsv(tlRes.stdout) : [];
  const { dpiApps, tunnels, trafficFilters } = classifyProcesses(entries, { ownPid });
  const adapters = netRes.ok ? parseTunnelAdaptersJson(netRes.stdout) : [];
  const services = svcResults.filter((s) => s.running).map((s) => s.name);
  const proxy = parseProxyRegistry(
    proxyEnableRes.ok ? proxyEnableRes.stdout : '',
    proxyServerRes.ok ? proxyServerRes.stdout : ''
  );

  const parts = [];
  for (const app of tunnels) parts.push(`${app.name} (${app.process})`);
  for (const adapter of adapters) {
    if (!tunnels.some((t) => adapter.description.toLowerCase().includes(t.name.toLowerCase()))) {
      parts.push(`адаптер ${adapter.name}`);
    }
  }
  for (const app of dpiApps) parts.push(`${app.name} (${app.process})`);
  for (const svc of services) parts.push(`служба ${svc}`);
  for (const filt of trafficFilters) parts.push(`${filt.name} (${filt.process})`);
  if (proxy.enabled) {
    parts.push(proxy.server ? `системный прокси ${proxy.server}` : 'системный прокси');
  }

  return {
    supported: true,
    scannedAt,
    hasConflicts: parts.length > 0,
    dpiApps,
    services,
    tunnels,
    adapters,
    trafficFilters,
    proxy,
    summary: parts.join(', '),
  };
}

module.exports = {
  DPI_PROCESSES,
  TUNNEL_PROCESSES,
  TRAFFIC_FILTER_PROCESSES,
  CONFLICTING_SERVICES,
  parseTasklistCsv,
  classifyProcesses,
  parseTunnelAdaptersJson,
  parseProxyRegistry,
  scanConflicts,
};
