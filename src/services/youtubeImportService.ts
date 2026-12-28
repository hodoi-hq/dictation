import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';

export interface YtDlpStatus {
  installed: boolean;
  path: string | null;
  version: string | null;
  source: string | null;
}

export interface YoutubeImportResult {
  id: string;
  title: string;
  audio_file: string;
  subtitle_file: string;
  language: string;
  subtitle_source: string;
}

export interface YoutubeImportProgress {
  stage: string;
  message: string;
}

export const getYtDlpStatus = (): Promise<YtDlpStatus> =>
  invoke<YtDlpStatus>('yt_dlp_status');

export const ensureYtDlp = (forceUpdate = false): Promise<YtDlpStatus> =>
  invoke<YtDlpStatus>('ensure_yt_dlp', { forceUpdate });

export const importYoutubeToVault = (
  url: string,
  vaultDir: string,
  langPref: string
): Promise<YoutubeImportResult> =>
  invoke<YoutubeImportResult>('import_youtube_to_vault', { url, vaultDir, langPref });

export const onYoutubeProgress = (
  handler: (progress: YoutubeImportProgress) => void
): Promise<UnlistenFn> =>
  listen<YoutubeImportProgress>('youtube://progress', (event) => handler(event.payload));
