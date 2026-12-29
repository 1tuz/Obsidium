import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { collectPlatformAssets, createUpdaterManifest, validateNextTag, validateVersions, versionFromTag } from './release-contract.mjs';

test('public tags map to technical semver and reject malformed versions', () => {
  for (const [tag, technical] of [['v0.50', '0.50.0'], ['v0.99', '0.99.0'], ['v1.00', '1.0.0'], ['v1.01', '1.1.0']]) {
    assert.equal(versionFromTag(tag), technical);
  }
  for (const tag of ['0.50', 'v0.5', 'v0.050', 'v0.50.0', 'v01.00', 'v0.50-rc']) assert.throws(() => versionFromTag(tag));
});

test('only the next public release is accepted', () => {
  for (const [previous, next] of [['v0.5.49', 'v0.61'], ['v0.61', 'v0.62'], ['v0.99', 'v1.00'], ['v1.00', 'v1.01']]) validateNextTag(next, previous);
  for (const [previous, next] of [['v0.5.49', 'v0.50'], ['v0.5.49', 'v0.62'], ['v0.50', 'v0.50'], ['v0.50', 'v0.52'], ['v0.99', 'v1.01'], ['v0.5.48', 'v0.50']]) assert.throws(() => validateNextTag(next, previous));
});

test('version validation checks all technical package versions', () => {
  const root = mkdtempSync(join(tmpdir(), 'obsidium-version-'));
  try {
    const app = join(root, 'obsidium-app');
    const tauri = join(app, 'src-tauri');
    mkdirSync(tauri, { recursive: true });
    mkdirSync(join(app, 'core'));
    writeFileSync(join(app, 'package.json'), JSON.stringify({ version: '1.0.0' }));
    writeFileSync(join(app, 'package-lock.json'), JSON.stringify({ version: '1.0.0', packages: { '': { version: '1.0.0' } } }));
    writeFileSync(join(tauri, 'tauri.conf.json'), JSON.stringify({ version: '1.0.0' }));
    writeFileSync(join(tauri, 'Cargo.toml'), '[package]\nversion = "1.0.0"\n');
    writeFileSync(join(app, 'core/Cargo.toml'), '[package]\nversion = "1.0.0"\n');
    writeFileSync(join(tauri, 'Cargo.lock'), 'name = "obsidium-app"\nversion = "1.0.0"\nname = "obsidium-core"\nversion = "1.0.0"\n');
    assert.equal(validateVersions(root, 'v1.00'), '1.0.0');
    assert.throws(() => validateVersions(root, 'v1.01'));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('collects signed technical bundles under public asset names', () => {
  const root = mkdtempSync(join(tmpdir(), 'obsidium-assets-'));
  try {
    const source = join(root, 'source');
    const destination = join(root, 'assets');
    mkdirSync(source);
    for (const name of ['Obsidium_1.0.0_x64-setup.exe', 'Obsidium_1.0.0_x64-setup.exe.sig', 'Obsidium_1.0.0_amd64.deb', 'Obsidium_1.0.0_amd64.deb.sig', 'Obsidium_1.00_aarch64.dmg', 'Obsidium.app.tar.gz', 'Obsidium.app.tar.gz.sig']) writeFileSync(join(source, name), 'signed');
    assert.deepEqual(collectPlatformAssets('windows', '1.00', source, destination), ['Obsidium_1.00_x64-setup.exe', 'Obsidium_1.00_x64-setup.exe.sig']);
    assert.deepEqual(collectPlatformAssets('linux', '1.00', source, destination), ['Obsidium_1.00_amd64.deb', 'Obsidium_1.00_amd64.deb.sig']);
    assert.deepEqual(collectPlatformAssets('macos', '1.00', source, destination), ['Obsidium_1.00_aarch64.dmg', 'Obsidium_1.00_aarch64.app.tar.gz', 'Obsidium_1.00_aarch64.app.tar.gz.sig']);
    assert.equal(readFileSync(join(destination, 'Obsidium_1.00_amd64.deb.sig'), 'utf8'), 'signed');
    const manifest = createUpdaterManifest('v1.00', '1tuz/Obsidium', destination, '2026-10-09T00:00:00.000Z');
    assert.equal(manifest.version, '1.0.0');
    assert.equal(manifest.platforms['darwin-aarch64'].url, 'https://github.com/1tuz/Obsidium/releases/download/v1.00/Obsidium_1.00_aarch64.app.tar.gz');
    assert.deepEqual(manifest.platforms['linux-x86_64-deb'], manifest.platforms['linux-x86_64']);
    assert.deepEqual(manifest.platforms['windows-x86_64-nsis'], manifest.platforms['windows-x86_64']);
    writeFileSync(join(source, 'Obsidium_1.0.0_amd64.deb.sig'), '');
    assert.throws(() => collectPlatformAssets('linux', '1.00', source, destination), /Empty signature/);
    assert.throws(() => collectPlatformAssets('linux', '1.0.0', source, destination));
  } finally { rmSync(root, { recursive: true, force: true }); }
});
