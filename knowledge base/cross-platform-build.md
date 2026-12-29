# Cross-platform builds

## GitHub Actions

All CI checks and release packaging run on GitHub-hosted runners. Do not use the local Windows-only
release script from an Actions job.

`.github/workflows/ci.yml` routes focused frontend and Rust checks from the full change set and checks
workflow/release contracts when their files change. Documentation-only changes receive a whitespace
check. Mocked installer-script checks are lightweight source checks; actual package installation is
not run in CI. Tagged releases use `release.yml` to build all three platform packages.

`.github/workflows/docs.yml` runs only when Markdown, screenshots, or README assets change on a branch
or pull request. It checks patch whitespace with `git diff --check`; it does not lint or validate
documentation content. Branch filters exclude tag pushes.

GitHub Actions cross-compiles the Apple Silicon app and CLI, verifies both architectures and the ad hoc signature, then packages the DMG and archive. A separate Linux job signs the archive with the Tauri updater key. No local signing Mac is required. The app is not notarized. See [[release-and-updates]].

`.github/workflows/release.yml` builds the three targets on `v*` tags and publishes a GitHub Release
only after all platform packages, signatures, and `latest.json` pass validation. The scheduled
`Sync upstream fork` workflow syncs the shared core from `Freaction/Aquilum` and dispatches CI when upstream
changes arrive; the fork layout and conflict handling are described in [[upstream-sync]].

## Local development

From `obsidium-app/`:

```bash
npm ci
npm run tauri dev
```

Local packaging is not the release path. `scripts/build-release.mjs` remains Windows-specific until
cross-platform packaging and updater manifest generation are moved fully into the hosted workflow.

## macOS architecture

The macOS workflow builds the CLI once for the target before invoking Tauri. Its frontend hook skips the default host CLI build because the runner is Intel. Pass the binary path before `-verify_arch arm64` so Xcode 16 treats it as an input file.

The macOS package targets `aarch64-apple-darwin` on `macos-15-intel` for Apple Silicon (M-series). Linux
packages target `x86_64-unknown-linux-gnu` on `ubuntu-24.04` and produce `.deb` installers.
