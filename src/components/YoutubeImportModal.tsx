import React, { useEffect, useMemo, useState } from 'react';
import { getYouTubeThumbnail, validateYouTubeUrl } from '../services/youtubeService';
import {
  importYoutubeToVault,
  onYoutubeProgress,
  type YoutubeImportProgress,
  type YoutubeImportResult,
} from '../services/youtubeImportService';
import type { UnlistenFn } from '@tauri-apps/api/event';
import { SpinnerIcon, XMarkIcon } from './icons';

interface YoutubeImportModalProps {
  vaultDir: string;
  onClose: () => void;
  onImported: (result: YoutubeImportResult) => void | Promise<void>;
}

const YoutubeImportModal: React.FC<YoutubeImportModalProps> = ({ vaultDir, onClose, onImported }) => {
  const [url, setUrl] = useState('');
  const [langPref, setLangPref] = useState<'auto' | 'en' | 'zh'>('auto');
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<YoutubeImportProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  const validation = useMemo(() => {
    if (!url.trim()) return null;
    return validateYouTubeUrl(url);
  }, [url]);

  const thumbnailUrl = validation?.isValid ? getYouTubeThumbnail(url, 'high') : null;

  useEffect(() => {
    let cancelled = false;
    let unlisten: UnlistenFn | undefined;
    onYoutubeProgress((payload) => {
      if (!cancelled) setProgress(payload);
    })
      .then((stop) => {
        if (cancelled) stop();
        else unlisten = stop;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  const handleImport = async () => {
    if (!validation?.isValid) return;
    setImporting(true);
    setError(null);
    setProgress({ stage: 'starting', message: 'Starting YouTube import...' });
    try {
      const result = await importYoutubeToVault(url.trim(), vaultDir, langPref);
      await onImported(result);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
      <div className="bg-brand-secondary p-6 rounded-lg shadow-xl w-full max-w-lg border border-gray-700 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-bold text-white">Import from YouTube</h2>
          <button
            onClick={onClose}
            disabled={importing}
            className="p-1.5 rounded-md text-brand-text-dim hover:text-white hover:bg-brand-primary disabled:opacity-50"
            aria-label="Close"
          >
            <XMarkIcon className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <label htmlFor="youtube-import-url" className="block text-sm font-medium text-brand-text-dim mb-1">
              YouTube video URL
            </label>
            <input
              id="youtube-import-url"
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              disabled={importing}
              placeholder="https://www.youtube.com/watch?v=..."
              className="w-full px-3 py-2 bg-brand-primary border border-gray-600 rounded-md text-brand-text placeholder-brand-text-dim focus:outline-none focus:ring-2 focus:ring-brand-accent disabled:opacity-60"
            />
            {validation && !validation.isValid && (
              <p className="text-sm text-red-400 mt-1">{validation.error}</p>
            )}
            {validation?.isValid && (
              <p className="text-sm text-green-400 mt-1">Single video URL detected.</p>
            )}
            <p className="text-xs text-brand-text-dim mt-1">
              Single YouTube video URLs only — playlists are not supported for import.
            </p>
          </div>

          {thumbnailUrl && (
            <div className="aspect-video w-full overflow-hidden rounded-lg border border-white/10 bg-black">
              <img
                src={thumbnailUrl}
                alt="YouTube video thumbnail"
                className="h-full w-full object-cover"
              />
            </div>
          )}

          <p className="text-xs text-brand-text-dim">
            Imports subtitles (.srt) only — streams video directly via YouTube's official player (no media downloaded).
          </p>

          <div>
            <label htmlFor="youtube-import-lang" className="block text-sm font-medium text-brand-text-dim mb-1">
              Subtitle language
            </label>
            <select
              id="youtube-import-lang"
              value={langPref}
              onChange={(e) => setLangPref(e.target.value as 'auto' | 'en' | 'zh')}
              disabled={importing}
              className="w-full px-3 py-2 bg-brand-primary border border-gray-600 rounded-md text-brand-text focus:outline-none focus:ring-2 focus:ring-brand-accent disabled:opacity-60"
            >
              <option value="auto">Auto (EN / ZH)</option>
              <option value="en">English</option>
              <option value="zh">Chinese</option>
            </select>
          </div>

          {progress && (
            <div className="flex items-center gap-2 p-3 bg-brand-primary rounded-md text-sm text-brand-accent">
              {importing && <SpinnerIcon className="w-4 h-4 shrink-0" />}
              <span>{progress.message}</span>
            </div>
          )}

          {error && (
            <div className="p-3 bg-red-900/50 border border-red-500 rounded-md text-sm text-red-200">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              onClick={onClose}
              disabled={importing}
              className="px-4 py-2 bg-gray-600 hover:bg-gray-500 rounded-md text-sm text-white disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              onClick={handleImport}
              disabled={!validation?.isValid || importing || !vaultDir}
              className="px-4 py-2 bg-brand-accent hover:bg-sky-400 text-brand-primary font-semibold rounded-md text-sm disabled:bg-gray-600 disabled:text-gray-400 disabled:cursor-not-allowed transition-colors"
            >
              {importing ? 'Importing...' : 'Import Subtitles'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default YoutubeImportModal;
