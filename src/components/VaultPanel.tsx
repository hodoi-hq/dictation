import React, { useState, useCallback, useEffect } from 'react';
import { VaultMetadata, VaultItem, VaultItemStatus, PracticeSet } from '../types';
import { VaultService, type VaultHandle } from '../services/vaultService';
import { validateYouTubeUrl } from '../services/youtubeService';
import { isTauri } from '../services/runtime';
import YoutubeImportModal from './YoutubeImportModal';
import CatHeatmap from './CatHeatmap';
import type { YoutubeImportResult } from '../services/youtubeImportService';
import {
  CheckCircleIcon,
  ClockIcon,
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
  MusicalNoteIcon
} from './icons';

interface VaultPanelProps {
  metadata: VaultMetadata;
  vaultHandle: VaultHandle;
  onStartPractice: (practiceSet: PracticeSet, mediaUrl: string | null, item: VaultItem) => void;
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

  const handleStartPracticeItem = useCallback(async (item: VaultItem) => {
    try {
      setLoadingItem(item.id);
      const audioUrl = item.audio_file
        ? await VaultService.getFileUrl(vaultHandle, item.audio_file)
        : null;
      const { items: srtItems, language } = await VaultService.parseSrtFile(vaultHandle, item.subtitle_file);
      const practiceSet: PracticeSet = {
        name: `${metadata.folder_display_name} - ${item.id}`,
        items: srtItems,
        language
      };
      onStartPractice(practiceSet, audioUrl, item);
    } catch (error) {
      console.error('Error starting practice:', error);
      alert(`Failed to start practice: ${error instanceof Error ? error.message : 'Unknown error'}`);
    } finally {
      setLoadingItem(null);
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

  const getStatusIcon = (status: VaultItemStatus) => {
    switch (status) {
      case 'completed':
        return <CheckCircleIcon className="w-4 h-4 text-brand-success shrink-0" />;
      case 'practicing':
        return <ClockIcon className="w-4 h-4 text-brand-warning shrink-0" />;
      default:
        return <ClockIcon className="w-4 h-4 text-brand-text-dim shrink-0" />;
    }
  };

  const getTrendIcon = (trend: string) => {
    switch (trend) {
      case 'improving':
        return <TrendingUpIcon className="w-4 h-4 text-brand-success shrink-0" />;
      case 'declining':
        return <TrendingDownIcon className="w-4 h-4 text-brand-error shrink-0" />;
      case 'stable':
        return <MinusIcon className="w-4 h-4 text-brand-warning shrink-0" />;
      default:
        return null;
    }
  };

  const formatDate = (dateString: string | null) => {
    if (!dateString) return 'Never';
    return new Date(dateString).toLocaleDateString();
  };

  const formatTime = (seconds: number) => {
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = Math.floor(seconds % 60);
    return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`;
  };

  const query = searchQuery.trim().toLowerCase();
  const filteredItems = metadata.items.filter(item => {
    if (filter !== 'all' && item.status !== filter) return false;
    if (!query) return true;
    return [item.title || '', item.id, item.audio_file || '', item.subtitle_file]
      .some(value => value.toLowerCase().includes(query));
  });

  const stats = {
    total: metadata.items.length,
    completed: metadata.items.filter(item => item.status === 'completed').length,
    pending: metadata.items.filter(item => item.status === 'pending').length
  };
  const completionRate = stats.total > 0 ? (stats.completed / stats.total) * 100 : 0;
  const isItemEditor = editingYouTube?.type === 'item';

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
      <span className={`rounded-full border px-1.5 py-0.5 font-medium tabular-nums ${colorClass}`}>
        {label} {value > 0 ? '+' : ''}{rounded}{suffix}
      </span>
    );
  };

  return (
    <div className="space-y-5">
      <div className="sticky top-0 z-20 -mt-5 -mx-4 sm:-mx-6 lg:-mx-8 mb-5 border-b border-white/10 bg-brand-primary/95 backdrop-blur px-4 sm:px-6 lg:px-8 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            {editingDisplayName ? (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="text-base font-semibold text-white bg-brand-secondary border border-white/15 rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-brand-accent"
                  autoFocus
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSaveDisplayName();
                    if (e.key === 'Escape') handleCancelEdit();
                  }}
                />
                <button
                  onClick={handleSaveDisplayName}
                  className="px-3 py-1.5 bg-brand-accent text-brand-primary font-semibold rounded-lg text-xs"
                >
                  Save
                </button>
                <button
                  onClick={handleCancelEdit}
                  className="px-3 py-1.5 bg-brand-elevated border border-white/10 rounded-lg text-xs text-white"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <>
                <h1 className="text-base sm:text-lg font-semibold text-white truncate">{metadata.folder_display_name}</h1>
                <button
                  onClick={() => setEditingDisplayName(true)}
                  className="p-1 hover:bg-white/5 rounded-md transition-colors shrink-0"
                  title="Edit vault name"
                >
                  <PencilIcon className="w-4 h-4 text-brand-text-dim hover:text-white" />
                </button>
                <span
                  className="hidden md:inline-flex max-w-[320px] truncate rounded-md border border-white/10 bg-white/[0.03] px-2 py-0.5 text-[11px] text-brand-text-dim font-mono"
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
              className="flex items-center gap-1.5 px-3.5 py-2 bg-brand-accent text-brand-primary text-sm font-semibold rounded-lg hover:bg-sky-300 disabled:bg-slate-700 disabled:text-slate-400 disabled:cursor-not-allowed transition-colors"
            >
              <PlusIcon className="w-4 h-4" />
              Import YouTube
            </button>
            <button
              onClick={handleRescan}
              disabled={rescanLoading}
              className="flex items-center gap-1.5 px-3 py-2 bg-brand-secondary border border-white/10 hover:border-brand-accent/40 rounded-lg font-medium text-sm text-white disabled:opacity-60 transition-colors"
            >
              {rescanLoading ? <SpinnerIcon className="w-4 h-4" /> : null}
              {rescanLoading ? 'Rescanning...' : 'Rescan'}
            </button>
            <button
              onClick={() => handleStartEditYouTube({ type: 'default' })}
              className="relative flex items-center gap-1.5 px-3 py-2 bg-brand-secondary border border-white/10 hover:border-brand-accent/40 rounded-lg text-sm text-brand-text-dim hover:text-white transition-colors"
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
              className="lg:hidden px-3 py-2 bg-brand-secondary border border-white/10 hover:border-white/20 rounded-lg text-sm text-brand-text-dim hover:text-white transition-colors"
            >
              All Vaults
            </button>
          </div>
        </div>
        {actionError && (
          <div className="mt-3 p-2.5 bg-rose-950/40 border border-rose-500/40 rounded-lg text-xs text-rose-200">
            {actionError}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 mb-5">
        <section className="xl:col-span-5 rounded-xl border border-white/10 bg-brand-secondary p-4 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-2 gap-3">
            <div className="rounded-lg border border-white/5 bg-brand-primary/60 p-3">
              <div className="text-[11px] uppercase tracking-wider text-brand-text-dim">Total</div>
              <div className="text-2xl font-bold text-white tabular-nums">{stats.total}</div>
            </div>
            <div className="rounded-lg border border-white/5 bg-brand-primary/60 p-3">
              <div className="text-[11px] uppercase tracking-wider text-brand-text-dim">Completed</div>
              <div className="text-2xl font-bold text-brand-success tabular-nums">{stats.completed}</div>
            </div>
            <div className="rounded-lg border border-white/5 bg-brand-primary/60 p-3">
              <div className="text-[11px] uppercase tracking-wider text-brand-text-dim">Pending</div>
              <div className="text-2xl font-bold text-brand-warning tabular-nums">{stats.pending}</div>
            </div>
            <div className="rounded-lg border border-white/5 bg-brand-primary/60 p-3">
              <div className="text-[11px] uppercase tracking-wider text-brand-text-dim">Progress</div>
              <div className="text-2xl font-bold text-brand-accent tabular-nums">{completionRate.toFixed(1)}%</div>
            </div>
          </div>
          <div>
            <div className="w-full bg-brand-primary rounded-full h-2 overflow-hidden">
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

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <div className="flex gap-1 bg-brand-secondary border border-white/10 p-1 rounded-lg w-fit">
          {[
            { key: 'all', label: 'All', count: stats.total },
            { key: 'pending', label: 'Pending', count: stats.pending },
            { key: 'completed', label: 'Completed', count: stats.completed }
          ].map((tab) => (
            <button
              key={tab.key}
              onClick={() => setFilter(tab.key as any)}
              className={`px-3 py-1.5 rounded-md font-semibold text-xs transition-colors ${
                filter === tab.key
                  ? 'bg-brand-accent text-brand-primary'
                  : 'text-brand-text-dim hover:text-white hover:bg-white/5'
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
          className="w-full sm:w-64 px-3 py-2 bg-brand-secondary border border-white/10 rounded-lg text-sm text-brand-text placeholder-brand-text-dim focus:outline-none focus:ring-2 focus:ring-brand-accent/40 focus:border-brand-accent/50"
        />
      </div>

      {metadata.items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/15 bg-brand-secondary/50 p-10 text-center space-y-4">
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
              className="flex items-center gap-2 px-4 py-2 bg-brand-accent text-brand-primary font-semibold text-sm rounded-lg hover:bg-sky-300 disabled:bg-slate-700 disabled:text-slate-400 disabled:cursor-not-allowed transition-colors"
            >
              <PlusIcon className="w-4 h-4" />
              Import YouTube
            </button>
            <button
              onClick={handleRescan}
              disabled={rescanLoading}
              className="px-4 py-2 bg-brand-secondary border border-white/10 hover:border-brand-accent/40 rounded-lg font-medium text-sm text-white disabled:opacity-60"
            >
              {rescanLoading ? 'Rescanning...' : 'Rescan'}
            </button>
          </div>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-xl border border-white/10 bg-brand-secondary/50 p-10 text-center text-brand-text-dim">
          <ChartBarIcon className="w-10 h-10 mx-auto mb-3 opacity-40" />
          <p className="text-sm">No items match your filter or search.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-4">
          {filteredItems.map((item) => {
            const latest = item.progress.latest;
            const delta = item.progress.delta_vs_previous;
            const title = item.title || item.id;
            const statusLabel = item.status === 'completed' ? 'Completed' : 'Pending';
            const statusBadgeClass = item.status === 'completed'
              ? 'bg-brand-success/15 text-brand-success border-brand-success/30'
              : 'bg-slate-900/70 text-brand-text-dim border-white/10';
            return (
              <div
                key={item.id}
                className={`rounded-xl border overflow-hidden flex flex-col transition-colors ${
                  highlightedItemId === item.id
                    ? 'border-brand-accent ring-2 ring-brand-accent/30 bg-brand-secondary'
                    : 'border-white/10 bg-brand-secondary hover:border-white/20'
                }`}
              >
                {item.youtube_video_id ? (
                  <div className="relative aspect-video bg-black group">
                    <img
                      src={`https://i.ytimg.com/vi/${item.youtube_video_id}/hqdefault.jpg`}
                      alt=""
                      className="absolute inset-0 h-full w-full object-cover"
                      loading="lazy"
                    />
                    <button
                      onClick={() => handleStartPracticeItem(item)}
                      disabled={loadingItem === item.id}
                      className="group absolute inset-0 flex items-center justify-center bg-linear-to-t from-black/80 via-black/20 to-black/50 disabled:cursor-wait"
                      aria-label={`Start practice: ${title}`}
                    >
                      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white/90 text-brand-primary shadow-lg transition-transform group-hover:scale-110">
                        {loadingItem === item.id ? (
                          <SpinnerIcon className="w-5 h-5" />
                        ) : (
                          <PlayIcon className="w-5 h-5 ml-0.5" />
                        )}
                      </span>
                    </button>
                    <span className={`pointer-events-none absolute top-2.5 left-2.5 inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass}`}>
                      {statusLabel}
                    </span>
                    <span className="pointer-events-none absolute top-2.5 right-2.5 inline-flex items-center rounded-full border border-rose-400/30 bg-rose-500/20 px-2 py-0.5 text-[10px] font-semibold text-rose-100 backdrop-blur-sm">
                      YouTube
                    </span>
                  </div>
                ) : (
                  <div className="relative h-28 overflow-hidden bg-linear-to-br from-slate-800 via-slate-900 to-black">
                    <div className="absolute inset-0 flex items-center justify-center opacity-15">
                      <MusicalNoteIcon className="w-16 h-16 text-brand-accent" />
                    </div>
                    <div className="absolute inset-0 bg-linear-to-t from-black/70 via-transparent to-black/30" />
                    <span className={`pointer-events-none absolute top-2.5 left-2.5 inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass}`}>
                      {statusLabel}
                    </span>
                    <span className="pointer-events-none absolute bottom-2.5 left-2.5 inline-flex items-center rounded-full border border-brand-accent/30 bg-brand-accent/10 px-2 py-0.5 text-[10px] font-semibold text-brand-accent backdrop-blur-sm">
                      Offline Audio
                    </span>
                    <button
                      onClick={() => handleStartEditYouTube({ type: 'item', itemId: item.id })}
                      className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded-full border border-white/15 bg-black/50 px-2.5 py-1 text-[10px] font-semibold text-white backdrop-blur-sm hover:border-brand-accent/50 hover:text-brand-accent transition-colors"
                      title="Attach YouTube video link"
                    >
                      <LinkIcon className="w-3 h-3" />
                      Attach video
                    </button>
                  </div>
                )}

                <div className="p-4 flex flex-col gap-3 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      {getStatusIcon(item.status)}
                      <h3 className="text-sm font-semibold text-white line-clamp-2" title={title}>{title}</h3>
                    </div>
                    {getTrendIcon(item.progress.trend)}
                  </div>

                  <div className="text-[11px] text-brand-text-dim space-y-0.5">
                    {item.youtube_video_id ? (
                      <>
                        <div className="truncate" title={item.subtitle_file}>Subtitles: {item.subtitle_file}</div>
                        {item.audio_file && (
                          <div className="truncate" title={item.audio_file}>Offline audio available</div>
                        )}
                      </>
                    ) : (
                      <>
                        <div className="truncate" title={item.audio_file || undefined}>Audio: {item.audio_file || 'None'}</div>
                        <div className="truncate" title={item.subtitle_file}>Subtitle: {item.subtitle_file}</div>
                      </>
                    )}
                  </div>

                  {latest ? (
                    <div className="space-y-2">
                      <div className="grid grid-cols-3 gap-2">
                        <div className="rounded-lg bg-brand-primary/60 border border-white/5 p-2">
                          <div className="text-[10px] uppercase tracking-wider text-brand-text-dim">Accuracy</div>
                          <div className="text-sm font-semibold text-white tabular-nums">{latest.accuracy_pct.toFixed(1)}%</div>
                        </div>
                        <div className="rounded-lg bg-brand-primary/60 border border-white/5 p-2">
                          <div className="text-[10px] uppercase tracking-wider text-brand-text-dim">WPM</div>
                          <div className="text-sm font-semibold text-white tabular-nums">{latest.wpm.toFixed(0)}</div>
                        </div>
                        <div className="rounded-lg bg-brand-primary/60 border border-white/5 p-2">
                          <div className="text-[10px] uppercase tracking-wider text-brand-text-dim">Time</div>
                          <div className="text-sm font-semibold text-white tabular-nums">{formatTime(latest.time_sec)}</div>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                        {delta && (
                          <>
                            {renderDeltaChip('Accuracy', delta.accuracy_pct, '%', true)}
                            {renderDeltaChip('Time', delta.time_sec, 's', false)}
                            {renderDeltaChip('WPM', delta.wpm, '', true)}
                          </>
                        )}
                        <span className="ml-auto text-brand-text-dim">Last: {formatDate(item.last_practiced)}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="text-xs text-brand-text-dim">Never practiced</div>
                  )}

                  <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                    {item.youtube_video_id && (
                      <button
                        onClick={() => handleStartEditYouTube({ type: 'item', itemId: item.id })}
                        className="inline-flex items-center gap-1 rounded-md border border-white/10 px-2 py-1 text-[11px] text-brand-text-dim hover:text-brand-accent hover:border-brand-accent/40 transition-colors"
                        title="Edit YouTube video link"
                      >
                        <LinkIcon className="w-3 h-3" />
                        Edit video
                      </button>
                    )}
                    <button
                      onClick={() => handleStartPracticeItem(item)}
                      disabled={loadingItem === item.id}
                      className="ml-auto flex items-center gap-1.5 px-3 py-1.5 bg-brand-accent text-brand-primary font-semibold text-xs rounded-lg hover:bg-sky-300 disabled:bg-slate-700 disabled:text-slate-400 disabled:cursor-not-allowed transition-colors"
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

      {editingYouTube && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
          onClick={closeYouTubeEditor}
        >
          <div
            className="w-full max-w-md rounded-xl border border-white/10 bg-brand-elevated p-5 shadow-2xl space-y-4"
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
                className="w-full px-3 py-2 bg-brand-primary border border-white/10 rounded-lg text-sm text-brand-text placeholder-brand-text-dim focus:outline-none focus:ring-2 focus:ring-brand-accent/50"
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
                className="px-4 py-2 bg-brand-secondary border border-white/10 hover:border-white/20 rounded-lg text-sm text-white transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveYouTubeUrl}
                disabled={Boolean(tempYouTubeUrl.trim()) && Boolean(youTubeValidation && !youTubeValidation.isValid)}
                className="px-4 py-2 bg-brand-accent hover:bg-sky-300 text-brand-primary font-semibold rounded-lg text-sm transition-colors disabled:bg-slate-700 disabled:text-slate-400 disabled:cursor-not-allowed"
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
