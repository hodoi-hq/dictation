import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';

export interface YoutubeImportResult {
  id: string;
  video_id: string;
  url_youtube: string;
  title: string;
  subtitle_file: string;
  language: string;
  translated_language?: string | null;
  subtitle_source: string;
  translation_source?: 'youtube' | 'ai' | null;
  translation_warning?: string | null;
}

export interface YoutubeImportProgress {
  stage: string;
  message: string;
}

export const importYoutubeToVault = (
  url: string,
  vaultDir: string,
  langPref: string,
  translateLang?: string | null
): Promise<YoutubeImportResult> =>
  invoke<YoutubeImportResult>('import_youtube_to_vault', {
    url,
    vaultDir,
    langPref,
    translateLang: translateLang || null
  });

export const onYoutubeProgress = (
  handler: (progress: YoutubeImportProgress) => void
): Promise<UnlistenFn> =>
  listen<YoutubeImportProgress>('youtube://progress', (event) => handler(event.payload));
