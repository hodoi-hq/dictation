# HODOI Dictation

Offline-first dictation practice desktop app built with Tauri v2, React, Vite and Tailwind CSS.
Practice Chinese or English dictation from your own local audio/video files and SRT subtitles, or keep
folders as local Vaults with progress tracking.

## Features

- **File Upload Mode**: audio/video dictation from local files and `.srt` subtitles.
- **Vault Mode**: point to a local folder of matching audio + `.srt` pairs, store progress in
  `meta_vault.json`, and reopen recent vaults directly from disk in the desktop app.
- **Practice tools**: per-segment playback, speed/volume boost, hints, diff feedback, full-audio
  lyrics view, optional motivational YouTube video.
- **HODOI account gate**: explicit HODOI Connect PKCE sign-in with a transparent data notice.
- **Local rehearsal mode**: development-only entry (`VITE_HODOI_DEV_ALLOW_LOCAL=1` + `npm run dev`);
  never enabled in production builds and never sends data.
- **Offline activity queue**: privacy-preserving session metrics are queued locally (max 500, FIFO)
  and synced only on session finish or manual "Sync now".

## Privacy

See [PRIVACY.md](PRIVACY.md). Audio/video files, `.srt` subtitles, vault paths, filenames and typed
answers stay on your computer. Only aggregate metrics listed in the in-app consent notice can be
sent to HODOI Connect when you are signed in.

## Development

Prerequisites: Node.js 24+ (tested on Node 26), npm, and Rust stable + Tauri v2 system dependencies
for the desktop shell.

```bash
npm install
npm run typecheck
npm test
npm run build
```

Browser preview (uses File System Access API fallback; use local rehearsal for sign-in during dev):

```bash
cp .env.example .env.local
# optionally set VITE_HODOI_DEV_ALLOW_LOCAL=1 in .env.local for local rehearsal
npm run dev
```

Desktop app:

```bash
npm run tauri dev
```

Production desktop bundles:

```bash
npm run tauri build
```

### HODOI Connect configuration

Copy `.env.example` to `.env.local` and set:

- `VITE_HODOI_CONNECT_ISSUER` — HTTPS issuer origin (e.g. `https://connect.hodoi.example`)
- `VITE_HODOI_CONNECT_CLIENT_ID` — public PKCE client ID (no client secret)
- `VITE_HODOI_DEV_ALLOW_LOCAL` — `1` only for development local rehearsal; ignored in production builds

PKCE S256 is generated with Web Crypto. In the desktop app, Rust starts a single-use localhost
loopback listener on `127.0.0.1`, opens the system browser, verifies `state`, exchanges the code
with the verifier, fetches `/connect/v1/me`, and stores the session via the Tauri store plugin.

## Tests

`tests/core.test.mjs` runs with `node --test` and covers diff normalization/segmentation, SRT
parsing (Chinese and English), WER/CER math, SHA-256 activity hashing, 500-item FIFO queue bound,
`completion_id` deduplication, consent-version enforcement, CloudEvents serialization, and
network-failure behavior.

## Release

`.github/workflows/release.yml` uses the official `tauri-apps/tauri-action@v0` on `v*` tags and
manual `workflow_dispatch`, building Windows, macOS (universal), and Linux installers into a draft
GitHub Release. See [INSTALL_VI.md](INSTALL_VI.md) for the Vietnamese installation guide.

## License

Apache-2.0. See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
