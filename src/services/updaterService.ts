import { getVersion } from '@tauri-apps/api/app';
import { check, type DownloadEvent, type Update } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';
import { isTauri } from './runtime';

export interface UpdateDownloadProgress {
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number | null;
  stage: 'downloading' | 'installing';
}

export interface AppUpdateHandle {
  version: string;
  currentVersion: string;
  date: string | null;
  body: string | null;
  installAndRelaunch: (onProgress?: (progress: UpdateDownloadProgress) => void) => Promise<void>;
  close: () => Promise<void>;
}

export async function getDesktopAppVersion(): Promise<string | null> {
  if (!isTauri()) return null;
  try {
    return await getVersion();
  } catch {
    return null;
  }
}

export async function checkForAppUpdate(): Promise<AppUpdateHandle | null> {
  if (!isTauri()) return null;
  const update: Update | null = await check();
  if (!update) return null;

  return {
    version: update.version,
    currentVersion: update.currentVersion,
    date: update.date ?? null,
    body: update.body ?? null,
    installAndRelaunch: async (onProgress) => {
      let downloadedBytes = 0;
      let totalBytes: number | null = null;
      await update.downloadAndInstall((event: DownloadEvent) => {
        if (event.event === 'Started') {
          totalBytes = event.data.contentLength ?? null;
          downloadedBytes = 0;
          onProgress?.({
            downloadedBytes: 0,
            totalBytes,
            percent: totalBytes ? 0 : null,
            stage: 'downloading',
          });
        } else if (event.event === 'Progress') {
          downloadedBytes += event.data.chunkLength;
          const percent = totalBytes && totalBytes > 0
            ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100))
            : null;
          onProgress?.({
            downloadedBytes,
            totalBytes,
            percent,
            stage: 'downloading',
          });
        } else if (event.event === 'Finished') {
          onProgress?.({
            downloadedBytes: totalBytes ?? downloadedBytes,
            totalBytes,
            percent: 100,
            stage: 'installing',
          });
        }
      });
      await relaunch();
    },
    close: async () => {
      try {
        await update.close();
      } catch {
        // Ignore already-closed update handles.
      }
    },
  };
}
