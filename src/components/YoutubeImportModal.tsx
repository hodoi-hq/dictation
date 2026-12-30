import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getYouTubeThumbnail, validateYouTubeUrl } from '../services/youtubeService';
import {
  importYoutubeToVault,
  onYoutubeProgress,
  type YoutubeImportProgress,
  type YoutubeImportResult,
} from '../services/youtubeImportService';
import type { UnlistenFn } from '@tauri-apps/api/event';
import type { TranslateLangPref } from '../i18n/translations';
import { useI18n } from '../i18n';
import { isTauri } from '../services/runtime';
import {
  getAiTranslationConfig,
  type AiTranslationConfigView,
} from '../services/aiTranslationService';
import { SpinnerIcon, XMarkIcon } from './icons';

interface YoutubeImportModalProps {
  vaultDir: string;
  onClose: () => void;
  onImported: (result: YoutubeImportResult) => void | Promise<void>;
}

const YoutubeImportModal: React.FC<YoutubeImportModalProps> = ({ vaultDir, onClose, onImported }) => {
  const { resolvedTranslateLang, t } = useI18n();
  const [url, setUrl] = useState('');
  const [langPref, setLangPref] = useState<'auto' | 'en' | 'zh'>('auto');
  const [translateLang, setTranslateLang] = useState<TranslateLangPref>(resolvedTranslateLang);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<YoutubeImportProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aiConfig, setAiConfig] = useState<AiTranslationConfigView | null>(null);
  const importInFlightRef = useRef(false);

  useEffect(() => {
    setTranslateLang(resolvedTranslateLang);
  }, [resolvedTranslateLang]);

  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    getAiTranslationConfig()
      .then((config) => {
        if (!cancelled) setAiConfig(config);
      })
      .catch(() => null);
    return () => {
      cancelled = true;
    };
  }, []);

  const validation = useMemo(() => {
    if (!url.trim()) return null;
    return validateYouTubeUrl(url);
  }, [url]);

  const validationMessage = validation && !validation.isValid
    ? validation.error?.includes('required')
      ? t('youtubeImport.urlRequired')
      : validation.error?.includes('Playlist')
        ? t('youtubeImport.playlistNotSupported')
        : t('youtubeImport.invalidUrl')
    : null;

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
    if (!validation?.isValid || importInFlightRef.current) return;
    importInFlightRef.current = true;
    setImporting(true);
    setError(null);
    setProgress({ stage: 'starting', message: t('youtubeImport.starting') });
    try {
      const result = await importYoutubeToVault(
        url.trim(),
        vaultDir,
        langPref,
        translateLang === 'none' ? null : translateLang
      );
      await onImported(result);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      importInFlightRef.current = false;
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/45 backdrop-blur-md flex items-center justify-center z-50 p-4">
      <div className="glass-modal p-6 rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-bold text-white">{t('youtubeImport.title')}</h2>
          <button
            onClick={onClose}
            disabled={importing}
            className="p-1.5 rounded-full text-brand-text-dim hover:text-white hover:bg-white/[0.06] disabled:opacity-50"
            aria-label={t('common.close')}
          >
            <XMarkIcon className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <label htmlFor="youtube-import-url" className="block text-sm font-medium text-brand-text-dim mb-1">
              {t('youtubeImport.urlLabel')}
            </label>
            <input
              id="youtube-import-url"
              type="text"
              inputMode="url"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              disabled={importing}
              placeholder={t('youtubeImport.urlPlaceholder')}
              className="w-full px-3.5 py-2.5 glass-input rounded-xl text-brand-text placeholder-brand-text-dim focus:outline-none focus:ring-2 focus:ring-brand-accent/30 focus:border-brand-accent disabled:opacity-60"
            />
            {validationMessage && (
              <p className="text-sm text-brand-error mt-1">{validationMessage}</p>
            )}
            {validation?.isValid && (
              <p className="text-sm text-brand-success mt-1">{t('youtubeImport.singleVideoDetected')}</p>
            )}
            <p className="text-xs text-brand-text-dim mt-1">
              {t('youtubeImport.singleVideoOnly')}
            </p>
          </div>

          {thumbnailUrl && (
            <div className="aspect-video w-full overflow-hidden rounded-xl border border-white/[0.08] bg-black">
              <img
                src={thumbnailUrl}
                alt={t('youtubeImport.thumbnailAlt')}
                className="h-full w-full object-cover"
                decoding="async"
                referrerPolicy="no-referrer"
              />
            </div>
          )}

          <p className="text-xs text-brand-text-dim">
            {t('youtubeImport.streamNote')}
          </p>

          <div>
            <label htmlFor="youtube-import-lang" className="block text-sm font-medium text-brand-text-dim mb-1">
              {t('youtubeImport.subtitleLanguage')}
            </label>
            <select
              id="youtube-import-lang"
              value={langPref}
              onChange={(e) => setLangPref(e.target.value as 'auto' | 'en' | 'zh')}
              disabled={importing}
              className="w-full px-3.5 py-2.5 glass-input rounded-xl text-brand-text focus:outline-none focus:ring-2 focus:ring-brand-accent/30 focus:border-brand-accent disabled:opacity-60"
            >
              <option value="auto">{t('youtubeImport.autoEnZh')}</option>
              <option value="en">{t('youtubeImport.english')}</option>
              <option value="zh">{t('youtubeImport.chinese')}</option>
            </select>
          </div>

          <div>
            <label htmlFor="youtube-import-translate-lang" className="block text-sm font-medium text-brand-text-dim mb-1">
              {t('youtubeImport.translatedLanguage')}
            </label>
            <select
              id="youtube-import-translate-lang"
              value={translateLang}
              onChange={(e) => setTranslateLang(e.target.value as TranslateLangPref)}
              disabled={importing}
              className="w-full px-3.5 py-2.5 glass-input rounded-xl text-brand-text focus:outline-none focus:ring-2 focus:ring-brand-accent/30 focus:border-brand-accent disabled:opacity-60"
            >
              <option value="none">{t('youtubeImport.translatedNone')}</option>
              <option value="vi">{t('youtubeImport.translatedVi')}</option>
              <option value="en">{t('youtubeImport.translatedEn')}</option>
              <option value="zh">{t('youtubeImport.translatedZh')}</option>
            </select>
            <p className="text-xs text-brand-text-dim mt-1">
              {t('youtubeImport.translatedLanguageHint')}
            </p>
            {translateLang !== 'none' &&
              (aiConfig?.enabled && aiConfig.verified ? (
                <p className="text-xs text-emerald-300 mt-1">
                  {t('youtubeImport.aiFallbackReady', { provider: aiConfig.provider })}
                </p>
              ) : (
                <p className="text-xs text-brand-text-dim mt-1">
                  {t('youtubeImport.aiFallbackHint')}
                </p>
              ))}
          </div>

          {progress && (
            <div className="flex items-center gap-2 p-3 bg-white/[0.04] border border-white/[0.06] rounded-xl text-sm text-brand-accent">
              {importing && <SpinnerIcon className="w-4 h-4 shrink-0" />}
              <span>{progress.message}</span>
            </div>
          )}

          {error && (
            <div className="p-3 bg-rose-950/40 border border-rose-500/40 rounded-xl text-sm text-brand-error">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              onClick={onClose}
              disabled={importing}
              className="px-4 py-2 rounded-full bg-white/[0.06] border border-white/[0.08] hover:bg-white/[0.11] text-sm text-white disabled:opacity-50 transition-colors"
            >
              {t('common.cancel')}
            </button>
            <button
              onClick={handleImport}
              disabled={!validation?.isValid || importing || !vaultDir}
              className="px-4 py-2 rounded-full bg-white hover:bg-neutral-200 text-black font-semibold text-sm disabled:bg-white/10 disabled:text-white/35 disabled:cursor-not-allowed transition-colors"
            >
              {importing ? t('youtubeImport.importing') : t('youtubeImport.importSubtitles')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default YoutubeImportModal;
