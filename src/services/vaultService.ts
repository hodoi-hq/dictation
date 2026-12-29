import { invoke } from '@tauri-apps/api/core';
import { join } from '@tauri-apps/api/path';
import { open, save } from '@tauri-apps/plugin-dialog';
import { readDir, readFile, readTextFile, writeTextFile } from '@tauri-apps/plugin-fs';
import type {
  VaultMetadata,
  VaultItem,
  VaultItemDraft,
  VaultScanResult,
  VaultProgressMetrics,
  VaultTrend,
  MetricType,
  VaultItemStatus,
  DictationLanguage,
  PracticeItem
} from '../types';
import { parseSubtitles } from './srtParserService';
import { isTauri } from './runtime';
import { calculateWER, calculateCER } from './metrics';

export type VaultHandle =
  | { kind: 'tauri'; path: string; name: string }
  | { kind: 'browser'; handle: FileSystemDirectoryHandle; name: string };

export interface StorageInfo {
  vaults_dir: string;
  default_vaults_dir: string;
  is_custom: boolean;
  vault_count: number;
}

export interface ManagedVaultSummary {
  folder_path: string;
  folder_name: string;
  display_name: string;
  total_items: number;
  completed_items: number;
  updated_at: string;
}

export interface ImportVaultResult {
  folder_path: string;
  folder_name: string;
  display_name: string;
  imported_files: number;
  skipped_files: number;
  has_manifest: boolean;
}

interface BrowserFileHandle {
  getFile(): Promise<File>;
  createWritable?(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }>;
}

interface BrowserDirHandle {
  entries(): AsyncIterableIterator<[string, { kind: 'file' | 'directory' }]>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<BrowserFileHandle>;
  removeEntry?(name: string): Promise<void>;
}

declare global {
  interface Window {
    showDirectoryPicker?: () => Promise<FileSystemDirectoryHandle>;
  }
}

const audioMimeType = (filename: string): string => {
  const ext = filename.substring(filename.lastIndexOf('.')).toLowerCase();
  switch (ext) {
    case '.mp3': return 'audio/mpeg';
    case '.m4a': return 'audio/mp4';
    case '.mp4': return 'audio/mp4';
    case '.wav': return 'audio/wav';
    case '.aac': return 'audio/aac';
    case '.ogg': return 'audio/ogg';
    case '.opus': return 'audio/opus';
    case '.webm': return 'audio/webm';
    default: return 'application/octet-stream';
  }
};

const folderNameFromPath = (path: string): string => {
  const trimmed = path.replace(/[\\/]+$/, '');
  return trimmed.split(/[\\/]/).pop() || trimmed;
};

const safeSlug = (value: string): string =>
  value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'vault';

export class VaultService {
  private static readonly VAULT_METADATA_FILENAME = 'meta_vault.json';
  private static readonly DEFAULT_ACCURACY_THRESHOLD = 90.0;

  /**
   * Check if folder access is supported (Tauri desktop or File System Access API)
   */
  static isFileSystemAccessSupported(): boolean {
    return isTauri() || (typeof window !== 'undefined' && 'showDirectoryPicker' in window);
  }

  /**
   * Select a folder using the Tauri dialog or the File System Access API
   */
  static async selectFolder(): Promise<VaultHandle | null> {
    if (isTauri()) {
      const selected = await open({ directory: true, multiple: false });
      const path = Array.isArray(selected) ? selected[0] : selected;
      if (!path) return null;
      return { kind: 'tauri', path, name: folderNameFromPath(path) };
    }

    if (!this.isFileSystemAccessSupported() || !window.showDirectoryPicker) {
      throw new Error('File System Access API is not supported in this browser');
    }

    try {
      const handle = await window.showDirectoryPicker();
      return { kind: 'browser', handle, name: handle.name };
    } catch (error) {
      if ((error as Error).name === 'AbortError') {
        return null; // User cancelled
      }
      throw error;
    }
  }

  /**
   * Reopen a previously selected folder directly by path (Tauri desktop only)
   */
  static openFolderByPath(path: string): Extract<VaultHandle, { kind: 'tauri' }> {
    return { kind: 'tauri', path, name: folderNameFromPath(path) };
  }

  /**
   * Pick a parent folder for a new vault (Tauri desktop only)
   */
  static async pickParentFolder(): Promise<string | null> {
    if (!isTauri()) return null;
    const selected = await open({ directory: true, multiple: false });
    const path = Array.isArray(selected) ? selected[0] : selected;
    return path || null;
  }

  static async getStorageInfo(): Promise<StorageInfo> {
    return invoke<StorageInfo>('get_storage_info');
  }

  static async listManagedVaults(): Promise<ManagedVaultSummary[]> {
    return invoke<ManagedVaultSummary[]>('list_managed_vaults');
  }

  static async createManagedVault(
    vaultName: string
  ): Promise<{ metadata: VaultMetadata; handle: VaultHandle }> {
    const path = await invoke<string>('create_managed_vault', { vaultName });
    const handle = this.openFolderByPath(path);
    const scanResult = await this.scanFolder(handle);
    const metadata = await this.loadOrCreateVaultMetadata(handle, scanResult);
    metadata.folder_display_name = vaultName.trim();
    await this.saveVaultMetadata(handle, metadata);
    this.addToRecentVaults(metadata);
    return { metadata, handle };
  }

  static async deleteManagedVault(folderPath: string): Promise<void> {
    await invoke('delete_managed_vault', { vaultDir: folderPath });
    this.removeRecentVault(folderPath);
  }

  static async setVaultsDir(newDir: string, moveExisting: boolean): Promise<StorageInfo> {
    return invoke<StorageInfo>('set_vaults_dir', { newDir, moveExisting });
  }

  static async openFolderInFileManager(path: string): Promise<void> {
    await invoke('open_folder_in_file_manager', { path });
  }

  static async exportVaultZip(vaultDir: string, displayName: string): Promise<string | null> {
    const destPath = await save({
      defaultPath: `${safeSlug(displayName)}_vault.zip`,
      filters: [{ name: 'HODOI Vault Archive', extensions: ['zip'] }]
    });
    if (!destPath) return null;
    await invoke('export_vault_zip', { vaultDir, destZipPath: destPath });
    return destPath;
  }

  static async importVaultZip(): Promise<{
    result: ImportVaultResult;
    metadata: VaultMetadata;
    handle: VaultHandle;
  } | null> {
    const selected = await open({
      multiple: false,
      directory: false,
      filters: [{ name: 'HODOI Vault Archive', extensions: ['zip'] }]
    });
    if (!selected || Array.isArray(selected)) return null;
    const result = await invoke<ImportVaultResult>('import_vault_zip', {
      zipPath: selected,
      desiredName: null
    });
    const handle = this.openFolderByPath(result.folder_path);
    const metadata = await this.rescanVault(handle);
    return { result, metadata, handle };
  }

  private static itemsSignature(items: VaultItem[]): string {
    return JSON.stringify(
      items.map((item) => [
        item.id,
        item.audio_file,
        item.subtitle_file,
        item.youtube_video_id || '',
        item.url_youtube || ''
      ])
    );
  }

  /**
   * Rescan a vault folder and refresh meta_vault.json while preserving progress.
   * Only writes meta_vault.json when metadata did not exist yet or folder/items changed.
   */
  static async rescanVault(
    handle: VaultHandle,
    existingMetadata?: VaultMetadata,
    options?: { persist?: boolean }
  ): Promise<VaultMetadata> {
    const scanResult = await this.scanFolder(handle);
    const folderPath = this.folderPath(handle);
    let baseline: VaultMetadata | null = existingMetadata ?? null;
    let existedOnDisk = Boolean(existingMetadata);

    if (!baseline) {
      try {
        const metadataText = await this.readTextFile(handle, this.VAULT_METADATA_FILENAME);
        baseline = JSON.parse(metadataText) as VaultMetadata;
        existedOnDisk = true;
      } catch {
        baseline = null;
        existedOnDisk = false;
      }
    }

    let metadata: VaultMetadata;
    let changed = true;
    if (baseline) {
      const normalizedBase =
        baseline.folder_path === folderPath ? baseline : { ...baseline, folder_path: folderPath };
      const updated = this.updateVaultMetadata(normalizedBase, scanResult);
      const pathChanged = baseline.folder_path !== folderPath;
      const itemsChanged = this.itemsSignature(baseline.items) !== this.itemsSignature(updated.items);
      changed = !existedOnDisk || pathChanged || itemsChanged;
      metadata = changed ? updated : baseline;
    } else {
      metadata = this.createVaultMetadata(handle, scanResult);
      changed = true;
    }

    if (options?.persist !== false && changed) {
      await this.saveVaultMetadata(handle, metadata);
    }
    this.addToRecentVaults(metadata);
    return metadata;
  }

  private static folderPath(handle: VaultHandle): string {
    return handle.kind === 'tauri' ? handle.path : handle.name;
  }

  private static async readTextFile(handle: VaultHandle, filename: string): Promise<string> {
    if (handle.kind === 'tauri') {
      return readTextFile(await join(handle.path, filename));
    }
    const dir = handle.handle as unknown as BrowserDirHandle;
    const fileHandle = await dir.getFileHandle(filename);
    const file = await fileHandle.getFile();
    return file.text();
  }

  /**
   * Check if a folder already contains a vault (has meta_vault.json)
   */
  static async hasExistingVault(handle: VaultHandle): Promise<boolean> {
    try {
      await this.readTextFile(handle, this.VAULT_METADATA_FILENAME);
      return true;
    } catch (error) {
      return false;
    }
  }

  /**
   * Scan a folder for audio/subtitle pairs and detect existing vault
   */
  static async scanFolder(handle: VaultHandle): Promise<VaultScanResult & { hasExistingVault: boolean }> {
    const audioFiles: string[] = [];
    const srtFiles: string[] = [];
    const audioExtensions = ['.mp3', '.m4a', '.mp4', '.wav', '.aac', '.ogg', '.webm', '.opus'];
    const srtExtension = '.srt';
    let hasExistingVault = false;

    try {
      const names: string[] = [];
      if (handle.kind === 'tauri') {
        const entries = await readDir(handle.path);
        for (const entry of entries) {
          if (entry.isFile) names.push(entry.name);
        }
      } else {
        const dir = handle.handle as unknown as BrowserDirHandle;
        for await (const [name, entry] of dir.entries()) {
          if (entry.kind === 'file') names.push(name);
        }
      }

      for (const name of names) {
        if (name === this.VAULT_METADATA_FILENAME) {
          hasExistingVault = true;
          continue;
        }

        const extension = name.substring(name.lastIndexOf('.')).toLowerCase();

        if (audioExtensions.includes(extension)) {
          audioFiles.push(name);
        } else if (extension === srtExtension) {
          srtFiles.push(name);
        }
      }

      const pairs = this.findMatchingPairs(audioFiles, srtFiles);

      return {
        audioFiles,
        srtFiles,
        pairs,
        hasExistingVault
      };
    } catch (error) {
      console.error('Error scanning folder:', error);
      throw new Error('Failed to scan folder contents');
    }
  }

  /**
   * Find matching audio/subtitle pairs
   */
  private static findMatchingPairs(audioFiles: string[], srtFiles: string[]): Array<{
    id: string;
    audioFile: string | null;
    srtFile: string;
    youtubeVideoId?: string;
  }> {
    const pairs: Array<{
      id: string;
      audioFile: string | null;
      srtFile: string;
      youtubeVideoId?: string;
    }> = [];
    const matchedSrts = new Set<string>();

    for (const audioFile of audioFiles) {
      const baseName = this.getBaseName(audioFile);
      const matchingSrt = srtFiles.find(srtFile => this.getBaseName(srtFile) === baseName);

      if (matchingSrt) {
        matchedSrts.add(matchingSrt);
        pairs.push({
          id: baseName,
          audioFile,
          srtFile: matchingSrt,
          youtubeVideoId: this.extractVideoIdFromItemId(baseName)
        });
      }
    }

    for (const srtFile of srtFiles) {
      if (matchedSrts.has(srtFile)) continue;
      const baseName = this.getBaseName(srtFile);
      const videoId = this.extractVideoIdFromItemId(baseName);
      if (videoId) {
        pairs.push({
          id: baseName,
          audioFile: null,
          srtFile,
          youtubeVideoId: videoId
        });
      }
    }

    return pairs.sort((a, b) => a.id.localeCompare(b.id));
  }

  /**
   * Get base name without extension
   */
  private static getBaseName(filename: string): string {
    return filename.substring(0, filename.lastIndexOf('.'));
  }

  /**
   * Load or create vault metadata
   */
  static async loadOrCreateVaultMetadata(
    handle: VaultHandle,
    scanResult: VaultScanResult
  ): Promise<VaultMetadata> {
    try {
      const metadataText = await this.readTextFile(handle, this.VAULT_METADATA_FILENAME);
      const metadata = JSON.parse(metadataText) as VaultMetadata;
      return this.updateVaultMetadata(metadata, scanResult);
    } catch (error) {
      return this.createVaultMetadata(handle, scanResult);
    }
  }

  /**
   * Create new vault metadata
   */
  private static createVaultMetadata(
    handle: VaultHandle,
    scanResult: VaultScanResult
  ): VaultMetadata {
    const now = new Date().toISOString();
    const folderPath = this.folderPath(handle);

    const items: VaultItem[] = scanResult.pairs.map(pair => {
      const youtubeVideoId = pair.youtubeVideoId || this.extractVideoIdFromItemId(pair.id);
      return {
        id: pair.id,
        audio_file: pair.audioFile,
        subtitle_file: pair.srtFile,
        last_practiced: null,
        status: 'pending' as VaultItemStatus,
        progress: {
          metric_type: 'WER' as MetricType,
          latest: null,
          previous: null,
          delta_vs_previous: null,
          trend: 'none' as VaultTrend
        },
        youtube_video_id: youtubeVideoId,
        url_youtube: this.youtubeUrlFromId(youtubeVideoId)
      };
    });

    return {
      version: 1,
      folder_path: folderPath,
      folder_display_name: handle.name,
      created_at: now,
      updated_at: now,
      completion_rules: {
        accuracy_pct_threshold: this.DEFAULT_ACCURACY_THRESHOLD
      },
      items,
      motivational_youtube_url: undefined
    };
  }

  /**
   * Update existing vault metadata with new items
   */
  private static updateVaultMetadata(
    existingMetadata: VaultMetadata,
    scanResult: VaultScanResult
  ): VaultMetadata {
    const existingIds = new Set(existingMetadata.items.map(item => item.id));
    const newItems: VaultItem[] = [];

    for (const pair of scanResult.pairs) {
      if (!existingIds.has(pair.id)) {
        const youtubeVideoId = pair.youtubeVideoId || this.extractVideoIdFromItemId(pair.id);
        newItems.push({
          id: pair.id,
          audio_file: pair.audioFile,
          subtitle_file: pair.srtFile,
          last_practiced: null,
          status: 'pending' as VaultItemStatus,
          progress: {
            metric_type: existingMetadata.items[0]?.progress.metric_type || 'WER',
            latest: null,
            previous: null,
            delta_vs_previous: null,
            trend: 'none' as VaultTrend
          },
          youtube_video_id: youtubeVideoId,
          url_youtube: this.youtubeUrlFromId(youtubeVideoId)
        });
      }
    }

    const pairById = new Map(scanResult.pairs.map(pair => [pair.id, pair]));
    const srtFileSet = new Set(scanResult.srtFiles);
    const filteredItems: VaultItem[] = [];

    for (const item of existingMetadata.items) {
      const pair = pairById.get(item.id);
      if (pair) {
        const youtubeVideoId =
          item.youtube_video_id || pair.youtubeVideoId || this.extractVideoIdFromItemId(item.id);
        filteredItems.push({
          ...item,
          audio_file: pair.audioFile,
          subtitle_file: pair.srtFile,
          youtube_video_id: youtubeVideoId,
          url_youtube: item.url_youtube || this.youtubeUrlFromId(youtubeVideoId)
        });
      } else if (
        item.audio_file === null &&
        item.youtube_video_id &&
        srtFileSet.has(item.subtitle_file)
      ) {
        filteredItems.push({
          ...item,
          url_youtube: item.url_youtube || this.youtubeUrlFromId(item.youtube_video_id)
        });
      }
    }

    return {
      ...existingMetadata,
      updated_at: new Date().toISOString(),
      items: [...filteredItems, ...newItems].sort((a, b) => a.id.localeCompare(b.id))
    };
  }

  /**
   * Insert or update a subtitle-only YouTube item while preserving progress and any existing audio file
   */
  static upsertYoutubeItem(
    metadata: VaultMetadata,
    input: {
      id: string;
      title: string;
      subtitle_file: string;
      youtube_video_id: string;
      url_youtube?: string;
    }
  ): VaultMetadata {
    const existingIndex = metadata.items.findIndex(item => item.id === input.id);
    const urlYoutube = input.url_youtube || this.youtubeUrlFromId(input.youtube_video_id);
    let items: VaultItem[];

    if (existingIndex >= 0) {
      items = [...metadata.items];
      items[existingIndex] = {
        ...metadata.items[existingIndex],
        title: input.title,
        subtitle_file: input.subtitle_file,
        youtube_video_id: input.youtube_video_id,
        url_youtube: urlYoutube
      };
    } else {
      items = [
        ...metadata.items,
        {
          id: input.id,
          title: input.title,
          audio_file: null,
          subtitle_file: input.subtitle_file,
          youtube_video_id: input.youtube_video_id,
          url_youtube: urlYoutube,
          last_practiced: null,
          status: 'pending' as VaultItemStatus,
          progress: {
            metric_type: metadata.items[0]?.progress.metric_type || 'WER',
            latest: null,
            previous: null,
            delta_vs_previous: null,
            trend: 'none' as VaultTrend
          }
        }
      ];
    }

    return {
      ...metadata,
      updated_at: new Date().toISOString(),
      items: items.sort((a, b) => a.id.localeCompare(b.id))
    };
  }

  static removeVaultItem(metadata: VaultMetadata, itemId: string): VaultMetadata {
    return {
      ...metadata,
      updated_at: new Date().toISOString(),
      items: metadata.items.filter(item => item.id !== itemId)
    };
  }

  static async deleteItemFiles(handle: VaultHandle, item: VaultItem): Promise<void> {
    const filenames = [item.subtitle_file, item.audio_file].filter(
      (filename): filename is string => Boolean(filename)
    );
    if (handle.kind === 'tauri') {
      await invoke('delete_vault_item_files', { vaultDir: handle.path, filenames });
      return;
    }
    const dir = handle.handle as unknown as BrowserDirHandle;
    for (const name of filenames) {
      try {
        await dir.removeEntry?.(name);
      } catch {
        // Best-effort removal in browser mode.
      }
    }
  }

  /**
   * Save vault metadata to file
   */
  static async saveVaultMetadata(
    handle: VaultHandle,
    metadata: VaultMetadata
  ): Promise<void> {
    const metadataKey = `vault_metadata_${metadata.folder_path}`;
    const serialized = JSON.stringify(metadata, null, 2);
    let savedToFile = false;
    try {
      if (handle.kind === 'tauri') {
        await writeTextFile(
          await join(handle.path, this.VAULT_METADATA_FILENAME),
          serialized
        );
        savedToFile = true;
      } else {
        const dir = handle.handle as unknown as BrowserDirHandle;
        const fileHandle = await dir.getFileHandle(this.VAULT_METADATA_FILENAME, { create: true });
        if (!fileHandle.createWritable) {
          throw new Error('createWritable not supported');
        }
        const writable = await fileHandle.createWritable();
        await writable.write(serialized);
        await writable.close();
        savedToFile = true;
      }
    } catch (error) {
      console.error('Error saving vault metadata to file:', error);
    }
    // On Tauri desktop, meta_vault.json on disk is authoritative; avoid mirroring
    // large metadata blobs to localStorage unless disk persistence failed.
    if (handle.kind !== 'tauri' || !savedToFile) {
      try {
        localStorage.setItem(metadataKey, JSON.stringify(metadata));
      } catch (error) {
        console.error('Error saving vault metadata to localStorage:', error);
      }
    }
  }

  /**
   * Load vault metadata from localStorage (fallback)
   */
  static loadVaultMetadataFromStorage(folderPath: string): VaultMetadata | null {
    try {
      const metadataKey = `vault_metadata_${folderPath}`;
      const stored = localStorage.getItem(metadataKey);
      return stored ? JSON.parse(stored) : null;
    } catch (error) {
      console.error('Error loading vault metadata from storage:', error);
      return null;
    }
  }

  /**
   * Get list of recently used vaults from localStorage
   */
  static getRecentVaults(): Array<{ folderPath: string; displayName: string; lastUsed: string }> {
    try {
      const recentVaults = localStorage.getItem('recent_vaults');
      return recentVaults ? JSON.parse(recentVaults) : [];
    } catch (error) {
      console.error('Error loading recent vaults:', error);
      return [];
    }
  }

  /**
   * Add a vault to the recent vaults list
   */
  static addToRecentVaults(metadata: VaultMetadata): void {
    try {
      const recentVaults = this.getRecentVaults();
      const first = recentVaults[0];
      if (
        first &&
        first.folderPath === metadata.folder_path &&
        first.displayName === metadata.folder_display_name
      ) {
        return;
      }
      const newVault = {
        folderPath: metadata.folder_path,
        displayName: metadata.folder_display_name,
        lastUsed: new Date().toISOString()
      };

      const filteredVaults = recentVaults.filter(v => v.folderPath !== metadata.folder_path);
      const updatedVaults = [newVault, ...filteredVaults].slice(0, 10);

      localStorage.setItem('recent_vaults', JSON.stringify(updatedVaults));
    } catch (error) {
      console.error('Error saving to recent vaults:', error);
    }
  }

  /**
   * Remove a vault from recent vaults and drop its cached metadata
   */
  static removeRecentVault(folderPath: string): Array<{ folderPath: string; displayName: string; lastUsed: string }> {
    const updated = this.getRecentVaults().filter((vault) => vault.folderPath !== folderPath);
    try {
      localStorage.setItem('recent_vaults', JSON.stringify(updated));
      localStorage.removeItem(`vault_metadata_${folderPath}`);
    } catch (error) {
      console.error('Error removing recent vault:', error);
    }
    return updated;
  }

  /**
   * Update the display name of a vault in recent vaults
   */
  static renameRecentVault(folderPath: string, displayName: string): void {
    try {
      const updated = this.getRecentVaults().map((vault) =>
        vault.folderPath === folderPath ? { ...vault, displayName } : vault
      );
      localStorage.setItem('recent_vaults', JSON.stringify(updated));
    } catch (error) {
      console.error('Error renaming recent vault:', error);
    }
  }

  static youtubeUrlFromId(videoId?: string): string | undefined {
    return videoId ? `https://www.youtube.com/watch?v=${videoId}` : undefined;
  }

  /**
   * Extract an 11-character YouTube video ID from a slug-prefixed item ID.
   */
  static extractVideoIdFromItemId(id: string): string | undefined {
    const match = id.match(/_([A-Za-z0-9_-]{11})$/);
    return match ? match[1] : undefined;
  }

  /**
   * Attach, change, or remove the YouTube video ID for an existing vault item.
   */
  static attachYoutubeVideo(
    metadata: VaultMetadata,
    itemId: string,
    youtubeVideoId: string | undefined
  ): VaultMetadata {
    const itemIndex = metadata.items.findIndex(item => item.id === itemId);
    if (itemIndex === -1) {
      throw new Error(`Item with ID ${itemId} not found`);
    }

    const updatedItems = [...metadata.items];
    updatedItems[itemIndex] = {
      ...metadata.items[itemIndex],
      youtube_video_id: youtubeVideoId || undefined
    };

    return {
      ...metadata,
      updated_at: new Date().toISOString(),
      items: updatedItems
    };
  }

  /**
   * Save an in-progress dictation draft for an item.
   */
  static updateItemDraft(
    metadata: VaultMetadata,
    itemId: string,
    draft: VaultItemDraft
  ): VaultMetadata {
    const itemIndex = metadata.items.findIndex(item => item.id === itemId);
    if (itemIndex === -1) return metadata;

    const totalBlocks = Math.max(0, Math.floor(draft.total_blocks));
    const currentIndex = totalBlocks > 0
      ? Math.max(0, Math.min(Math.floor(draft.current_index), totalBlocks - 1))
      : 0;
    const answeredIndices = Array.from(new Set(
      draft.answered_indices
        .map(index => Math.floor(index))
        .filter(index => Number.isFinite(index) && index >= 0 && index < totalBlocks)
    )).sort((a, b) => a - b);
    const now = new Date().toISOString();
    const sanitized: VaultItemDraft = {
      current_index: currentIndex,
      total_blocks: totalBlocks,
      answered_indices: answeredIndices,
      hints_used: Math.max(0, Math.floor(draft.hints_used)),
      accumulated_time_sec: Math.max(0, draft.accumulated_time_sec),
      updated_at: draft.updated_at || now
    };
    const item = metadata.items[itemIndex];
    const updatedItems = [...metadata.items];
    updatedItems[itemIndex] = {
      ...item,
      status: item.status === 'completed' ? 'completed' : 'practicing',
      draft: sanitized
    };

    return {
      ...metadata,
      updated_at: now,
      items: updatedItems
    };
  }

  /**
   * Remove a saved dictation draft for an item.
   */
  static clearItemDraft(metadata: VaultMetadata, itemId: string): VaultMetadata {
    const itemIndex = metadata.items.findIndex(item => item.id === itemId);
    if (itemIndex === -1) return metadata;
    const item = metadata.items[itemIndex];
    if (!item.draft) return metadata;

    let status = item.status;
    if (item.status === 'practicing') {
      status = item.progress.latest && item.progress.latest.accuracy_pct >= metadata.completion_rules.accuracy_pct_threshold
        ? 'completed'
        : 'pending';
    }
    const updatedItems = [...metadata.items];
    updatedItems[itemIndex] = {
      ...item,
      status,
      draft: undefined
    };

    return {
      ...metadata,
      updated_at: new Date().toISOString(),
      items: updatedItems
    };
  }

  /**
   * Update practice progress for an item
   */
  static updateItemProgress(
    metadata: VaultMetadata,
    itemId: string,
    metrics: VaultProgressMetrics,
    language?: DictationLanguage
  ): VaultMetadata {
    const itemIndex = metadata.items.findIndex(item => item.id === itemId);
    if (itemIndex === -1) {
      throw new Error(`Item with ID ${itemId} not found`);
    }

    const item = metadata.items[itemIndex];
    const now = new Date().toISOString();
    const previousMetrics = item.progress.latest;

    let deltaVsPrevious = null;
    if (previousMetrics) {
      deltaVsPrevious = {
        accuracy_pct: metrics.accuracy_pct - previousMetrics.accuracy_pct,
        wer: metrics.wer - previousMetrics.wer,
        time_sec: metrics.time_sec - previousMetrics.time_sec,
        wpm: metrics.wpm - previousMetrics.wpm,
        hints_used: metrics.hints_used - previousMetrics.hints_used
      };
    }

    const trend = this.calculateTrend(metrics, previousMetrics);

    const status: VaultItemStatus = metrics.accuracy_pct >= metadata.completion_rules.accuracy_pct_threshold
      ? 'completed'
      : 'pending';

    const updatedItem: VaultItem = {
      ...item,
      last_practiced: now,
      status,
      draft: undefined,
      progress: {
        ...item.progress,
        metric_type: language ? (language === 'english' ? 'WER' : 'CER') : item.progress.metric_type,
        latest: metrics,
        previous: previousMetrics,
        delta_vs_previous: deltaVsPrevious,
        trend
      }
    };

    const updatedItems = [...metadata.items];
    updatedItems[itemIndex] = updatedItem;

    return {
      ...metadata,
      updated_at: now,
      items: updatedItems
    };
  }

  /**
   * Calculate trend based on current and previous metrics
   */
  private static calculateTrend(
    current: VaultProgressMetrics,
    previous: VaultProgressMetrics | null
  ): VaultTrend {
    if (!previous) return 'none';

    const accuracyDelta = current.accuracy_pct - previous.accuracy_pct;
    const werDelta = current.wer - previous.wer;

    if (accuracyDelta >= 5 || werDelta <= -0.05) {
      return 'improving';
    }

    if (accuracyDelta <= -5 || werDelta >= 0.05) {
      return 'declining';
    }

    return 'stable';
  }

  /**
   * Get file URL for audio/subtitle files
   */
  static async getFileUrl(handle: VaultHandle, filename: string): Promise<string> {
    try {
      if (handle.kind === 'tauri') {
        const bytes = await readFile(await join(handle.path, filename));
        const blob = new Blob([bytes], { type: audioMimeType(filename) });
        return URL.createObjectURL(blob);
      }
      const dir = handle.handle as unknown as BrowserDirHandle;
      const fileHandle = await dir.getFileHandle(filename);
      const file = await fileHandle.getFile();
      return URL.createObjectURL(file);
    } catch (error) {
      console.error(`Error loading file ${filename}:`, error);
      throw new Error(`Failed to load file: ${filename}`);
    }
  }

  /**
   * Detect language from SRT content
   */
  static detectLanguageFromSrt(content: string): DictationLanguage {
    return parseSubtitles(content).language;
  }

  /**
   * Parse SRT file and return practice items with detected language
   */
  static async parseSrtFile(
    handle: VaultHandle,
    filename: string
  ): Promise<{ items: PracticeItem[], language: DictationLanguage }> {
    try {
      const content = await this.readTextFile(handle, filename);
      const { items, language } = parseSubtitles(content);
      return { items, language };
    } catch (error) {
      console.error(`Error parsing SRT file ${filename}:`, error);
      throw new Error(`Failed to parse SRT file: ${filename}`);
    }
  }

  /**
   * Calculate Word Error Rate (WER)
   */
  static calculateWER(reference: string, hypothesis: string): number {
    return calculateWER(reference, hypothesis);
  }

  /**
   * Calculate Character Error Rate (CER) - useful for Chinese text
   */
  static calculateCER(reference: string, hypothesis: string): number {
    return calculateCER(reference, hypothesis);
  }
}
