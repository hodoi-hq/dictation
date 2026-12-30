# HODOI Dictation Privacy Policy

HODOI Dictation is local-first. You can use the app without creating an account or signing in.

## Data that stays on your computer

The following are stored locally on your machine (inside your chosen `vaults_data` folder and your
operating system's app config directory) and are **never** uploaded to HODOI or included when
exporting a Vault `.zip`:

- Local audio/video files (`.mp3`, `.m4a`, `.wav`, `.aac`, `.ogg`, `.opus`, `.webm`, `.mp4`)
- `.srt` / `.vtt` subtitle files and their contents
- Vault folder paths, vault names, item IDs, filenames, drafts, and practice history (`meta_vault.json`)
- Typed dictation answers, hints, and practice heatmap totals
- Your optional AI translation settings and BYOK API key (stored locally in `ai_translation.json`
  with restricted `0600` file permissions on Unix/macOS)
- Storage location settings (`storage.json`)

## Optional external connections initiated by you

HODOI Dictation has **no background polling loops, no analytics, and no advertising SDKs**. Network
requests happen only for the features below:

1. **YouTube (when you import a YouTube link or play a YouTube lesson / motivational video)**:
   - Importing subtitles sends 2–3 direct HTTPS requests to `youtube.com` / `googlevideo.com` to
     fetch public video metadata and caption tracks (no cookies or account credentials are sent).
   - Playing a YouTube lesson or motivational video loads YouTube's official embedded iframe player
     from `youtube.com` and thumbnails from `i.ytimg.com` / `img.youtube.com`, subject to Google's
     policies.
2. **Optional AI subtitle translation (BYOK — disabled by default)**:
   - Only active if you explicitly enable it in **Settings → AI Translation**, choose a provider, and
     pass the connection test.
   - When a YouTube video lacks a native caption track in your chosen translation language, subtitle
     text lines are sent directly from your computer to the provider you configured (Gemini, OpenAI,
     OpenRouter, DeepSeek, Kilo, or your custom/local endpoint).
   - Your API key is sent only to your chosen provider endpoint and is never exported into `.zip`
     vaults or sent to HODOI.
3. **Signed App Updates (GitHub Releases)**:
   - On desktop startup (and when you click **Check for updates** in **Settings**), the app fetches
     a single small metadata file (`latest.json`) from this repository's official GitHub Releases
     endpoint to check whether a newer signed release exists. No personal data is sent, and no
     background polling timer runs.
4. **Typography (Google Fonts)**:
   - The app stylesheet loads `Inter` and `JetBrains Mono` from `fonts.googleapis.com` /
     `fonts.gstatic.com` when online, and gracefully falls back to system fonts when offline.
5. **HODOI Connect (optional & disabled unless configured)**:
   - If a build is configured with HODOI Connect and you explicitly sign in with consent
     (`2026-dictation-v1`), finishing a practice session or clicking **Sync now** can send
     privacy-preserving aggregate metrics (`duration_sec`, `blocks_solved`, `accuracy_pct`,
     `error_rate`, `metric_type`, `language`, `completed_at`, opaque random IDs, and a 16-hex-char
     SHA-256 prefix `activity_id` — never raw paths, filenames, or typed text).
   - Offline events are queued locally (max 500, FIFO). Signing out clears stored tokens and the
     pending queue.

## Your control

- Keep everything 100% offline by using local audio + `.srt` pairs without YouTube or AI
  translation.
- Change or delete `vaults_data`, `meta_vault.json`, or `ai_translation.json` at any time.
- Clear your API key directly in **Settings → AI Translation**.

## Contact

For privacy questions, open a GitHub issue in this repository. For security vulnerabilities, see
[SECURITY.md](SECURITY.md).
