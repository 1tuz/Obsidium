#!/usr/bin/env bash
# Verify the embedded certificate even on a runner with an empty user keychain.
set -euo pipefail
app="${1:?expected app path}"
version="${2:?expected app version}"
plist="$app/Contents/Info.plist"
pin=028882d480e4dff5cc05666fd8603f1d2b6958c4a79fe53fe77adf708262f14f
dr='designated => identifier "com.obsidium.app" and certificate leaf = H"7e179049e5be9ef08a0d385753fb2fa148431598"'
test "$(plutil -extract CFBundleIdentifier raw "$plist")" = com.obsidium.app
test "$(plutil -extract CFBundleShortVersionString raw "$plist")" = "$version"
test "$(plutil -extract ObsidiumSourceTree raw "$plist")" = "$(git rev-parse HEAD:obsidium-app)"
test "$(codesign -dr - "$app" 2>/dev/null)" = "$dr"
codesign --verify --deep --strict "$app"
test -x "$app/Contents/MacOS/obsidium-cli"
test -x "$app/Contents/MacOS/Obsidium"
test -z "$(find "$app" -type l -print -quit)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
while IFS= read -r -d '' binary; do
  file -b "$binary" | grep -q 'Mach-O' || continue
  codesign --verify --strict "$binary"
  rm -f "$tmp/cert0"
  codesign -d --extract-certificates="$tmp/cert" "$binary"
  test "$(shasum -a 256 "$tmp/cert0" | cut -d ' ' -f1)" = "$pin"
done < <(find "$app/Contents" -type f -print0)
echo "Verified signed Obsidium $version and CLI"
