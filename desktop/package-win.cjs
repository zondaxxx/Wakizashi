'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const NSIS_BUNDLE_URL =
  'https://github.com/electron-userland/electron-builder-binaries/releases/download/nsis@2.0.4/nsis-bundle-3.13.tar.gz';

function resolveNsisBinary(bundleDir) {
  if (process.platform === 'win32') {
    return path.join(bundleDir, 'windows', 'makensis.exe');
  }
  if (process.platform === 'darwin') {
    const archDir = process.arch === 'arm64' ? 'arm64' : 'x64';
    return path.join(bundleDir, 'mac', archDir, 'makensis');
  }
  const archDir = process.arch === 'arm64' ? 'arm64' : 'x64';
  return path.join(bundleDir, 'linux', archDir, 'makensis');
}

async function ensureMakensis(rootDir) {
  const cacheBase = path.join(rootDir, '.cache', 'nsis-3.13');
  const bundleDir = path.join(cacheBase, 'nsis-bundle');
  const nsisDir = path.join(bundleDir, 'windows');
  const binPath = resolveNsisBinary(bundleDir);

  if (!fs.existsSync(binPath)) {
    fs.mkdirSync(cacheBase, { recursive: true });
    const tgzPath = path.join(cacheBase, 'nsis-bundle-3.13.tar.gz');
    console.log('Downloading NSIS 3.13 toolchain bundle...');
    const res = await fetch(NSIS_BUNDLE_URL, { redirect: 'follow' });
    if (!res.ok) {
      throw new Error(`Failed to download NSIS bundle: HTTP ${res.status}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(tgzPath, buf);
    execFileSync('tar', ['-xzf', tgzPath, '-C', cacheBase], { stdio: 'inherit' });
    fs.rmSync(tgzPath, { force: true });
  }

  if (!fs.existsSync(binPath)) {
    throw new Error(`makensis binary not found after extraction: ${binPath}`);
  }
  if (process.platform !== 'win32') {
    fs.chmodSync(binPath, 0o755);
  }
  return { binPath, nsisDir };
}

function findCachedElectronZipDir(electronVersion) {
  if (!electronVersion) return null;
  const cleanVer = String(electronVersion).trim().replace(/^[\^~]/, '');
  const zipFile = `electron-v${cleanVer}-win32-x64.zip`;
  const roots = [
    process.env.ELECTRON_CACHE,
    process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Caches', 'electron') : null,
    process.platform === 'win32' && process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, 'electron', 'Cache')
      : null,
    path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'), 'electron'),
  ].filter(Boolean);

  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    if (fs.existsSync(path.join(root, zipFile))) return root;
    let entries = [];
    try {
      entries = fs.readdirSync(root, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const subDir = path.join(root, entry.name);
      if (fs.existsSync(path.join(subDir, zipFile))) {
        return subDir;
      }
    }
  }
  return null;
}

async function main() {
  const { packager } = await import('@electron/packager');

  const rootDir = path.resolve(__dirname, '..');
  const distDir = path.join(rootDir, 'dist');
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const iconPath = path.join(rootDir, 'assets', 'icon.ico');
  const nsisScript = path.join(rootDir, 'desktop', 'installer.nsi');
  const zipName = 'Wakizashi-win32-x64.zip';
  const zipPath = path.join(distDir, zipName);
  const setupName = `Wakizashi-Setup-${pkg.version}.exe`;
  const setupPath = path.join(distDir, setupName);

  if (!fs.existsSync(iconPath)) {
    throw new Error(`Missing Windows icon file: ${iconPath}. Run node desktop/build-icons.cjs first.`);
  }
  if (!fs.existsSync(nsisScript)) {
    throw new Error(`Missing NSIS script: ${nsisScript}`);
  }

  fs.mkdirSync(distDir, { recursive: true });
  for (const legacy of [
    'Zapret-Control-win32-x64.zip',
    'Zapret Control-win32-x64',
    'Sakura-Gate-win32-x64.zip',
    'Sakura Gate-win32-x64',
    'Wakuzashi-win32-x64.zip',
    'Wakuzashi-win32-x64',
    'Wakuzashi-Setup-0.3.0.exe',
    'Wakuzashi-Setup-1.0.0.exe',
  ]) {
    fs.rmSync(path.join(distDir, legacy), { recursive: true, force: true });
  }
  if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
  if (fs.existsSync(setupPath)) fs.unlinkSync(setupPath);

  const electronVersion = pkg.devDependencies && pkg.devDependencies.electron;
  const electronZipDir = findCachedElectronZipDir(electronVersion);

  const appPaths = await packager({
    dir: rootDir,
    out: distDir,
    name: 'Wakizashi',
    executableName: 'Wakizashi',
    platform: 'win32',
    arch: 'x64',
    asar: true,
    overwrite: true,
    prune: true,
    icon: iconPath,
    appVersion: pkg.version,
    ...(electronZipDir ? { electronZipDir } : {}),
    win32metadata: {
      CompanyName: 'Wakizashi',
      FileDescription: 'Wakizashi — оболочка для Flowseal Zapret',
      OriginalFilename: 'Wakizashi.exe',
      ProductName: 'Wakizashi',
      InternalName: 'Wakizashi',
    },
    ignore: [
      /^\/docs($|\/)/,
      /^\/src($|\/)/,
      /^\/target($|\/)/,
      /^\/dist($|\/)/,
      /^\/\.cache($|\/)/,
      /^\/\.github($|\/)/,
      /^\/tests($|\/)/,
      /^\/Cargo\.(toml|lock)$/,
      /^\/mockup\.svg$/,
      /^\/LICENSE$/,
      /^\/README\.md$/,
      /^\/desktop\/.*\.test\.cjs$/,
      /^\/desktop\/package-win\.cjs$/,
      /^\/desktop\/build-icons\.cjs$/,
      /^\/desktop\/installer\.nsi$/,
      /^\/\.DS_Store$/,
    ],
  });

  if (!appPaths || appPaths.length === 0) {
    throw new Error('@electron/packager did not return any output bundle paths.');
  }

  const bundleDir = appPaths[0];
  const folderName = path.basename(bundleDir);
  const exePath = path.join(bundleDir, 'Wakizashi.exe');
  if (!fs.existsSync(exePath)) {
    throw new Error(`Expected executable not found: ${exePath}`);
  }

  if (process.platform === 'win32') {
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `Compress-Archive -Path '${bundleDir}' -DestinationPath '${zipPath}' -Force`,
      ],
      { stdio: 'inherit' }
    );
  } else {
    execFileSync('zip', ['-r', '-q', zipName, folderName], {
      cwd: distDir,
      stdio: 'inherit',
    });
  }

  if (!fs.existsSync(zipPath)) {
    throw new Error(`Expected ZIP archive not found: ${zipPath}`);
  }

  const { binPath: makensisBin, nsisDir } = await ensureMakensis(rootDir);
  execFileSync(
    makensisBin,
    [
      '-V2',
      '-INPUTCHARSET',
      'UTF8',
      `-DAPP_VERSION=${pkg.version}`,
      `-DBUILD_DIR=${bundleDir}`,
      `-DICON_FILE=${iconPath}`,
      `-DOUT_FILE=${setupPath}`,
      nsisScript,
    ],
    {
      stdio: 'inherit',
      env: {
        ...process.env,
        NSISDIR: nsisDir,
        LC_ALL: process.env.LC_ALL || 'en_US.UTF-8',
      },
    }
  );
  if (!fs.existsSync(setupPath)) {
    throw new Error(`Expected Setup installer not found: ${setupPath}`);
  }

  const zipBytes = fs.readFileSync(zipPath);
  const setupBytes = fs.readFileSync(setupPath);
  const zipSha = crypto.createHash('sha256').update(zipBytes).digest('hex');
  const setupSha = crypto.createHash('sha256').update(setupBytes).digest('hex');
  const sumsPath = path.join(distDir, 'SHA256SUMS.txt');
  fs.writeFileSync(sumsPath, `${setupSha}  ${setupName}\n${zipSha}  ${zipName}\n`, 'utf8');

  const exeMb = (fs.statSync(exePath).size / (1024 * 1024)).toFixed(2);
  const setupMb = (setupBytes.length / (1024 * 1024)).toFixed(2);
  const zipMb = (zipBytes.length / (1024 * 1024)).toFixed(2);
  console.log(`Built executable: ${exePath} (${exeMb} MiB)`);
  console.log(`Built Windows installer: ${setupPath} (${setupMb} MiB)`);
  console.log(`Built portable ZIP: ${zipPath} (${zipMb} MiB)`);
  console.log(`SHA-256 checksums -> ${sumsPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
