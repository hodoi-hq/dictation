<div align="center">

<img src="docs/screenshots/hero-banner.png" alt="HODOI Dictation — Offline-first Dictation & Listening Studio" width="900" />

<h1>HODOI Dictation</h1>

**Offline-first dictation and listening practice studio for Windows and macOS.**

[![CI](https://github.com/hodoi-hq/dictation/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/hodoi-hq/dictation/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/hodoi-hq/dictation?color=d9623b)](https://github.com/hodoi-hq/dictation/releases)
[![Downloads](https://img.shields.io/github/downloads/hodoi-hq/dictation/total?color=2f855a)](https://github.com/hodoi-hq/dictation/releases)
[![License Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

[Screenshots](#screenshots) · [Download](#download--install) · [Features](#features) · [Architecture](#architecture) · [Development](#development) · [Privacy](PRIVACY.md) · [Contributing](CONTRIBUTING.md)

</div>

HODOI Dictation is a local-first desktop app built with **Tauri v2, React, TypeScript, Tailwind CSS, and Rust**. Practice **English** or **Chinese** dictation using your own local audio + `.srt` folders (**Vaults**) or by importing subtitles directly from YouTube videos — no account required to start.

## Features

- **Local Vaults (`vaults_data`)**: Organize lessons into local Vault folders with automatic progress tracking (`meta_vault.json`), resume-from-draft support, practice activity heatmap, and configurable storage location.
- **YouTube Subtitle Import + Official Embedded Player**: Paste any captioned YouTube video URL to import normalized `.srt` subtitles into your Vault and practice alongside the official embedded YouTube player (no cookies, no `yt-dlp`, no unauthorized media downloads).
- **Dictation & Listen Only Studios**:
  - **Dictation**: Per-segment playback, instant diff feedback, WER/CER accuracy tracking, keyboard shortcuts (`Enter`, `Alt+R`, `Alt+←/→`), speed control, local audio volume boost, and optional motivational YouTube video.
  - **Listen Only**: Synchronized full-transcript view with clickable lines, bilingual reading/translation display, and auto-scroll.
- **Community `.zip` Import & Export**: Share and import Vault archives safely. Export strips personal progress and never includes API keys or app settings. Import enforces a 6-layer security pipeline (path traversal & symlink rejection, zip-bomb ratio/size caps, strict extension allowlist, magic-byte audio verification, and atomic staging).
- **Optional Bilingual Translation**: Prefers YouTube's native translated caption track; optionally falls back to your own OpenAI-compatible AI API key (BYOK — Gemini, OpenAI, OpenRouter, DeepSeek, custom/local endpoints) configured in **Settings**.
- **Warm Paper × Liquid Glass UI**: Light and Dark themes, collapsible sidebar (`Ctrl+B`), built-in visual slideshow Guides, and **English / Vietnamese / Chinese** interface languages.
- **Optional HODOI Connect (Dormant by Default)**: Privacy-preserving PKCE sign-in and offline activity queue stay disabled unless explicitly configured.

## Screenshots

<p align="center">
  <img src="docs/screenshots/01-vault-light.png" alt="Vault Studio and Practice Activity Heatmap (Light Mode)" width="49%" />
  <img src="docs/screenshots/02-vault-dark.png" alt="Vault Studio and Chinese HSK Library (Dark Mode)" width="49%" />
</p>
<p align="center">
  <img src="docs/screenshots/03-dictation-studio.png" alt="Dictation Studio with Instant Diff and Bilingual Translation" width="49%" />
  <img src="docs/screenshots/04-listen-only.png" alt="Listen Only Mode with Synchronized Bilingual Transcript" width="49%" />
</p>
<p align="center">
  <img src="docs/screenshots/05-guides.png" alt="Built-in Visual Slideshow Guides" width="49%" />
  <img src="docs/screenshots/06-settings.png" alt="Settings: Storage, Languages, BYOK AI Translation and Updates" width="49%" />
</p>

## Download & Install

Pre-built installers for **Windows** (`.exe` / `.msi`) and **macOS** (universal `.dmg` for Apple Silicon & Intel) are published on [GitHub Releases](https://github.com/hodoi-hq/dictation/releases), along with `SHA256SUMS.txt` checksums.

- **Vietnamese step-by-step guide (non-tech friendly)**: [INSTALL_VI.md](INSTALL_VI.md)
- **Windows**: Download the `*-setup.exe` or `*.msi` installer from the official Releases page. Because releases are currently unsigned, Windows SmartScreen may show a warning — click **More info → Run anyway** only after verifying the download came from this repository's Releases page.
- **macOS**: Open the `.dmg` and drag **HODOI Dictation** into **Applications**. On first launch for an unsigned build, right-click the app → **Open** (or allow it in **System Settings → Privacy & Security → Open Anyway**).

## Vault Folder Format

Each Vault is a normal folder inside `vaults_data`:

```text
vaults_data/
└── HSK-1/
    ├── 01-01.mp3
    ├── 01-01.srt
    ├── video-slug_VIDEOID11CH.srt   # YouTube subtitle-only lesson
    └── meta_vault.json              # Managed progress & drafts
```

Standard `.srt` blocks support up to 2–3 text lines per cue (primary text, optional reading/pinyin, optional translation).

## Architecture

| Area | Responsibility |
| --- | --- |
| [`src/components/`](src/components/) | Warm Paper × Liquid Glass UI: `AppShell`, `VaultLibrary`, `VaultPanel`, `VaultPracticeView`, `VaultListenView`, `FullAudioLyricsView`, `GuidesView`, `SettingsView`, `AccountView`. |
| [`src/services/`](src/services/) | Vault scanning & metadata, SRT/VTT normalization, LCS diff, WER/CER metrics, YouTube URL helpers, optional HODOI Connect PKCE & offline queue. |
| [`src-tauri/src/storage.rs`](src-tauri/src/storage.rs) | Managed `vaults_data` directory containment, atomic config writes, community `.zip` export, and 6-layer `.zip` import verification. |
| [`src-tauri/src/youtube.rs`](src-tauri/src/youtube.rs) | Caption track discovery, subtitle normalization, bounded HTTPS fetching, and managed-vault file operations. |
| [`src-tauri/src/ai_translate.rs`](src-tauri/src/ai_translate.rs) | Optional BYOK batch subtitle translation, local-only config storage (`0600` on Unix), retry & URL validation. |
| [`tests/core.test.mjs`](tests/core.test.mjs) | Deterministic frontend core test suite (`node --test`). |

## Development

Prerequisites: **Node.js 24+**, **npm**, **Rust stable**, and [Tauri v2 system prerequisites](https://v2.tauri.app/start/prerequisites/).

```bash
git clone https://github.com/hodoi-hq/dictation.git
cd dictation
npm ci
npm run typecheck
npm test
npm run build
```

Run the desktop app locally:

```bash
npm run tauri -- dev
```

Build a production desktop installer locally:

```bash
npm run tauri -- build
```

Run Rust unit tests and lints:

```bash
cargo test --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets
```

Run repository hygiene & version parity checks:

```bash
node .github/scripts/verify_ci.mjs all
```

## Privacy & Security

- **Privacy**: See [PRIVACY.md](PRIVACY.md). All local audio, subtitles, vault paths, typed answers, and BYOK API keys stay on your device.
- **Security**: See [SECURITY.md](SECURITY.md) for how to report vulnerabilities responsibly.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for local setup, verification commands, and the pull request workflow.

## Disclaimer

- **Educational use only**: HODOI Dictation is provided strictly for personal, non-commercial language learning and educational purposes. Users are solely responsible for ensuring that any local audio/subtitle files, YouTube links, community Vaults, or third-party AI API keys they use comply with applicable copyright laws and platform terms of service.
- **Official downloads only**: Always download pre-built installers exclusively from this repository's official [GitHub Releases](https://github.com/hodoi-hq/dictation/releases) page (and verify against `SHA256SUMS.txt`). The authors and maintainers are not responsible for any modified, repackaged, or malicious builds obtained from third-party websites, mirrors, or unofficial channels.

## License

Apache-2.0. See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
