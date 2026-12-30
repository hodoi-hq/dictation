import React, { useState, useCallback, useEffect } from 'react';
import { VaultMetadata, VaultItem, PracticeSet } from '../types';
import { VaultService, type VaultHandle } from '../services/vaultService';
import { validateYouTubeUrl } from '../services/youtubeService';
import { isTauri } from '../services/runtime';
import YoutubeImportModal from './YoutubeImportModal';
import CatHeatmap from './CatHeatmap';
import type { YoutubeImportResult } from '../services/youtubeImportService';
import { useI18n } from '../i18n';
import {
  PlayIcon,
  PencilIcon,
  ChartBarIcon,
  TrendingUpIcon,
  TrendingDownIcon,
  MinusIcon,
  SpinnerIcon,
  PlusIcon,
  FolderOpenIcon,
  VideoCameraIcon,
  MusicalNoteIcon,
  HeadphonesIcon,
  TrashIcon,
  XMarkIcon,
  ArrowDownTrayIcon
} from './icons';

interface VaultPanelProps {
  metadata: VaultMetadata;
  vaultHandle: VaultHandle;
  onStartPractice: (practiceSet: PracticeSet, mediaUrl: string | null, item: VaultItem, mode: 'dictation' | 'listen', startFresh?: boolean) => void;
  onBackToVaultSelector: () => void;
  onUpdateMetadata: (updatedMetadata: VaultMetadata) => void;
}

const VaultPanel: React.FC<VaultPanelProps> = ({
  metadata,
  vaultHandle,
  onStartPractice,
  onBackToVaultSelector,
  onUpdateMetadata
}) => {
  const { t } = useI18n();
  const [editingDisplayName, setEditingDisplayName] = useState(false);
  const [displayName, setDisplayName] = useState(metadata.folder_display_name);
  const [loadingItem, setLoadingItem] = useState<string | null>(null);
  const [modePickerItem, setModePickerItem] = useState<VaultItem | null>(null);
  const [launchingMode, setLaunchingMode] = useState<'dictation' | 'listen' | null>(null);
  const [filter, setFilter] = useState<'all' | 'pending' | 'completed'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showImportModal, setShowImportModal] = useState(false);
  const [highlightedItemId, setHighlightedItemId] = useState<string | null>(null);
  const [rescanLoading, setRescanLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportedPath, setExportedPath] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<{ tone: 'success' | 'warning'; text: string } | null>(null);

  const [showMotivationalEditor, setShowMotivationalEditor] = useState(false);
  const [tempYouTubeUrl, setTempYouTubeUrl] = useState('');
  const [youTubeValidation, setYouTubeValidation] = useState<{ isValid: boolean; error?: string } | null>(null);

  const [deletingItem, setDeletingItem] = useState<VaultItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const canImportFromYouTube = isTauri() && vaultHandle.kind === 'tauri';

  useEffect(() => {
    setDisplayName(metadata.folder_display_name);
    setEditingDisplayName(false);
    setExportedPath(null);
  }, [metadata.folder_path, metadata.folder_display_name]);

  useEffect(() => {
    setImportNotice(null);
  }, [metadata.folder_path]);

  useEffect(() => {
    if (!modePickerItem) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !loadingItem) {
        setModePickerItem(null);
        setLaunchingMode(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [modePickerItem, loadingItem]);

  const handleRescan = useCallback(async () => {
    setRescanLoading(true);
    setActionError(null);
    try {
      const updatedMetadata = await VaultService.rescanVault(vaultHandle, metadata);
      onUpdateMetadata(updatedMetadata);
    } catch (error) {
      console.error('Error rescanning vault:', error);
      setActionError(error instanceof Error ? error.message : t('vaultPanel.rescanFailed'));
    } finally {
      setRescanLoading(false);
    }
  }, [vaultHandle, metadata, onUpdateMetadata, t]);

  const handleOpenVaultFolder = useCallback(async () => {
    if (vaultHandle.kind !== 'tauri') return;
    setActionError(null);
    try {
      await VaultService.openFolderInFileManager(vaultHandle.path);
    } catch (error) {
      console.error('Error opening vault folder:', error);
      setActionError(error instanceof Error ? error.message : t('settings.openFolderFailed'));
    }
  }, [vaultHandle, t]);

  const handleExportVault = useCallback(async () => {
    if (vaultHandle.kind !== 'tauri') return;
    setExporting(true);
    setActionError(null);
    setExportedPath(null);
    try {
      const destPath = await VaultService.exportVaultZip(
        vaultHandle.path,
        metadata.folder_display_name
      );
      if (destPath) setExportedPath(destPath);
    } catch (error) {
      console.error('Error exporting vault:', error);
      setActionError(error instanceof Error ? error.message : t('vaultPanel.exportFailed'));
    } finally {
      setExporting(false);
    }
  }, [vaultHandle, metadata.folder_display_name, t]);

  const handleYoutubeImported = useCallback(async (result: YoutubeImportResult) => {
    const rescanned = await VaultService.rescanVault(vaultHandle, metadata, { persist: false });
    const updatedMetadata = VaultService.upsertYoutubeItem(rescanned, {
      id: result.id,
      title: result.title,
      subtitle_file: result.subtitle_file,
      youtube_video_id: result.video_id,
      url_youtube: result.url_youtube
    });
    await VaultService.saveVaultMetadata(vaultHandle, updatedMetadata);
    onUpdateMetadata(updatedMetadata);
    setHighlightedItemId(result.id);
    if (result.translation_warning) {
      setImportNotice({
        tone: 'warning',
        text: t('vaultPanel.importTranslationWarning', {
          title: result.title,
          reason: result.translation_warning
        })
      });
    } else if (result.translated_language) {
      setImportNotice({
        tone: 'success',
        text: t('vaultPanel.importTranslatedSuccess', {
          title: result.title,
          source: result.translation_source === 'ai' ? 'AI' : 'YouTube'
        })
      });
    } else {
      setImportNotice(null);
    }
  }, [vaultHandle, metadata, onUpdateMetadata, t]);

  const handleSaveDisplayName = useCallback(async () => {
    const trimmedName = displayName.trim();
    if (!trimmedName) {
      setDisplayName(metadata.folder_display_name);
      setEditingDisplayName(false);
      return;
    }
    if (trimmedName === metadata.folder_display_name) {
      setEditingDisplayName(false);
      return;
    }
    const updatedMetadata = {
      ...metadata,
      folder_display_name: trimmedName,
      updated_at: new Date().toISOString()
    };
    await VaultService.saveVaultMetadata(vaultHandle, updatedMetadata);
    onUpdateMetadata(updatedMetadata);
    VaultService.renameRecentVault(metadata.folder_path, trimmedName);
    setEditingDisplayName(false);
  }, [metadata, displayName, vaultHandle, onUpdateMetadata]);

  const handleCancelEdit = useCallback(() => {
    setDisplayName(metadata.folder_display_name);
    setEditingDisplayName(false);
  }, [metadata.folder_display_name]);

  const handleStartPracticeItem = useCallback(async (item: VaultItem, mode: 'dictation' | 'listen', startFresh = false) => {
    let audioUrl: string | null = null;
    try {
      setLoadingItem(item.id);
      setLaunchingMode(mode);
      const { items: srtItems, language } = await VaultService.parseSrtFile(vaultHandle, item.subtitle_file);
      audioUrl = item.audio_file
        ? await VaultService.getFileUrl(vaultHandle, item.audio_file)
        : null;
      const practiceSet: PracticeSet = {
        name: `${metadata.folder_display_name} - ${item.id}`,
        items: srtItems,
        language
      };
      setModePickerItem(null);
      onStartPractice(practiceSet, audioUrl, item, mode, startFresh);
    } catch (error) {
      if (audioUrl && audioUrl.startsWith('blob:')) {
        URL.revokeObjectURL(audioUrl);
      }
      console.error('Error starting practice:', error);
      setActionError(`${t('vaultPanel.startPracticeFailed')}: ${error instanceof Error ? error.message : t('common.unknownError')}`);
    } finally {
      setLoadingItem(null);
      setLaunchingMode(null);
    }
  }, [vaultHandle, metadata.folder_display_name, onStartPractice, t]);

  const openMotivationalEditor = useCallback(() => {
    setTempYouTubeUrl(metadata.motivational_youtube_url || '');
    setShowMotivationalEditor(true);
    setYouTubeValidation(null);
  }, [metadata]);

  const handleYouTubeUrlChange = useCallback((url: string) => {
    setTempYouTubeUrl(url);
    if (url.trim()) {
      const validation = validateYouTubeUrl(url, { allowPlaylists: true });
      setYouTubeValidation(validation);
    } else {
      setYouTubeValidation(null);
    }
  }, []);

  const closeYouTubeEditor = useCallback(() => {
    setShowMotivationalEditor(false);
    setTempYouTubeUrl('');
    setYouTubeValidation(null);
  }, []);

  const handleSaveYouTubeUrl = useCallback(async () => {
    const finalUrl = tempYouTubeUrl.trim() || undefined;
    if (finalUrl && youTubeValidation && !youTubeValidation.isValid) return;

    const updatedMetadata: VaultMetadata = {
      ...metadata,
      motivational_youtube_url: finalUrl,
      updated_at: new Date().toISOString()
    };
    try {
      await VaultService.saveVaultMetadata(vaultHandle, updatedMetadata);
      onUpdateMetadata(updatedMetadata);
      closeYouTubeEditor();
    } catch (error) {
      console.error('Error saving YouTube URL:', error);
      setActionError(t('vaultPanel.saveYoutubeFailed'));
    }
  }, [tempYouTubeUrl, youTubeValidation, metadata, vaultHandle, onUpdateMetadata, closeYouTubeEditor, t]);

  const handleConfirmDeleteItem = useCallback(async () => {
    if (!deletingItem || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await VaultService.deleteItemFiles(vaultHandle, deletingItem);
      const updated = VaultService.removeVaultItem(metadata, deletingItem.id);
      await VaultService.saveVaultMetadata(vaultHandle, updated);
      onUpdateMetadata(updated);
      setDeletingItem(null);
    } catch (error) {
      console.error('Error deleting vault item:', error);
      setDeleteError(
        t('vaultPanel.deleteItemError', {
          error: error instanceof Error ? error.message : t('vaultPanel.deleteItemFailed'),
        })
      );
    } finally {
      setDeleting(false);
    }
  }, [deletingItem, deleting, vaultHandle, metadata, onUpdateMetadata, t]);

  const getTrendIcon = (trend: string) => {
    switch (trend) {
      case 'improving':
        return <TrendingUpIcon className="w-3.5 h-3.5 text-brand-success shrink-0" />;
      case 'declining':
        return <TrendingDownIcon className="w-3.5 h-3.5 text-brand-error shrink-0" />;
      case 'stable':
        return <MinusIcon className="w-3.5 h-3.5 text-brand-warning shrink-0" />;
      default:
        return null;
    }
  };

  const formatDate = (dateString: string | null) => {
    if (!dateString) return t('common.never');
    const date = new Date(dateString);
    const now = new Date();
    const startOfDay = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
    const diffDays = Math.round((startOfDay(now) - startOfDay(date)) / 86400000);
    if (diffDays === 0) return t('common.today');
    if (diffDays === 1) return t('common.yesterday');
    return date.toLocaleDateString();
  };

  const formatTime = (seconds: number) => {
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = Math.floor(seconds % 60);
    return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`;
  };

  const query = searchQuery.trim().toLowerCase();
  const filteredItems = metadata.items.filter(item => {
    const isCompleted = item.status === 'completed';
    if (filter === 'completed' && !isCompleted) return false;
    if (filter === 'pending' && isCompleted) return false;
    if (!query) return true;
    return [item.title || '', item.id, item.audio_file || '', item.subtitle_file]
      .some(value => value.toLowerCase().includes(query));
  });

  const stats = {
    total: metadata.items.length,
    completed: metadata.items.filter(item => item.status === 'completed').length,
    pending: metadata.items.filter(item => item.status !== 'completed').length
  };
  const completionRate = stats.total > 0 ? (stats.completed / stats.total) * 100 : 0;
  const pickerDraft = modePickerItem?.draft && modePickerItem.draft.total_blocks > 0
    ? modePickerItem.draft
    : null;

  const renderDeltaChip = (label: string, value: number, suffix: string, goodWhenPositive: boolean) => {
    const rounded = value.toFixed(1);
    const isPositiveGood = value > 0 && goodWhenPositive;
    const isNegativeBad = value < 0 && goodWhenPositive;
    const isNegativeGood = value < 0 && !goodWhenPositive;
    const isPositiveBad = value > 0 && !goodWhenPositive;
    const colorClass = isPositiveGood || isNegativeGood
      ? 'text-brand-success bg-brand-success/10 border-brand-success/20'
      : isNegativeBad || isPositiveBad
      ? 'text-brand-error bg-rose-500/10 border-rose-500/20'
      : 'text-brand-text-dim bg-white/5 border-white/10';
    return (
      <span className={`rounded-full border px-2 py-0.5 font-medium tabular-nums ${colorClass}`}>
        {label} {value > 0 ? '+' : ''}{rounded}{suffix}
      </span>
    );
  };

  return (
    <div className="space-y-5 max-w-[1260px] mx-auto">
      <div className="sticky top-0 z-20 -mt-6 -mx-5 sm:-mx-7 lg:-mx-8 mb-6 border-b glass-sidebar px-5 sm:px-7 lg:px-8 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            {editingDisplayName ? (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="text-base font-semibold text-brand-text glass-input rounded-xl px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-brand-accent/35"
                  autoFocus
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSaveDisplayName();
                    if (e.key === 'Escape') handleCancelEdit();
                  }}
                />
                <button
                  onClick={handleSaveDisplayName}
                  className="px-3 py-1.5 bg-white text-black font-semibold rounded-xl text-xs"
                >
                  {t('common.save')}
                </button>
                <button
                  onClick={handleCancelEdit}
                  className="px-3 py-1.5 glass-well rounded-xl text-xs text-brand-text"
                >
                  {t('common.cancel')}
                </button>
              </div>
            ) : (
              <>
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-brand-text truncate">{metadata.folder_display_name}</h1>
                <button
                  onClick={() => setEditingDisplayName(true)}
                  className="w-8 h-8 rounded-xl glass-well flex items-center justify-center text-brand-text-dim hover:text-brand-text transition-colors shrink-0"
                  title={t('vaultPanel.editVaultName')}
                >
                  <PencilIcon className="w-4 h-4" />
                </button>
                <span
                  className="hidden md:inline-flex max-w-[320px] truncate rounded-full glass-well px-3 py-1 text-[11px] text-brand-text-dim font-mono"
                  title={metadata.folder_path}
                >
                  {metadata.folder_path}
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => {
                setImportNotice(null);
                setShowImportModal(true);
              }}
              disabled={!canImportFromYouTube}
              title={canImportFromYouTube ? undefined : t('vaultPanel.youtubeDesktopOnly')}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-white text-black text-xs sm:text-sm font-semibold rounded-xl hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
            >
              <PlusIcon className="w-4 h-4" />
              {t('vaultPanel.importYoutube')}
            </button>
            <button
              onClick={handleRescan}
              disabled={rescanLoading}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl glass-card font-medium text-xs sm:text-sm text-brand-text hover:border-brand-accent/40 disabled:opacity-60 transition-all"
            >
              {rescanLoading ? <SpinnerIcon className="w-4 h-4" /> : null}
              {rescanLoading ? t('vaultPanel.rescanning') : t('vaultPanel.rescan')}
            </button>
            {isTauri() && vaultHandle.kind === 'tauri' && (
              <>
                <button
                  onClick={handleOpenVaultFolder}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl glass-card font-medium text-xs sm:text-sm text-brand-text hover:border-brand-accent/40 transition-all"
                  title={metadata.folder_path}
                >
                  <FolderOpenIcon className="w-4 h-4" />
                  {t('settings.openFolder')}
                </button>
                <button
                  onClick={handleExportVault}
                  disabled={exporting}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl glass-card font-medium text-xs sm:text-sm text-brand-text hover:border-brand-accent/40 disabled:opacity-60 transition-all"
                >
                  <ArrowDownTrayIcon className="w-4 h-4" />
                  {exporting ? t('vaultPanel.exporting') : t('vaultPanel.export')}
                </button>
              </>
            )}
            <button
              onClick={openMotivationalEditor}
              className="relative flex items-center gap-1.5 px-3.5 py-2 rounded-xl glass-card text-xs sm:text-sm text-brand-text-dim hover:text-brand-text transition-all"
              title={metadata.motivational_youtube_url ? metadata.motivational_youtube_url : t('vaultPanel.motivationalVideo')}
            >
              <VideoCameraIcon className="w-4 h-4" />
              {t('vaultPanel.motivationalVideo')}
              {metadata.motivational_youtube_url && (
                <span className="w-1.5 h-1.5 rounded-full bg-brand-success" />
              )}
            </button>
            <button
              onClick={onBackToVaultSelector}
              className="lg:hidden px-3.5 py-2 rounded-xl glass-card text-xs text-brand-text-dim hover:text-brand-text transition-all"
            >
              {t('vaultPanel.allVaults')}
            </button>
          </div>
        </div>
        {actionError && (
          <div className="mt-3 p-3 bg-rose-950/40 border border-rose-500/40 rounded-xl text-xs text-rose-200">
            {actionError}
          </div>
        )}
        {exportedPath && (
          <div className="mt-3 p-3 bg-emerald-950/40 border border-emerald-500/40 rounded-xl text-xs text-emerald-200 break-all">
            {t('vaultPanel.exportedTo', { path: exportedPath })}
          </div>
        )}
        {importNotice && (
          <div
            className={`mt-3 p-3 rounded-xl text-xs flex items-start justify-between gap-3 ${
              importNotice.tone === 'warning'
                ? 'bg-amber-950/40 border border-amber-500/40 text-amber-200'
                : 'bg-emerald-950/40 border border-emerald-500/40 text-emerald-200'
            }`}
          >
            <span>{importNotice.text}</span>
            <button
              type="button"
              onClick={() => setImportNotice(null)}
              className="shrink-0 rounded-full p-0.5 hover:bg-white/10 transition-colors"
              aria-label={t('common.close')}
            >
              <XMarkIcon className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 mb-6 items-stretch">
        <section className="xl:col-span-5 rounded-2xl glass-card p-5 flex flex-col justify-between gap-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-2 gap-2.5">
            <div className="rounded-xl glass-well p-3">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-brand-text-dim">{t('vaultPanel.total')}</div>
              <div className="font-sans text-2xl font-bold tracking-tight text-brand-text mt-1 tabular-nums">{stats.total}</div>
            </div>
            <div className="rounded-xl glass-well p-3">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-brand-text-dim">{t('vaultPanel.completed')}</div>
              <div className="font-sans text-2xl font-bold tracking-tight text-brand-success mt-1 tabular-nums">{stats.completed}</div>
            </div>
            <div className="rounded-xl glass-well p-3">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-brand-text-dim">{t('vaultPanel.pending')}</div>
              <div className="font-sans text-2xl font-bold tracking-tight text-brand-warning mt-1 tabular-nums">{stats.pending}</div>
            </div>
            <div className="rounded-xl glass-well p-3">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-brand-text-dim">{t('vaultPanel.progress')}</div>
              <div className="font-sans text-2xl font-bold tracking-tight text-brand-accent mt-1 tabular-nums">{completionRate.toFixed(1)}%</div>
            </div>
          </div>
          <div>
            <div className="w-full hm-empty rounded-full h-1.5 overflow-hidden">
              <div
                className="bg-brand-success h-full rounded-full transition-all duration-500 ease-out"
                style={{ width: `${completionRate}%` }}
              />
            </div>
            <div className="flex justify-between text-[11px] text-brand-text-dim mt-1.5">
              <span>0%</span>
              <span>{t('vaultPanel.percentComplete', { percent: completionRate.toFixed(1) })}</span>
              <span>100%</span>
            </div>
          </div>
          <p className="text-xs text-brand-text-dim">
            {t('vaultPanel.completionRuleWithThreshold', {
              threshold: metadata.completion_rules.accuracy_pct_threshold,
            })}
          </p>
        </section>

        <section className="xl:col-span-7 min-w-0">
          <CatHeatmap weeks={26} />
        </section>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
        <div className="flex gap-1 p-1 rounded-xl glass-well w-fit">
          {[
            { key: 'all', label: t('common.all'), count: stats.total },
            { key: 'pending', label: t('common.pending'), count: stats.pending },
            { key: 'completed', label: t('common.completed'), count: stats.completed }
          ].map((tab) => (
            <button
              key={tab.key}
              onClick={() => setFilter(tab.key as any)}
              className={`px-3.5 py-1.5 rounded-lg font-semibold text-xs transition-all ${
                filter === tab.key
                  ? 'glass-pill text-brand-text'
                  : 'text-brand-text-dim hover:text-brand-text'
              }`}
            >
              {tab.label} ({tab.count})
            </button>
          ))}
        </div>
        <input
          type="text"
          inputMode="search"
          autoComplete="off"
          spellCheck={false}
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder={t('vaultPanel.searchItems')}
          aria-label={t('vaultPanel.searchItems')}
          className="w-full sm:w-72 px-4 py-2 rounded-xl glass-card text-sm text-brand-text placeholder-brand-text-dim focus:outline-none focus:ring-2 focus:ring-brand-accent/30 focus:border-brand-accent"
        />
      </div>

      {metadata.items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/[0.12] bg-white/[0.025] p-12 text-center space-y-4">
          <FolderOpenIcon className="w-12 h-12 mx-auto text-brand-text-dim/60" />
          <div>
            <p className="text-lg font-semibold text-white">{t('vaultPanel.emptyTitle')}</p>
            <p className="text-sm text-brand-text-dim mt-1 max-w-xl mx-auto">
              {t('vaultPanel.emptyDesc')}
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-3">
            <button
              onClick={() => {
                setImportNotice(null);
                setShowImportModal(true);
              }}
              disabled={!canImportFromYouTube}
              title={canImportFromYouTube ? undefined : t('vaultPanel.youtubeDesktopOnly')}
              className="flex items-center gap-2 px-5 py-2.5 bg-white text-black font-semibold text-sm rounded-full hover:bg-neutral-200 disabled:bg-white/10 disabled:text-white/35 disabled:cursor-not-allowed transition-colors"
            >
              <PlusIcon className="w-4 h-4" />
              {t('vaultPanel.importYoutube')}
            </button>
            {isTauri() && vaultHandle.kind === 'tauri' && (
              <button
                onClick={handleOpenVaultFolder}
                className="flex items-center gap-2 px-5 py-2.5 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] font-medium text-sm text-white transition-colors"
              >
                <FolderOpenIcon className="w-4 h-4" />
                {t('settings.openFolder')}
              </button>
            )}
            <button
              onClick={handleRescan}
              disabled={rescanLoading}
              className="px-5 py-2.5 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] font-medium text-sm text-white disabled:opacity-60"
            >
              {rescanLoading ? t('vaultPanel.rescanning') : t('vaultPanel.rescan')}
            </button>
          </div>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-12 text-center text-brand-text-dim">
          <ChartBarIcon className="w-10 h-10 mx-auto mb-3 opacity-40" />
          <p className="text-sm">{t('vaultPanel.noMatch')}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-5">
          {filteredItems.map((item) => {
            const latest = item.progress.latest;
            const delta = item.progress.delta_vs_previous;
            const title = item.title || item.id;
            const draft = item.draft && item.draft.total_blocks > 0 ? item.draft : null;
            const isInProgress = Boolean(draft && item.status !== 'completed');
            const statusLabel = isInProgress
              ? `${t('vaultPanel.inProgress')} · ${draft!.answered_indices.length}/${draft!.total_blocks}`
              : item.status === 'completed' ? t('vaultPanel.completed') : t('vaultPanel.pending');
            const statusBadgeClass = isInProgress
              ? 'bg-amber-500/20 text-amber-200 border-amber-400/30'
              : item.status === 'completed'
              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30'
              : 'bg-black/55 text-white/75 border-white/10';
            const draftProgressPct = draft
              ? (Math.max(draft.answered_indices.length, draft.current_index) / draft.total_blocks) * 100
              : 0;
            return (
              <div
                key={item.id}
                className={`group rounded-2xl p-3 glass-card glass-card-hover flex flex-col ${
                  highlightedItemId === item.id ? 'ring-2 ring-brand-accent/40' : ''
                }`}
              >
                {item.youtube_video_id ? (
                  <div className="relative aspect-video rounded-xl overflow-hidden bg-black mb-3">
                    <img
                      src={`https://i.ytimg.com/vi/${item.youtube_video_id}/hqdefault.jpg`}
                      alt=""
                      className="absolute inset-0 h-full w-full object-cover group-hover:scale-[1.04] transition-transform duration-300"
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-black/20 pointer-events-none" />
                    <span className={`pointer-events-none absolute top-2.5 left-2.5 z-20 inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-semibold backdrop-blur-md ${statusBadgeClass}`}>
                      {statusLabel}
                    </span>
                    <span className="pointer-events-none absolute top-2.5 right-2.5 z-20 inline-flex items-center rounded-full border border-white/10 bg-black/50 px-2.5 py-0.5 text-[10px] font-semibold text-white/80 backdrop-blur-md">
                      {t('vaultPanel.youtube')}
                    </span>
                    <button
                      onClick={() => setModePickerItem(item)}
                      disabled={loadingItem === item.id}
                      className="absolute inset-0 z-10 flex items-end justify-end p-3 disabled:cursor-wait"
                      aria-label={`${t('vaultPanel.startPractice')}: ${title}`}
                    >
                      <span className="flex w-11 h-11 items-center justify-center rounded-full bg-white text-black shadow-xl hover:scale-105 transition-all">
                        {loadingItem === item.id ? (
                          <SpinnerIcon className="w-5 h-5" />
                        ) : (
                          <PlayIcon className="w-5 h-5 ml-0.5" />
                        )}
                      </span>
                    </button>
                    {draft && (
                      <div className="pointer-events-none absolute bottom-0 left-0 right-0 z-20 h-[3px] bg-black/50">
                        <div
                          className="h-full bg-brand-accent rounded-r-full transition-all duration-300"
                          style={{ width: `${draftProgressPct}%` }}
                        />
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="relative aspect-video rounded-xl overflow-hidden bg-black mb-3">
                    <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(56,189,248,0.22),transparent_55%),radial-gradient(circle_at_75%_80%,rgba(16,185,129,0.16),transparent_50%),linear-gradient(135deg,#141418,#050507)]" />
                    <div className="absolute inset-0 flex items-center justify-center">
                      <div className="w-16 h-16 rounded-full border border-white/[0.08] bg-black/40 flex items-center justify-center">
                        <MusicalNoteIcon className="w-7 h-7 text-white/70" />
                      </div>
                    </div>
                    <span className={`pointer-events-none absolute top-2.5 left-2.5 z-20 inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-semibold backdrop-blur-md ${statusBadgeClass}`}>
                      {statusLabel}
                    </span>
                    <span className="pointer-events-none absolute bottom-2.5 left-2.5 z-20 inline-flex items-center rounded-full border border-white/10 bg-black/50 px-2.5 py-0.5 text-[10px] font-semibold text-brand-accent backdrop-blur-md">
                      {t('vaultPanel.offlineAudio')}
                    </span>
                    <button
                      onClick={() => setModePickerItem(item)}
                      disabled={loadingItem === item.id}
                      className="absolute inset-0 z-10 flex items-end justify-end p-3 disabled:cursor-wait"
                      aria-label={`${t('vaultPanel.startPractice')}: ${title}`}
                    >
                      <span className="flex w-11 h-11 items-center justify-center rounded-full bg-white text-black shadow-xl hover:scale-105 transition-all">
                        {loadingItem === item.id ? (
                          <SpinnerIcon className="w-5 h-5" />
                        ) : (
                          <PlayIcon className="w-5 h-5 ml-0.5" />
                        )}
                      </span>
                    </button>
                    {draft && (
                      <div className="pointer-events-none absolute bottom-0 left-0 right-0 z-20 h-[3px] bg-black/50">
                        <div
                          className="h-full bg-brand-accent rounded-r-full transition-all duration-300"
                          style={{ width: `${draftProgressPct}%` }}
                        />
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-col gap-3 flex-1 px-0.5 pb-0.5">
                  <h3 className="text-sm font-semibold text-white line-clamp-2" title={title}>{title}</h3>
                  {draft && item.status === 'completed' && (
                    <span className="inline-flex w-fit items-center rounded-full border border-brand-accent/30 bg-brand-accent/10 px-2 py-0.5 text-[10px] font-semibold text-brand-accent">
                      {t('vaultPanel.resumingProgress', {
                        current: draft.current_index + 1,
                        total: draft.total_blocks,
                      })}
                    </span>
                  )}

                  {latest ? (
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1.5 text-xs text-brand-text-dim">
                        <span className="tabular-nums text-brand-text">{latest.accuracy_pct.toFixed(1)}%</span>
                        <span>·</span>
                        <span className="tabular-nums">{formatTime(latest.time_sec)}</span>
                        <span>·</span>
                        <span>{formatDate(item.last_practiced || latest.timestamp)}</span>
                        <span className="ml-auto">{getTrendIcon(item.progress.trend)}</span>
                      </div>
                      {delta && (
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                          {renderDeltaChip(t('vaultPanel.metricAccuracy'), delta.accuracy_pct, '%', true)}
                          {renderDeltaChip(t('vaultPanel.metricTime'), delta.time_sec, 's', false)}
                          {renderDeltaChip(t('vaultPanel.metricWpm'), delta.wpm, '', true)}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2 text-xs text-brand-text-dim">
                      <span>{t('vaultPanel.notPracticedYet')}</span>
                      {getTrendIcon(item.progress.trend)}
                    </div>
                  )}

                  <div className="mt-auto flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeleteError(null);
                        setDeletingItem(item);
                      }}
                      className="btn-trash-glass"
                      aria-label={t('vaultPanel.deleteItem')}
                      title={t('vaultPanel.deleteItem')}
                    >
                      <TrashIcon className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => setModePickerItem(item)}
                      disabled={loadingItem === item.id}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl glass-well text-xs font-semibold text-brand-text hover:border-brand-accent/40 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
                    >
                      {loadingItem === item.id ? (
                        <>
                          <SpinnerIcon className="w-3.5 h-3.5" />
                          {t('common.loading')}
                        </>
                      ) : (
                        <>
                          <PlayIcon className="w-3.5 h-3.5" />
                          {item.status === 'completed' ? t('vaultPanel.practiceAgain') : t('vaultPanel.startPractice')}
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {modePickerItem && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => {
            if (!loadingItem) {
              setModePickerItem(null);
              setLaunchingMode(null);
            }
          }}
        >
          <div
            className="max-w-lg w-full rounded-2xl glass-modal p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="relative w-24 shrink-0 aspect-video rounded-lg overflow-hidden bg-black border border-white/[0.06]">
                {modePickerItem.youtube_video_id ? (
                  <img
                    src={`https://i.ytimg.com/vi/${modePickerItem.youtube_video_id}/hqdefault.jpg`}
                    alt=""
                    className="absolute inset-0 h-full w-full object-cover"
                    decoding="async"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <>
                    <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(56,189,248,0.22),transparent_55%),radial-gradient(circle_at_75%_80%,rgba(16,185,129,0.16),transparent_50%),linear-gradient(135deg,#141418,#050507)]" />
                    <div className="absolute inset-0 flex items-center justify-center">
                      <MusicalNoteIcon className="w-5 h-5 text-white/70" />
                    </div>
                  </>
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-1.5">
                <h4 className="text-sm font-semibold text-white truncate" title={modePickerItem.title || modePickerItem.id}>
                  {modePickerItem.title || modePickerItem.id}
                </h4>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                    modePickerItem.status === 'completed'
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30'
                      : 'bg-black/55 text-white/75 border-white/10'
                  }`}>
                    {modePickerItem.status === 'completed' ? t('vaultPanel.completed') : t('vaultPanel.pending')}
                  </span>
                  <span className="inline-flex items-center rounded-full border border-white/10 bg-black/40 px-2.5 py-0.5 text-[10px] font-semibold text-white/80">
                    {modePickerItem.youtube_video_id ? t('vaultPanel.youtube') : t('vaultPanel.offlineAudio')}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!loadingItem) {
                    setModePickerItem(null);
                    setLaunchingMode(null);
                  }
                }}
                disabled={Boolean(loadingItem)}
                className="self-start p-1.5 rounded-full text-brand-text-dim hover:text-white hover:bg-white/[0.06] disabled:opacity-40 transition-colors"
                aria-label={t('common.close')}
              >
                <XMarkIcon className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => handleStartPracticeItem(modePickerItem, 'dictation')}
                disabled={Boolean(loadingItem)}
                className="flex flex-col items-start gap-2.5 rounded-xl border border-white/[0.08] bg-white/[0.04] p-4 text-left transition-colors hover:border-white/25 hover:bg-white/[0.08] disabled:opacity-60 disabled:cursor-wait"
              >
                <div className="flex items-center justify-between w-full">
                  <span className="w-9 h-9 rounded-full bg-white/[0.08] flex items-center justify-center text-white">
                    <PencilIcon className="w-4 h-4" />
                  </span>
                  {launchingMode === 'dictation' && <SpinnerIcon className="w-4 h-4 text-brand-accent" />}
                </div>
                <div>
                  <div className="text-sm font-semibold text-white">
                    {pickerDraft ? t('vaultPanel.modePickerResumeDictation') : t('vaultPanel.modePickerDictation')}
                  </div>
                  <p className="mt-1 text-xs text-brand-text-dim leading-relaxed">
                    {pickerDraft
                      ? t('vaultPanel.modePickerResumeDesc', {
                          current: pickerDraft.current_index + 1,
                          total: pickerDraft.total_blocks,
                        })
                      : t('vaultPanel.modePickerDictationDesc')}
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleStartPracticeItem(modePickerItem, 'listen')}
                disabled={Boolean(loadingItem)}
                className="flex flex-col items-start gap-2.5 rounded-xl border border-white/[0.08] bg-white/[0.04] p-4 text-left transition-colors hover:border-white/25 hover:bg-white/[0.08] disabled:opacity-60 disabled:cursor-wait"
              >
                <div className="flex items-center justify-between w-full">
                  <span className="w-9 h-9 rounded-full bg-white/[0.08] flex items-center justify-center text-white">
                    <HeadphonesIcon className="w-4 h-4" />
                  </span>
                  {launchingMode === 'listen' && <SpinnerIcon className="w-4 h-4 text-brand-accent" />}
                </div>
                <div>
                  <div className="text-sm font-semibold text-white">{t('vaultPanel.modePickerListen')}</div>
                  <p className="mt-1 text-xs text-brand-text-dim leading-relaxed">
                    {t('vaultPanel.modePickerListenDesc')}
                  </p>
                </div>
              </button>
            </div>

            {pickerDraft && (
              <button
                type="button"
                onClick={() => handleStartPracticeItem(modePickerItem, 'dictation', true)}
                disabled={Boolean(loadingItem)}
                className="w-full px-4 py-2 rounded-full border border-white/[0.08] bg-white/[0.04] hover:bg-white/[0.08] text-xs font-semibold text-brand-text-dim hover:text-white disabled:opacity-50 disabled:cursor-wait transition-colors"
              >
                {t('vaultPanel.modePickerStartFresh')}
              </button>
            )}
          </div>
        </div>
      )}

      {deletingItem && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => {
            if (!deleting) {
              setDeletingItem(null);
              setDeleteError(null);
            }
          }}
          role="dialog"
          aria-modal="true"
          aria-label={t('vaultPanel.deleteItemTitle')}
        >
          <div
            className="w-full max-w-md rounded-2xl glass-modal p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h4 className="text-base font-semibold text-white">{t('vaultPanel.deleteItemTitle')}</h4>
            <p className="text-sm font-semibold text-brand-text truncate" title={deletingItem.title || deletingItem.id}>
              {deletingItem.title || deletingItem.id}
            </p>
            <p className="text-sm text-brand-text-dim">{t('vaultPanel.deleteItemDesc')}</p>
            <div className="rounded-xl border border-white/[0.08] bg-black/30 p-3 space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-text-dim">
                {t('vaultPanel.deleteItemFiles')}
              </p>
              <p className="text-xs font-mono text-brand-text break-all">{deletingItem.subtitle_file}</p>
              {deletingItem.audio_file && (
                <p className="text-xs font-mono text-brand-text break-all">{deletingItem.audio_file}</p>
              )}
            </div>
            {deleteError && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 p-3 text-xs text-brand-error">
                {deleteError}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setDeletingItem(null);
                  setDeleteError(null);
                }}
                disabled={deleting}
                className="px-4 py-2 rounded-full bg-white/[0.06] border border-white/[0.08] hover:bg-white/[0.11] text-sm text-white disabled:opacity-50 transition-colors"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteItem}
                disabled={deleting}
                className="px-4 py-2 rounded-full bg-rose-500/20 border border-rose-500/40 text-sm font-semibold text-rose-200 hover:bg-rose-500/30 disabled:opacity-50 transition-colors"
              >
                {deleting ? t('vaultPanel.deleting') : t('vaultPanel.deleteItemConfirm')}
              </button>
            </div>
          </div>
        </div>
      )}

      {showMotivationalEditor && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-md flex items-center justify-center p-4"
          onClick={closeYouTubeEditor}
        >
          <div
            className="w-full max-w-md rounded-2xl glass-modal p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h4 className="text-base font-semibold text-white">{t('vaultPanel.motivationalVideoModalTitle')}</h4>
            <div className="space-y-2">
              <input
                type="text"
                inputMode="url"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                value={tempYouTubeUrl}
                onChange={(e) => handleYouTubeUrlChange(e.target.value)}
                placeholder={t('vaultPanel.motivationalVideoPlaceholder')}
                className="w-full px-3.5 py-2.5 glass-input rounded-xl text-sm text-brand-text placeholder-brand-text-dim focus:outline-none focus:ring-2 focus:ring-brand-accent/30 focus:border-brand-accent"
              />
              <p className="text-[11px] text-brand-text-dim">
                {t('vaultPanel.motivationalVideoHint')}
              </p>
              {youTubeValidation && !youTubeValidation.isValid && (
                <p className="text-brand-error text-xs">{t('vaultPanel.youtubeUrlInvalid')}</p>
              )}
              {youTubeValidation && youTubeValidation.isValid && (
                <p className="text-brand-success text-xs">
                  ✓ {t('vaultPanel.youtubeUrlValid')}
                </p>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                onClick={closeYouTubeEditor}
                className="px-4 py-2 rounded-full bg-white/[0.06] border border-white/[0.08] hover:bg-white/[0.11] text-sm text-white transition-colors"
              >
                {t('common.cancel')}
              </button>
              <button
                onClick={handleSaveYouTubeUrl}
                disabled={Boolean(tempYouTubeUrl.trim()) && Boolean(youTubeValidation && !youTubeValidation.isValid)}
                className="px-4 py-2 bg-white hover:bg-neutral-200 text-black font-semibold rounded-full text-sm transition-colors disabled:bg-white/10 disabled:text-white/35 disabled:cursor-not-allowed"
              >
                {t('common.save')}
              </button>
            </div>
          </div>
        </div>
      )}

      {showImportModal && vaultHandle.kind === 'tauri' && (
        <YoutubeImportModal
          vaultDir={vaultHandle.path}
          onClose={() => setShowImportModal(false)}
          onImported={handleYoutubeImported}
        />
      )}
    </div>
  );
};

export default VaultPanel;
