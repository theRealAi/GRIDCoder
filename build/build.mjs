// Builds a single-file GRIDCoder executable for the platform this script runs on (Node SEA).
//
//   npm install      (build-time only: esbuild + postject; the app itself has no dependencies)
//   npm run build    -> dist/gridcoder-<os>-<arch>[.exe]
//
// Steps: bundle mcp/server.js into one CommonJS file -> list the app files as SEA assets ->
// create the SEA blob -> inject it into a copy of this machine's node binary.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { build } from 'esbuild';
import { inject } from 'postject';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const work = path.join(dist, 'work');
const platform = process.platform;
const arch = process.arch;
const osName = { win32: 'win', darwin: 'mac', linux: 'linux' }[platform];
if (!osName) throw new Error(`unsupported platform ${platform}`);
const exeName = `gridcoder-${osName}-${arch}${platform === 'win32' ? '.exe' : ''}`;
const target = path.join(dist, exeName);

// ---- version check: package.json, mcp/package.json and the constant in server.js must agree
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const mcpVersion = JSON.parse(fs.readFileSync(path.join(root, 'mcp', 'package.json'), 'utf8')).version;
const serverVersion = /const VERSION = '([^']+)'/.exec(fs.readFileSync(path.join(root, 'mcp', 'server.js'), 'utf8'))?.[1];
if (new Set([version, mcpVersion, serverVersion]).size !== 1) {
  throw new Error(`version mismatch: package.json ${version}, mcp/package.json ${mcpVersion}, server.js ${serverVersion}`);
}

fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });

// ---- 1. bundle the server (SEA main scripts must be a single CommonJS file)
const bundle = path.join(work, 'server.cjs');
await build({
  entryPoints: [path.join(root, 'mcp', 'server.js')],
  outfile: bundle,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  define: { 'import.meta.url': '""' }, // only used when running unpackaged from disk
  logLevel: 'warning',
});

// ---- 2. embed the app files
const assets = {};
const add = (rel) => { assets[rel.split(path.sep).join('/')] = path.join(root, rel); };
add('index.html');
const walk = (dir) => {
  for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = path.join(dir, e.name);
    if (e.isDirectory()) walk(rel); else if (!e.name.startsWith('.')) add(rel);
  }
};
walk('css');
walk('js');
// logo for the welcome screen (optional PNG, SVG fallback)
for (const [key, rel] of [['icon.png', 'build/icon_512x512.png'], ['icon.svg', 'build/gridcoder.svg']]) {
  if (fs.existsSync(path.join(root, rel))) assets[key] = path.join(root, rel);
}
console.log(`embedding ${Object.keys(assets).length} app files`);

const blob = path.join(work, 'sea.blob');
const config = path.join(work, 'sea-config.json');
fs.writeFileSync(config, JSON.stringify({ main: bundle, output: blob, disableExperimentalSEAWarning: true, assets }, null, 2));
execFileSync(process.execPath, ['--experimental-sea-config', config], { stdio: 'inherit' });

// ---- 3. inject into a copy of node
fs.mkdirSync(dist, { recursive: true });
fs.copyFileSync(process.execPath, target);
if (platform !== 'win32') fs.chmodSync(target, 0o755);

// Windows: give the exe GRIDCoder's icon and version info (build/icon.ico; skipped if the file is missing).
// Done before injection; it drops node's Authenticode signature, which no longer matches anyway.
const icoFile = path.join(root, 'build', 'icon.ico');
if (platform === 'win32' && fs.existsSync(icoFile)) {
  const ResEdit = await import('resedit');
  const exe = ResEdit.NtExecutable.from(fs.readFileSync(target), { ignoreCert: true });
  const res = ResEdit.NtExecutableResource.from(exe);
  const icons = ResEdit.Data.IconFile.from(fs.readFileSync(icoFile)).icons.map((i) => i.data);
  const group = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries)[0];
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, group ? group.id : 1, group ? group.lang : 1033, icons);
  const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0] || ResEdit.Resource.VersionInfo.createEmpty();
  const [maj, min, pat] = version.split('.').map((n) => Number(n) || 0);
  vi.setFileVersion(maj, min, pat, 0, 1033);
  vi.setProductVersion(maj, min, pat, 0, 1033);
  vi.setStringValues({ lang: 1033, codepage: 1200 }, {
    FileDescription: 'GRIDCoder flowchart builder', ProductName: 'GRIDCoder', InternalName: 'gridcoder',
    OriginalFilename: exeName, CompanyName: 'Julien Brami', LegalCopyright: '\u00a9 2026 Julien Brami', Comments: 'Created by Julien Brami', FileVersion: version, ProductVersion: version,
  });
  vi.outputToResourceEntries(res.entries);
  res.outputResource(exe);
  fs.writeFileSync(target, Buffer.from(exe.generate()));
  console.log('applied build/icon.ico and version info');
}
if (platform === 'darwin') execFileSync('codesign', ['--remove-signature', target], { stdio: 'inherit' });
await inject(target, 'NODE_SEA_BLOB', fs.readFileSync(blob), {
  sentinelFuse: 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
  machoSegmentName: platform === 'darwin' ? 'NODE_SEA' : undefined,
});
if (platform === 'darwin') execFileSync('codesign', ['--sign', '-', target], { stdio: 'inherit' }); // arm64 will not launch unsigned

fs.rmSync(work, { recursive: true, force: true });
const mb = (fs.statSync(target).size / 1048576).toFixed(0);
console.log(`built ${path.relative(root, target)} (${mb} MB, v${version}, node ${process.version})`);
