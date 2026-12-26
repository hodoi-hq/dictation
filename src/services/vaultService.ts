import { convertFileSrc } from '@tauri-apps/api/core';
import { join } from '@tauri-apps/api/path';
import { open } from '@tauri-apps/plugin-dialog';
import { readDir, readTextFile, writeTextFile } from '@tauri-apps/plugin-fs';
import type {
  VaultMetadata,
  VaultItem,
  VaultScanResult,
  VaultProgressMetrics,
  VaultTrend,
  MetricType,
  VaultItemStatus,
  DictationLanguage,
  PracticeItem
} from '../types';
import { parseSrtToPracticeItems, parseEnglishSrtToPracticeItems, parseSrt } from './srtParserService';
import { isTauri } from './runtime';
import { calculateWER, calculateCER } from './metrics';

export type VaultHandle =
  | { kind: 'tauri'; path: string; name: string }
  | { kind: 'browser'; handle: FileSystemDirectoryHandle; name: string };

interface BrowserFileHandle {
  getFile(): Promise<File>;
  createWritable?(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }>;
}

interface BrowserDirHandle {
  entries(): AsyncIterableIterator<[string, { kind: 'file' | 'directory' }]>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<BrowserFileHandle>;
}

declare global {
  interface Window {
    showDirectoryPicker?: () => Promise<FileSystemDirectoryHandle>;
  }
}

const folderNameFromPath = (path: string): string => {
  const trimmed = path.replace(/[\\/]+$/, '');
  return trimmed.split(/[\\/]/).pop() || trimmed;
};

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
    const audioExtensions = ['.mp3', '.wav', '.m4a', '.aac', '.ogg'];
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
    audioFile: string;
    srtFile: string;
  }> {
    const pairs: Array<{ id: string; audioFile: string; srtFile: string }> = [];

    for (const audioFile of audioFiles) {
      const baseName = this.getBaseName(audioFile);
      const matchingSrt = srtFiles.find(srtFile => this.getBaseName(srtFile) === baseName);

      if (matchingSrt) {
        pairs.push({
          id: baseName,
          audioFile,
          srtFile: matchingSrt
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

    const items: VaultItem[] = scanResult.pairs.map(pair => ({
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
      }
    }));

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
          }
        });
      }
    }

    const currentIds = new Set(scanResult.pairs.map(pair => pair.id));
    const filteredItems = existingMetadata.items.filter(item => currentIds.has(item.id));

    return {
      ...existingMetadata,
      updated_at: new Date().toISOString(),
      items: [...filteredItems, ...newItems].sort((a, b) => a.id.localeCompare(b.id))
    };
  }

  /**
   * Save vault metadata to file
   */
  static async saveVaultMetadata(
    handle: VaultHandle,
    metadata: VaultMetadata
  ): Promise<void> {
    const metadataKey = `vault_metadata_${metadata.folder_path}`;
    try {
      if (handle.kind === 'tauri') {
        await writeTextFile(
          await join(handle.path, this.VAULT_METADATA_FILENAME),
          JSON.stringify(metadata, null, 2)
        );
      } else {
        const dir = handle.handle as unknown as BrowserDirHandle;
        const fileHandle = await dir.getFileHandle(this.VAULT_METADATA_FILENAME, { create: true });
        if (!fileHandle.createWritable) {
          throw new Error('createWritable not supported');
        }
        const writable = await fileHandle.createWritable();
        await writable.write(JSON.stringify(metadata, null, 2));
        await writable.close();
      }
    } catch (error) {
      console.error('Error saving vault metadata to file:', error);
    }
    try {
      localStorage.setItem(metadataKey, JSON.stringify(metadata));
    } catch (error) {
      console.error('Error saving vault metadata to localStorage:', error);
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
   * Update practice progress for an item
   */
  static updateItemProgress(
    metadata: VaultMetadata,
    itemId: string,
    metrics: VaultProgressMetrics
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
      progress: {
        ...item.progress,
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
        return convertFileSrc(await join(handle.path, filename));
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
    try {
      const cues = parseSrt(content);
      if (cues.length === 0) return 'chinese';

      const samplesToCheck = Math.min(5, cues.length);
      let chineseCharCount = 0;

      for (let i = 0; i < samplesToCheck; i++) {
        const text = cues[i].text;
        const chineseChars = text.match(/[\u4e00-\u9fa5]/g);
        if (chineseChars) {
          chineseCharCount += chineseChars.length;
        }
      }

      return chineseCharCount > 0 ? 'chinese' : 'english';
    } catch (error) {
      console.error('Error detecting language:', error);
      return 'chinese';
    }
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
      const language = this.detectLanguageFromSrt(content);

      let items: PracticeItem[];
      if (language === 'english') {
        items = parseEnglishSrtToPracticeItems(content);
      } else {
        items = parseSrtToPracticeItems(content);
      }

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
