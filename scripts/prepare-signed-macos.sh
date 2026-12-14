#!/usr/bin/env bash
# Build the app in the signing keychain's session. Upload only the signed archive.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
git diff --quiet HEAD -- obsidium-app scripts/prepare-cli-sidecar.mjs || { echo "Commit source changes first" >&2; exit 1; }
version="$(node -p "require('./obsidium-app/package.json').version")"
source_tree="$(git rev-parse HEAD:obsidium-app)"
export APPLE_SIGNING_IDENTITY="srelens Dev Codesign" MACOS_SIGNING_MODE=release
(cd obsidium-app && npm run tauri -- build --features updater --bundles app --target aarch64-apple-darwin --config '{"bundle":{"createUpdaterArtifacts":false}}')
dir=.artifacts/cargo-release/aarch64-apple-darwin/release/bundle/macos
app="$dir/Obsidium.app"
git diff --quiet HEAD -- obsidium-app scripts/prepare-cli-sidecar.mjs
plutil -replace ObsidiumSourceTree -string "$source_tree" "$app/Contents/Info.plist"
codesign --force --options runtime --timestamp=none --sign "$APPLE_SIGNING_IDENTITY" "$app"
scripts/macos-signing-verify-bundle.sh "$app" "$version"
archive=".artifacts/Obsidium_${version}_aarch64.app.tar.gz"
COPYFILE_DISABLE=1 tar -czf "$archive" -C "$dir" Obsidium.app
shasum -a 256 "$archive"
