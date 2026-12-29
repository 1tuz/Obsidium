import { readFileSync, readdirSync, copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, basename } from 'node:path';

function publicVersion(tag) {
  const match = /^v(0|[1-9]\d*)\.(\d{2})$/u.exec(tag);
  if (!match) throw new Error(`Release tag must use vMAJOR.NN: ${tag}`);
  return { major: BigInt(match[1]), minor: Number(match[2]) };
}

export function versionFromTag(tag) {
  const { major, minor } = publicVersion(tag);
  return `${major}.${minor}.0`;
}

export function validateNextTag(tag, previousTag) {
  const next = publicVersion(tag);
  const previous = previousTag === 'v0.5.49' ? { major: 0n, minor: 60 } : publicVersion(previousTag);
  const major = previous.minor === 99 ? previous.major + 1n : previous.major;
  const minor = previous.minor === 99 ? 0 : previous.minor + 1;
  if (next.major !== major || next.minor !== minor) {
    throw new Error(`${tag} is not the next release after ${previousTag}`);
  }
}

export function validateVersions(root, tag) {
  const version = versionFromTag(tag);
  const packageJson = JSON.parse(readFileSync(join(root, 'obsidium-app/package.json'), 'utf8'));
  const packageLock = JSON.parse(readFileSync(join(root, 'obsidium-app/package-lock.json'), 'utf8'));
  const tauri = JSON.parse(readFileSync(join(root, 'obsidium-app/src-tauri/tauri.conf.json'), 'utf8'));
  const cargoLock = readFileSync(join(root, 'obsidium-app/src-tauri/Cargo.lock'), 'utf8');
  const cargoManifest = 'obsidium-app/src-tauri/Cargo.toml';
  const cargoContent = readFileSync(join(root, cargoManifest), 'utf8');
  const cargoVersion = /^version\s*=\s*"([^"]+)"/mu.exec(cargoContent)?.[1];
  const coreManifest = 'obsidium-app/core/Cargo.toml';
  const coreContent = readFileSync(join(root, coreManifest), 'utf8');
  const coreVersion = /^version\s*=\s*"([^"]+)"/mu.exec(coreContent)?.[1];
  const lockVersion = /^name\s*=\s*"obsidium-app"\nversion\s*=\s*"([^"]+)"/mu.exec(cargoLock)?.[1];
  const coreLockVersion = /^name\s*=\s*"obsidium-core"\nversion\s*=\s*"([^"]+)"/mu.exec(cargoLock)?.[1];
  if (!cargoVersion) throw new Error(`${cargoManifest} has no package version`);
  if (!coreVersion) throw new Error(`${coreManifest} has no package version`);
  if (!lockVersion) throw new Error('obsidium-app/src-tauri/Cargo.lock has no obsidium-app package');
  if (!coreLockVersion) throw new Error('obsidium-app/src-tauri/Cargo.lock has no obsidium-core package');
  const versions = [
    ['obsidium-app/package.json', packageJson.version],
    ['obsidium-app/package-lock.json', packageLock.version],
    ['obsidium-app/package-lock.json packages root', packageLock.packages?.['']?.version],
    ['obsidium-app/src-tauri/tauri.conf.json', tauri.version],
    [cargoManifest, cargoVersion],
    [coreManifest, coreVersion],
    ['obsidium-app/src-tauri/Cargo.lock obsidium-app', lockVersion],
    ['obsidium-app/src-tauri/Cargo.lock obsidium-core', coreLockVersion],
  ];
  for (const [path, found] of versions) {
    if (found !== version) throw new Error(`${path} version ${found} does not match ${tag}`);
  }
  return version;
}

function filesBelow(root) {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const path = join(root, entry.name);
    return entry.isDirectory() ? filesBelow(path) : [path];
  });
}

function one(files, pattern, label) {
  const matches = files.filter((path) => pattern.test(basename(path)));
  if (matches.length !== 1) throw new Error(`Expected one ${label}; found ${matches.length}`);
  return matches[0];
}

export function collectPlatformAssets(platform, version, source, destination) {
  const technical = versionFromTag(`v${version}`);
  const escaped = (value) => value.replaceAll('.', '\\.');
  const files = filesBelow(source);
  const names = {
    windows: [[new RegExp(`^Obsidium_${escaped(technical)}_x64-setup\\.exe$`, 'u'), 'Windows installer', `Obsidium_${version}_x64-setup.exe`], [new RegExp(`^Obsidium_${escaped(technical)}_x64-setup\\.exe\\.sig$`, 'u'), 'Windows signature', `Obsidium_${version}_x64-setup.exe.sig`]],
    macos: [[new RegExp(`^Obsidium_${escaped(version)}_aarch64\\.dmg$`, 'u'), 'macOS DMG'], [/^Obsidium\.app\.tar\.gz$/u, 'macOS updater archive', `Obsidium_${version}_aarch64.app.tar.gz`], [/^Obsidium\.app\.tar\.gz\.sig$/u, 'macOS updater signature', `Obsidium_${version}_aarch64.app.tar.gz.sig`]],
    linux: [[new RegExp(`^Obsidium_${escaped(technical)}_amd64\\.deb$`, 'u'), 'Linux installer', `Obsidium_${version}_amd64.deb`], [new RegExp(`^Obsidium_${escaped(technical)}_amd64\\.deb\\.sig$`, 'u'), 'Linux signature', `Obsidium_${version}_amd64.deb.sig`]],
  }[platform];
  if (!names) throw new Error(`Unsupported release platform: ${platform}`);
  const selected = names.map(([pattern, label]) => one(files, pattern, label));
  const signatures = selected.filter((path) => path.endsWith('.sig'));
  for (const signature of signatures) {
    if (readFileSync(signature, 'utf8').trim().length === 0) throw new Error(`Empty signature: ${signature}`);
  }
  mkdirSync(destination, { recursive: true });
  const outputs = selected.map((path, index) => names[index][2] ?? basename(path));
  for (const [index, path] of selected.entries()) copyFileSync(path, join(destination, outputs[index]));
  return outputs;
}

export function createUpdaterManifest(tag, repository, assets, publishedAt = new Date().toISOString()) {
  const version = versionFromTag(tag);
  const publicNumber = tag.slice(1);
  const platformAssets = {
    'linux-x86_64': [`Obsidium_${publicNumber}_amd64.deb`, `Obsidium_${publicNumber}_amd64.deb.sig`],
    'darwin-aarch64': [`Obsidium_${publicNumber}_aarch64.app.tar.gz`, `Obsidium_${publicNumber}_aarch64.app.tar.gz.sig`],
    'windows-x86_64': [`Obsidium_${publicNumber}_x64-setup.exe`, `Obsidium_${publicNumber}_x64-setup.exe.sig`],
  };
  const platforms = {};
  for (const [key, [asset, signature]] of Object.entries(platformAssets)) {
    const signatureText = readFileSync(join(assets, signature), 'utf8').trim();
    if (!signatureText) throw new Error(`Empty signature: ${signature}`);
    const url = `https://github.com/${repository}/releases/download/${tag}/${asset}`;
    const update = { signature: signatureText, url };
    platforms[key] = update;
    if (key === 'linux-x86_64') platforms['linux-x86_64-deb'] = update;
    if (key === 'darwin-aarch64') platforms['darwin-aarch64-app'] = update;
    if (key === 'windows-x86_64') platforms['windows-x86_64-nsis'] = update;
  }
  return { version, notes: 'See the release notes below.', pub_date: publishedAt, platforms };
}

export function writeUpdaterManifest(tag, repository, assets) {
  const manifest = createUpdaterManifest(tag, repository, assets);
  writeFileSync(join(assets, 'latest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}
