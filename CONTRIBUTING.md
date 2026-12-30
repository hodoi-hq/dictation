# Contributing to HODOI Dictation

Thank you for your interest in contributing to HODOI Dictation. Before opening a large pull request,
open an issue to discuss major behavior changes, new dependencies, or platform support.

## Where to work

| Change | Location |
| --- | --- |
| UI views, studio layouts, themes, and desktop polish | `src/components/`, `src/index.css`, `src/main.tsx` |
| Vault scanning, SRT/VTT parsing, diff, metrics, and YouTube URL parsing | `src/services/` |
| Interface translations (`en`, `vi`, `zh`) | `src/i18n/translations.ts` |
| Managed vault storage, `.zip` export/import security | `src-tauri/src/storage.rs` |
| YouTube subtitle import and managed file deletion | `src-tauri/src/youtube.rs` |
| Optional BYOK AI subtitle translation | `src-tauri/src/ai_translate.rs` |
| Tauri window config, CSP, and capabilities | `src-tauri/tauri.conf.json`, `src-tauri/capabilities/` |
| Frontend deterministic tests | `tests/core.test.mjs` |

## Local verification

Fork the repository, create a focused branch from the current `main`, and keep pull requests scoped
to one change. Prerequisites: **Node.js 24+**, **Rust stable**, and Tauri v2 OS prerequisites.

```bash
npm ci
npm run typecheck
npm test
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets
node .github/scripts/verify_ci.mjs all
```

For UI or platform changes, also run `npm run tauri -- dev` on your OS and record what you tested
in the pull request description.

### Hygiene & security rules

- Never commit `.env.local`, API keys, signing certificates, `node_modules/`, `dist/`,
  `src-tauri/target/`, or sample user vault media.
- Never use live accounts or real provider credentials in automated tests — use fixtures and mocks.
- Any new dependency must have a compatible open-source license and be recorded in
  [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- For security vulnerabilities, **do not** open a public issue — follow [SECURITY.md](SECURITY.md).

## Pull requests

1. Follow the [pull request template](.github/PULL_REQUEST_TEMPLATE.md).
2. Ensure all CI checks (`CI passed`: frontend on Ubuntu & Windows, Rust tests + clippy on Ubuntu &
   Windows, repository hygiene, and `gitleaks` secret scan) pass.
3. Changes to files listed in [CODEOWNERS](.github/CODEOWNERS) require maintainer review.
4. Maintainers squash-merge approved pull requests into `main` to keep a clean linear history.

## Maintainer release checklist

To publish a new desktop release (Windows `.exe`/`.msi` and macOS universal `.dmg`):

1. Bump the version consistently across `package.json`, `src-tauri/Cargo.toml`, and
   `src-tauri/tauri.conf.json` (verified automatically by `node .github/scripts/verify_ci.mjs all`)
   and merge via pull request.
2. Tag and push `vX.Y.Z` on `main`:
   ```bash
   git checkout main && git pull
   git tag v0.1.0
   git push origin v0.1.0
   ```
3. Wait for the **Release** workflow to finish building Windows and macOS installers and uploading
   `SHA256SUMS.txt` to the draft GitHub Release.
4. Download and smoke-test the installer(s), review the release notes, then click **Publish release**.
