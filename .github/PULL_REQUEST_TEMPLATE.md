## What changed and why?

Link a related issue if one exists. For a bug fix, include reproduction steps and expected behavior.

## Verification

- [ ] `npm run typecheck` and `npm test` passed locally.
- [ ] `npm run build` and `node .github/scripts/verify_ci.mjs all` passed locally.
- [ ] `cargo test --manifest-path src-tauri/Cargo.toml` passed locally (for Rust / Tauri changes).
- [ ] Tested in the desktop app (`npm run tauri -- dev`) for UI or OS-specific changes (note OS below).

**Platforms / commands tested:**
