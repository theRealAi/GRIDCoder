// Packages the executable that `npm run build` produced for this machine into release archives.
//
//   Windows:  dist/gridcoder-<version>-win-<arch>.zip
//   macOS:    dist/gridcoder-<version>-mac-<arch>.tar.gz
//   Linux:    dist/gridcoder-<version>-linux-<arch>.tar.gz  and, when dpkg-deb exists, dist/gridcoder_<version>_<debarch>.deb
//
// Also writes dist/SHA256SUMS (appended to, so CI jobs can merge the files).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const platform = process.platform;
const arch = process.arch;
const osName = { win32: 'win', darwin: 'mac', linux: 'linux' }[platform];
const exeFile = path.join(dist, `gridcoder-${osName}-${arch}${platform === 'win32' ? '.exe' : ''}`);
if (!fs.existsSync(exeFile)) throw new Error(`${path.relative(root, exeFile)} not found. Run "npm run build" first.`);

const stageRoot = path.join(dist, 'stage');
fs.rmSync(stageRoot, { recursive: true, force: true });
const outputs = [];

function copyDocs(dir) {
  for (const f of ['README.md', 'LICENSE', 'COMMERCIAL.md', 'CLA.md']) {
    if (fs.existsSync(path.join(root, f))) fs.copyFileSync(path.join(root, f), path.join(dir, f));
  }
}

// ---- the plain archive (all platforms)
const folder = `gridcoder-${version}-${osName}-${arch}`;
const stage = path.join(stageRoot, folder);
fs.mkdirSync(stage, { recursive: true });
fs.copyFileSync(exeFile, path.join(stage, platform === 'win32' ? 'gridcoder.exe' : 'gridcoder'));
if (platform !== 'win32') fs.chmodSync(path.join(stage, 'gridcoder'), 0o755);
copyDocs(stage);
if (platform === 'win32') {
  const zip = path.join(dist, `${folder}.zip`);
  fs.rmSync(zip, { force: true });
  execFileSync('tar', ['-a', '-c', '-f', zip, '-C', stageRoot, folder], { stdio: 'inherit' }); // bsdtar ships with Windows 10+
  outputs.push(zip);
} else {
  const tgz = path.join(dist, `${folder}.tar.gz`);
  execFileSync('tar', ['-czf', tgz, '-C', stageRoot, folder], { stdio: 'inherit' });
  outputs.push(tgz);
}

// ---- Debian package
if (platform === 'linux' && spawnSync('dpkg-deb', ['--version']).status === 0) {
  const debArch = { x64: 'amd64', arm64: 'arm64' }[arch];
  if (debArch) {
    const pkg = path.join(stageRoot, 'deb');
    const put = (rel, from, mode) => {
      const to = path.join(pkg, rel);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(from, to);
      fs.chmodSync(to, mode);
    };
    put('usr/bin/gridcoder', exeFile, 0o755);
    const png = path.join(root, 'build', 'icon_512x512.png');
    if (fs.existsSync(png)) put('usr/share/icons/hicolor/512x512/apps/gridcoder.png', png, 0o644);
    else put('usr/share/icons/hicolor/scalable/apps/gridcoder.svg', path.join(root, 'build', 'gridcoder.svg'), 0o644);
    put('usr/share/doc/gridcoder/README.md', path.join(root, 'README.md'), 0o644);
    if (fs.existsSync(path.join(root, 'LICENSE'))) put('usr/share/doc/gridcoder/copyright', path.join(root, 'LICENSE'), 0o644);
    else {
      fs.mkdirSync(path.join(pkg, 'usr/share/doc/gridcoder'), { recursive: true });
      fs.writeFileSync(path.join(pkg, 'usr/share/doc/gridcoder/copyright'), 'GRIDCoder\nCreated by Julien Brami.\nCopyright (c) 2026 Julien Brami\n');
    }
    const desktop = path.join(pkg, 'usr/share/applications/gridcoder.desktop');
    fs.mkdirSync(path.dirname(desktop), { recursive: true });
    fs.writeFileSync(desktop, [
      '[Desktop Entry]', 'Type=Application', 'Name=GRIDCoder', 'Comment=Flowchart builder for software logic, by Julien Brami',
      'Exec=gridcoder', 'Icon=gridcoder', 'Terminal=true', 'Categories=Development;Graphics;', 'Keywords=flowchart;diagram;mcp;', '',
    ].join('\n'));
    fs.chmodSync(desktop, 0o644);
    const sizeKb = Math.ceil(fs.statSync(exeFile).size / 1024);
    fs.mkdirSync(path.join(pkg, 'DEBIAN'), { recursive: true });
    fs.writeFileSync(path.join(pkg, 'DEBIAN', 'control'), [
      'Package: gridcoder', `Version: ${version}`, 'Section: devel', 'Priority: optional', `Architecture: ${debArch}`,
      `Maintainer: ${process.env.DEB_MAINTAINER || 'Julien Brami'}`, `Installed-Size: ${sizeKb}`,
      'Description: Flowchart builder for software logic with an MCP server for AI agents',
      ' GRIDCoder runs in your browser from a small local server. Start it with "gridcoder";',
      ' use "gridcoder --mcp" in an AI agent client to let agents draw on the canvas.',
      ' Created by Julien Brami. AGPL-3.0 Community Edition; commercial terms available.', '',
    ].join('\n'));
    const deb = path.join(dist, `gridcoder_${version}_${debArch}.deb`);
    execFileSync('dpkg-deb', ['--build', '--root-owner-group', pkg, deb], { stdio: 'inherit' });
    outputs.push(deb);
  }
} else if (platform === 'linux') {
  console.log('dpkg-deb not found, skipping the .deb');
}

fs.rmSync(stageRoot, { recursive: true, force: true });

const sums = outputs.map((f) => `${crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')}  ${path.basename(f)}`);
fs.writeFileSync(path.join(dist, 'SHA256SUMS'), sums.join('\n') + '\n');
for (const f of outputs) console.log(`packaged ${path.relative(root, f)} (${(fs.statSync(f).size / 1048576).toFixed(1)} MB)`);
