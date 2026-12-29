import React, { useState, useCallback, useEffect } from 'react';
import { VaultMetadata, VaultItem, PracticeSet } from '../types';
import { VaultService, type VaultHandle } from '../services/vaultService';
import { validateYouTubeUrl } from '../services/youtubeService';
import { isTauri } from '../services/runtime';
import YoutubeImportModal from './YoutubeImportModal';
import CatHeatmap from './CatHeatmap';
import type { YoutubeImportResult } from '../services/youtubeImportService';
import {
  PlayIcon,
  PencilIcon,
  ChartBarIcon,
  TrendingUpIcon,
  TrendingDownIcon,
  MinusIcon,
  SpinnerIcon,
  LinkIcon,
  PlusIcon,
  FolderOpenIcon,
  VideoCameraIcon,
  MusicalNoteIcon,
  HeadphonesIcon,
  XMarkIcon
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

  const [editingYouTube, setEditingYouTube] = useState<{ type: 'default' | 'item'; itemId?: string } | null>(null);
  const [tempYouTubeUrl, setTempYouTubeUrl] = useState('');
  const [youTubeValidation, setYouTubeValidation] = useState<{ isValid: boolean; error?: string } | null>(null);

  const canImportFromYouTube = isTauri() && vaultHandle.kind === 'tauri';

  useEffect(() => {
    setDisplayName(metadata.folder_display_name);
    setEditingDisplayName(false);
  }, [metadata.folder_path, metadata.folder_display_name]);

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
      setActionError(error instanceof Error ? error.message : 'Failed to rescan vault folder');
    } finally {
      setRescanLoading(false);
    }
  }, [vaultHandle, metadata, onUpdateMetadata]);

  const handleYoutubeImported = useCallback(async (result: YoutubeImportResult) => {
    const rescanned = await VaultService.rescanVault(vaultHandle, metadata);
    const updatedMetadata = VaultService.upsertYoutubeItem(rescanned, {
      id: result.id,
      title: result.title,
      subtitle_file: result.subtitle_file,
      youtube_video_id: result.video_id
    });
    await VaultService.saveVaultMetadata(vaultHandle, updatedMetadata);
    onUpdateMetadata(updatedMetadata);
    setHighlightedItemId(result.id);
  }, [vaultHandle, metadata, onUpdateMetadata]);

  const handleSaveDisplayName = useCallback(() => {
    const trimmedName = displayName.trim();
    const updatedMetadata = {
      ...metadata,
      folder_display_name: trimmedName,
      updated_at: new Date().toISOString()
    };
    onUpdateMetadata(updatedMetadata);
    VaultService.saveVaultMetadata(vaultHandle, updatedMetadata);
    VaultService.renameRecentVault(metadata.folder_path, trimmedName);
    setEditingDisplayName(false);
  }, [metadata, displayName, vaultHandle, onUpdateMetadata]);

  const handleCancelEdit = useCallback(() => {
    setDisplayName(metadata.folder_display_name);
    setEditingDisplayName(false);
  }, [metadata.folder_display_name]);

  const handleStartPracticeItem = useCallback(async (item: VaultItem, mode: 'dictation' | 'listen', startFresh = false) => {
    try {
      setLoadingItem(item.id);
      setLaunchingMode(mode);
      const audioUrl = item.audio_file
        ? await VaultService.getFileUrl(vaultHandle, item.audio_file)
        : null;
      const { items: srtItems, language } = await VaultService.parseSrtFile(vaultHandle, item.subtitle_file);
      const practiceSet: PracticeSet = {
        name: `${metadata.folder_display_name} - ${item.id}`,
        items: srtItems,
        language
      };
      setModePickerItem(null);
      onStartPractice(practiceSet, audioUrl, item, mode, startFresh);
    } catch (error) {
      console.error('Error starting practice:', error);
      alert(`Failed to start practice: ${error instanceof Error ? error.message : 'Unknown error'}`);
    } finally {
      setLoadingItem(null);
      setLaunchingMode(null);
    }
  }, [vaultHandle, metadata.folder_display_name, onStartPractice]);

  const handleStartEditYouTube = useCallback((target: { type: 'default' | 'item'; itemId?: string }) => {
    if (target.type === 'default') {
      setTempYouTubeUrl(metadata.motivational_youtube_url || '');
    } else {
      const item = metadata.items.find(entry => entry.id === target.itemId);
      const videoId = item?.youtube_video_id;
      setTempYouTubeUrl(videoId ? `https://www.youtube.com/watch?v=${videoId}` : '');
    }
    setEditingYouTube(target);
    setYouTubeValidation(null);
  }, [metadata]);

  const handleYouTubeUrlChange = useCallback((url: string) => {
    setTempYouTubeUrl(url);
    if (url.trim()) {
      const validation = validateYouTubeUrl(url, {
        allowPlaylists: editingYouTube?.type === 'default'
      });
      setYouTubeValidation(validation);
    } else {
      setYouTubeValidation(null);
    }
  }, [editingYouTube]);

  const closeYouTubeEditor = useCallback(() => {
    setEditingYouTube(null);
    setTempYouTubeUrl('');
    setYouTubeValidation(null);
  }, []);

  const handleSaveYouTubeUrl = useCallback(async () => {
    if (!editingYouTube) return;
    const finalUrl = tempYouTubeUrl.trim() || undefined;

    if (editingYouTube.type === 'default') {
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
        alert('Failed to save YouTube URL');
      }
      return;
    }

    let videoId: string | undefined;
    if (finalUrl) {
      const validation = validateYouTubeUrl(finalUrl);
      if (!validation.isValid || !validation.videoId) {
        setYouTubeValidation(validation);
        return;
      }
      videoId = validation.videoId;
    }

    try {
      const updatedMetadata = VaultService.attachYoutubeVideo(
        metadata,
        editingYouTube.itemId!,
        videoId
      );
      await VaultService.saveVaultMetadata(vaultHandle, updatedMetadata);
      onUpdateMetadata(updatedMetadata);
      closeYouTubeEditor();
    } catch (error) {
      console.error('Error saving item YouTube URL:', error);
      alert('Failed to save YouTube URL');
    }
  }, [editingYouTube, tempYouTubeUrl, youTubeValidation, metadata, vaultHandle, onUpdateMetadata, closeYouTubeEditor]);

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
    if (!dateString) return 'Never';
    const date = new Date(dateString);
    const now = new Date();
    const startOfDay = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
    const diffDays = Math.round((startOfDay(now) - startOfDay(date)) / 86400000);
    if (diffDays === 0) return 'Today';
    if (diffDays === 1) return 'Yesterday';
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
  const isItemEditor = editingYouTube?.type === 'item';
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
    <div className="space-y-5">
      <div className="sticky top-0 z-20 -mt-6 -mx-5 sm:-mx-7 lg:-mx-9 mb-6 border-b border-white/[0.06] bg-[#08080A]/80 backdrop-blur-xl px-5 sm:px-7 lg:px-9 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            {editingDisplayName ? (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="text-base font-semibold text-white bg-white/[0.04] border border-white/[0.12] rounded-xl px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-brand-accent/40"
                  autoFocus
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSaveDisplayName();
                    if (e.key === 'Escape') handleCancelEdit();
                  }}
                />
                <button
                  onClick={handleSaveDisplayName}
                  className="px-3 py-1.5 bg-white text-black font-semibold rounded-full text-xs"
                >
                  Save
                </button>
                <button
                  onClick={handleCancelEdit}
                  className="px-3 py-1.5 bg-white/[0.06] border border-white/[0.08] rounded-full text-xs text-white"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <>
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white truncate">{metadata.folder_display_name}</h1>
                <button
                  onClick={() => setEditingDisplayName(true)}
                  className="p-1.5 hover:bg-white/[0.06] rounded-full transition-colors shrink-0"
                  title="Edit vault name"
                >
                  <PencilIcon className="w-4 h-4 text-brand-text-dim hover:text-white" />
                </button>
                <span
                  className="hidden md:inline-flex max-w-[320px] truncate rounded-full border border-white/[0.08] bg-white/[0.04] px-3 py-1 text-[11px] text-brand-text-dim font-mono"
                  title={metadata.folder_path}
                >
                  {metadata.folder_path}
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setShowImportModal(true)}
              disabled={!canImportFromYouTube}
              title={canImportFromYouTube ? undefined : 'YouTube import is available in the desktop app'}
              className="flex items-center gap-1.5 px-4 py-2 bg-white text-black text-sm font-semibold rounded-full hover:bg-neutral-200 disabled:bg-white/10 disabled:text-white/35 disabled:cursor-not-allowed transition-colors"
            >
              <PlusIcon className="w-4 h-4" />
              Import YouTube
            </button>
            <button
              onClick={handleRescan}
              disabled={rescanLoading}
              className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] font-medium text-sm text-white disabled:opacity-60 transition-colors"
            >
              {rescanLoading ? <SpinnerIcon className="w-4 h-4" /> : null}
              {rescanLoading ? 'Rescanning...' : 'Rescan'}
            </button>
            <button
              onClick={() => handleStartEditYouTube({ type: 'default' })}
              className="relative flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] text-sm text-brand-text-dim hover:text-white transition-colors"
              title={metadata.motivational_youtube_url ? metadata.motivational_youtube_url : 'Set motivational video'}
            >
              <VideoCameraIcon className="w-4 h-4" />
              Motivational Video
              {metadata.motivational_youtube_url && (
                <span className="w-1.5 h-1.5 rounded-full bg-brand-success" />
              )}
            </button>
            <button
              onClick={onBackToVaultSelector}
              className="lg:hidden px-4 py-2 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] text-sm text-brand-text-dim hover:text-white transition-colors"
            >
              All Vaults
            </button>
          </div>
        </div>
        {actionError && (
          <div className="mt-3 p-3 bg-rose-950/40 border border-rose-500/40 rounded-xl text-xs text-rose-200">
            {actionError}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 mb-6">
        <section className="xl:col-span-5 rounded-2xl bg-white/[0.035] border border-white/[0.07] p-5 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-2 gap-3">
            <div className="rounded-xl border border-white/[0.05] bg-black/30 p-3.5">
              <div className="text-[10px] uppercase tracking-wider text-brand-text-dim">Total</div>
              <div className="text-2xl font-bold text-white tabular-nums">{stats.total}</div>
            </div>
            <div className="rounded-xl border border-white/[0.05] bg-black/30 p-3.5">
              <div className="text-[10px] uppercase tracking-wider text-brand-text-dim">Completed</div>
              <div className="text-2xl font-bold text-brand-success tabular-nums">{stats.completed}</div>
            </div>
            <div className="rounded-xl border border-white/[0.05] bg-black/30 p-3.5">
              <div className="text-[10px] uppercase tracking-wider text-brand-text-dim">Pending</div>
              <div className="text-2xl font-bold text-brand-warning tabular-nums">{stats.pending}</div>
            </div>
            <div className="rounded-xl border border-white/[0.05] bg-black/30 p-3.5">
              <div className="text-[10px] uppercase tracking-wider text-brand-text-dim">Progress</div>
              <div className="text-2xl font-bold text-brand-accent tabular-nums">{completionRate.toFixed(1)}%</div>
            </div>
          </div>
          <div>
            <div className="w-full bg-white/[0.06] rounded-full h-2 overflow-hidden">
              <div
                className="bg-brand-success h-full rounded-full transition-all duration-500 ease-out"
                style={{ width: `${completionRate}%` }}
              />
            </div>
            <div className="flex justify-between text-[11px] text-brand-text-dim mt-1.5">
              <span>0%</span>
              <span>{completionRate.toFixed(1)}% Complete</span>
              <span>100%</span>
            </div>
          </div>
          <p className="text-xs text-brand-text-dim">
            Completion rule: at least{' '}
            <span className="text-brand-text font-semibold">{metadata.completion_rules.accuracy_pct_threshold}% accuracy</span>{' '}
            on the latest attempt marks an item completed.
          </p>
        </section>

        <section className="xl:col-span-7 min-w-0">
          <CatHeatmap />
        </section>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
        <div className="flex gap-1.5 p-1 rounded-full bg-white/[0.04] border border-white/[0.07] w-fit">
          {[
            { key: 'all', label: 'All', count: stats.total },
            { key: 'pending', label: 'Pending', count: stats.pending },
            { key: 'completed', label: 'Completed', count: stats.completed }
          ].map((tab) => (
            <button
              key={tab.key}
              onClick={() => setFilter(tab.key as any)}
              className={`px-4 py-1.5 rounded-full font-semibold text-xs transition-colors ${
                filter === tab.key
                  ? 'bg-white text-black font-semibold'
                  : 'text-brand-text-dim hover:text-white'
              }`}
            >
              {tab.label} ({tab.count})
            </button>
          ))}
        </div>
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search items..."
          aria-label="Search items"
          className="w-full sm:w-72 px-4 py-2 rounded-full bg-white/[0.05] border border-white/[0.08] text-sm text-brand-text placeholder-brand-text-dim focus:outline-none focus:ring-2 focus:ring-brand-accent/40 focus:border-brand-accent/30"
        />
      </div>

      {metadata.items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/[0.12] bg-white/[0.025] p-12 text-center space-y-4">
          <FolderOpenIcon className="w-12 h-12 mx-auto text-brand-text-dim/60" />
          <div>
            <p className="text-lg font-semibold text-white">This vault is empty</p>
            <p className="text-sm text-brand-text-dim mt-1 max-w-xl mx-auto">
              Import a video from YouTube, or drop .mp3/.m4a audio files and matching .srt subtitles into the vault folder, then click Rescan.
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-3">
            <button
              onClick={() => setShowImportModal(true)}
              disabled={!canImportFromYouTube}
              title={canImportFromYouTube ? undefined : 'YouTube import is available in the desktop app'}
              className="flex items-center gap-2 px-5 py-2.5 bg-white text-black font-semibold text-sm rounded-full hover:bg-neutral-200 disabled:bg-white/10 disabled:text-white/35 disabled:cursor-not-allowed transition-colors"
            >
              <PlusIcon className="w-4 h-4" />
              Import YouTube
            </button>
            <button
              onClick={handleRescan}
              disabled={rescanLoading}
              className="px-5 py-2.5 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] font-medium text-sm text-white disabled:opacity-60"
            >
              {rescanLoading ? 'Rescanning...' : 'Rescan'}
            </button>
          </div>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-12 text-center text-brand-text-dim">
          <ChartBarIcon className="w-10 h-10 mx-auto mb-3 opacity-40" />
          <p className="text-sm">No items match your filter or search.</p>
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
              ? `In progress · ${draft!.answered_indices.length}/${draft!.total_blocks}`
              : item.status === 'completed' ? 'Completed' : 'Pending';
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
                className={`group rounded-2xl p-3.5 transition-all duration-200 flex flex-col ${
                  highlightedItemId === item.id
                    ? 'border-brand-accent/60 ring-2 ring-brand-accent/20 bg-white/[0.06] border'
                    : 'bg-white/[0.035] hover:bg-white/[0.07] border border-white/[0.06] hover:border-white/[0.12]'
                }`}
              >
                {item.youtube_video_id ? (
                  <div className="relative aspect-video rounded-xl overflow-hidden bg-black mb-3">
                    <img
                      src={`https://i.ytimg.com/vi/${item.youtube_video_id}/hqdefault.jpg`}
                      alt=""
                      className="absolute inset-0 h-full w-full object-cover group-hover:scale-[1.04] transition-transform duration-300"
                      loading="lazy"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-black/20 pointer-events-none" />
                    <span className={`pointer-events-none absolute top-2.5 left-2.5 z-20 inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-semibold backdrop-blur-md ${statusBadgeClass}`}>
                      {statusLabel}
                    </span>
                    <span className="pointer-events-none absolute top-2.5 right-2.5 z-20 inline-flex items-center rounded-full border border-white/10 bg-black/50 px-2.5 py-0.5 text-[10px] font-semibold text-white/80 backdrop-blur-md">
                      YouTube
                    </span>
                    <button
                      onClick={() => setModePickerItem(item)}
                      disabled={loadingItem === item.id}
                      className="absolute inset-0 z-10 flex items-end justify-end p-3 disabled:cursor-wait"
                      aria-label={`Start practice: ${title}`}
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
                    <button
                      onClick={() => handleStartEditYouTube({ type: 'item', itemId: item.id })}
                      className="absolute top-2.5 right-2.5 z-20 inline-flex items-center gap-1 rounded-full border border-white/10 bg-black/50 px-2.5 py-1 text-[10px] font-semibold text-white/80 backdrop-blur-md hover:border-white/25 hover:text-white transition-colors"
                      title="Attach YouTube video link"
                    >
                      <LinkIcon className="w-3 h-3" />
                      Attach video
                    </button>
                    <span className="pointer-events-none absolute bottom-2.5 left-2.5 z-20 inline-flex items-center rounded-full border border-white/10 bg-black/50 px-2.5 py-0.5 text-[10px] font-semibold text-brand-accent backdrop-blur-md">
                      Offline Audio
                    </span>
                    <button
                      onClick={() => setModePickerItem(item)}
                      disabled={loadingItem === item.id}
                      className="absolute inset-0 z-10 flex items-end justify-end p-3 disabled:cursor-wait"
                      aria-label={`Start practice: ${title}`}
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
                      Resuming {draft.current_index + 1}/{draft.total_blocks}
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
                          {renderDeltaChip('Accuracy', delta.accuracy_pct, '%', true)}
                          {renderDeltaChip('Time', delta.time_sec, 's', false)}
                          {renderDeltaChip('WPM', delta.wpm, '', true)}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2 text-xs text-brand-text-dim">
                      <span>Not practiced yet</span>
                      {getTrendIcon(item.progress.trend)}
                    </div>
                  )}

                  <div className="mt-auto flex items-center gap-2 pt-1">
                    {item.youtube_video_id && (
                      <button
                        onClick={() => handleStartEditYouTube({ type: 'item', itemId: item.id })}
                        className="inline-flex items-center gap-1 rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-brand-text-dim hover:text-white hover:bg-white/[0.08] transition-colors"
                        title="Edit YouTube video link"
                      >
                        <LinkIcon className="w-3 h-3" />
                        Edit video
                      </button>
                    )}
                    <button
                      onClick={() => setModePickerItem(item)}
                      disabled={loadingItem === item.id}
                      className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold text-white hover:bg-white/[0.08] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                    >
                      {loadingItem === item.id ? (
                        <>
                          <SpinnerIcon className="w-3.5 h-3.5" />
                          Loading...
                        </>
                      ) : (
                        <>
                          <PlayIcon className="w-3.5 h-3.5" />
                          {item.status === 'completed' ? 'Practice Again' : 'Start Practice'}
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
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => {
            if (!loadingItem) {
              setModePickerItem(null);
              setLaunchingMode(null);
            }
          }}
        >
          <div
            className="max-w-lg w-full rounded-2xl border border-white/[0.08] bg-brand-elevated p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="relative w-24 shrink-0 aspect-video rounded-lg overflow-hidden bg-black border border-white/[0.06]">
                {modePickerItem.youtube_video_id ? (
                  <img
                    src={`https://i.ytimg.com/vi/${modePickerItem.youtube_video_id}/hqdefault.jpg`}
                    alt=""
                    className="absolute inset-0 h-full w-full object-cover"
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
                    {modePickerItem.status === 'completed' ? 'Completed' : 'Pending'}
                  </span>
                  <span className="inline-flex items-center rounded-full border border-white/10 bg-black/40 px-2.5 py-0.5 text-[10px] font-semibold text-white/80">
                    {modePickerItem.youtube_video_id ? 'YouTube' : 'Offline Audio'}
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
                aria-label="Close"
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
                    {pickerDraft ? 'Resume Dictation' : 'Dictation'}
                  </div>
                  <p className="mt-1 text-xs text-brand-text-dim leading-relaxed">
                    {pickerDraft
                      ? `Continue from block ${pickerDraft.current_index + 1} of ${pickerDraft.total_blocks} (${pickerDraft.answered_indices.length} solved).`
                      : 'Listen sentence by sentence, type what you hear, and track accuracy.'}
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
                  <div className="text-sm font-semibold text-white">Listen Only</div>
                  <p className="mt-1 text-xs text-brand-text-dim leading-relaxed">
                    Play continuously with synced scrolling lyrics. Click any line to jump.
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
                Start fresh from block 1
              </button>
            )}
          </div>
        </div>
      )}

      {editingYouTube && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={closeYouTubeEditor}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-white/[0.08] bg-brand-elevated p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h4 className="text-base font-semibold text-white">
              {isItemEditor ? 'Attach YouTube Video' : 'Set Motivational YouTube URL'}
            </h4>
            {isItemEditor && (
              <p className="text-xs text-brand-text-dim">
                Lesson: <span className="font-mono text-brand-text">{editingYouTube.itemId}</span>
              </p>
            )}
            <div className="space-y-2">
              <input
                type="url"
                value={tempYouTubeUrl}
                onChange={(e) => handleYouTubeUrlChange(e.target.value)}
                placeholder={isItemEditor ? 'https://www.youtube.com/watch?v=...' : 'https://www.youtube.com/watch?v=... or playlist URL'}
                className="w-full px-3.5 py-2.5 bg-black/40 border border-white/[0.08] rounded-xl text-sm text-brand-text placeholder-brand-text-dim focus:outline-none focus:ring-2 focus:ring-brand-accent/40"
              />
              <p className="text-[11px] text-brand-text-dim">
                {isItemEditor
                  ? 'Single YouTube video URL only (playlists not supported). Leave empty to remove the video link.'
                  : 'Video or playlist URL used as motivation during Audio mode practice.'}
              </p>
              {youTubeValidation && !youTubeValidation.isValid && (
                <p className="text-brand-error text-xs">{youTubeValidation.error}</p>
              )}
              {youTubeValidation && youTubeValidation.isValid && (
                <p className="text-brand-success text-xs">
                  ✓ Valid YouTube {isItemEditor ? 'video' : 'video/playlist'} URL
                </p>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                onClick={closeYouTubeEditor}
                className="px-4 py-2 rounded-full bg-white/[0.06] border border-white/[0.08] hover:bg-white/[0.11] text-sm text-white transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveYouTubeUrl}
                disabled={Boolean(tempYouTubeUrl.trim()) && Boolean(youTubeValidation && !youTubeValidation.isValid)}
                className="px-4 py-2 bg-white hover:bg-neutral-200 text-black font-semibold rounded-full text-sm transition-colors disabled:bg-white/10 disabled:text-white/35 disabled:cursor-not-allowed"
              >
                Save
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
