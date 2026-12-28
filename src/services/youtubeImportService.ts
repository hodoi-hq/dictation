import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';

export interface YoutubeImportResult {
  id: string;
  video_id: string;
  title: string;
  subtitle_file: string;
  language: string;
  subtitle_source: string;
}

export interface YoutubeImportProgress {
  stage: string;
  message: string;
}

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
