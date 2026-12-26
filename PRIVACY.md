# HODOI Dictation Privacy Policy

HODOI Dictation is local-first. Your practice media and notes stay on your computer.

## Data that never leaves your computer

The following are stored locally (or in a folder you choose) and are **never** sent to HODOI:

- Audio and video files (`.mp3`, `.wav`, `.m4a`, `.aac`, `.ogg`, video files)
- `.srt` subtitle files and their contents
- Vault folder paths, vault names, item IDs, filenames
- Typed dictation answers, hints, and personal notes
- Practice heatmap/activity totals stored in local browser storage

Vault progress is written to `meta_vault.json` inside your selected vault folder, with a local
storage backup.

## Data sent to HODOI (only after explicit consent and sign-in)

When you are signed in with HODOI Connect, finishing a practice session (or pressing **Sync now**)
can send a CloudEvent of type `hodoi.activity.completed.v1` to
`<issuer>/connect/v1/events`. Each event contains only:

- `duration_sec` — practice duration in seconds
- `blocks_solved` — number of blocks solved
- `accuracy_pct` — accuracy percentage
- `error_rate` — word error rate (WER) for English or character error rate (CER) for Chinese
- `metric_type` — `"WER"` or `"CER"`
- `language` — `"english"` or `"chinese"`
- `completed_at` — completion timestamp (ISO 8601)
- `id`, `completion_id` — opaque random event IDs (for deduplication)
- `activity_id` — first 16 hex characters of a SHA-256 hash of a local activity identifier; the raw
  filename/vault/item name is never sent
- Account attribution: your HODOI account subject (in the CloudEvent `subject` field and bearer
  authorization), so the event is linked to the signed-in account

Purpose: AI Coaching and future Challenges. The app contains no AI features or AI API calls of its
own.

Consent version: `2026-dictation-v1`. Stored sessions with a different consent version are treated
as signed out and require fresh consent.

## Offline queue and manual sync

- Events are queued locally in app storage, bounded to 500 items (oldest evicted first), and
  deduplicated by `completion_id`.
- Events are sent only on session completion or when you click **Sync now**. There is no background
  polling loop or automatic retry timer.
- On network failure or non-2xx response, unsent events remain in the local queue until the next sync.
- Local rehearsal mode never queues or sends events.
- Signing out clears stored session tokens and the local pending activity queue from the Tauri
  store and local storage.

## Third parties

- **HODOI Connect** receives only the fields above and your OAuth PKCE authorization/token requests.
- **YouTube** (optional): if you add a motivational YouTube URL, the app embeds the YouTube player
  iframe, which loads content from `youtube.com` subject to Google's policies. No media or
  dictation data is sent to YouTube by the app.
- No analytics, telemetry, advertising SDKs, CDNs, or remote fonts are bundled or loaded.

## Your choices

- Use **Local rehearsal** (development only) to avoid any HODOI sync.
- Do not sign in if you do not want metrics sent; practice remains local.
- Sign out to remove stored tokens from the app.
- Clear app data or uninstall the app to remove the local activity queue and session store.
- Delete or edit `meta_vault.json` in your vault folder to control local vault progress.

## Contact

See the repository's GitHub issues for privacy questions about this application.
