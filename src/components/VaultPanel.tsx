import React, { useState, useCallback, useEffect } from 'react';
import { VaultMetadata, VaultItem, VaultItemStatus, PracticeSet } from '../types';
import { VaultService, type VaultHandle } from '../services/vaultService';
import { validateYouTubeUrl } from '../services/youtubeService';
import { isTauri } from '../services/runtime';
import YoutubeImportModal from './YoutubeImportModal';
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
  ExclamationTriangleIcon,
  SpinnerIcon,
  LinkIcon,
  XMarkIcon,
  PlusIcon,
  FolderOpenIcon
} from './icons';

interface VaultPanelProps {
  metadata: VaultMetadata;
  vaultHandle: VaultHandle;
  onStartPractice: (practiceSet: PracticeSet, mediaUrl: string, item: VaultItem) => void;
  onBackToVaultSelector: () => void; // Will go back to vault library now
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

  useEffect(() => {
    setDisplayName(metadata.folder_display_name);
    setEditingDisplayName(false);
  }, [metadata.folder_path, metadata.folder_display_name]);
  const [loadingItem, setLoadingItem] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'pending' | 'completed'>('all');
  const [showImportModal, setShowImportModal] = useState(false);
  const [highlightedItemId, setHighlightedItemId] = useState<string | null>(null);
  const [rescanLoading, setRescanLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // YouTube URL management state
  const [editingYouTube, setEditingYouTube] = useState<{type: 'default' | 'item', itemId?: string} | null>(null);
  const [tempYouTubeUrl, setTempYouTubeUrl] = useState('');
  const [youTubeValidation, setYouTubeValidation] = useState<{isValid: boolean, error?: string} | null>(null);

  const canImportFromYouTube = isTauri() && vaultHandle.kind === 'tauri';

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
    const updatedMetadata = await VaultService.rescanVault(vaultHandle, metadata);
    onUpdateMetadata(updatedMetadata);
    setHighlightedItemId(result.id);
  }, [vaultHandle, metadata, onUpdateMetadata]);

  const handleSaveDisplayName = useCallback(() => {
    const updatedMetadata = {
      ...metadata,
      folder_display_name: displayName,
      updated_at: new Date().toISOString()
    };
    onUpdateMetadata(updatedMetadata);
    VaultService.saveVaultMetadata(vaultHandle, updatedMetadata);
    setEditingDisplayName(false);
  }, [metadata, displayName, vaultHandle, onUpdateMetadata]);

  const handleCancelEdit = useCallback(() => {
    setDisplayName(metadata.folder_display_name);
    setEditingDisplayName(false);
  }, [metadata.folder_display_name]);

  const handleStartPracticeItem = useCallback(async (item: VaultItem) => {
    try {
      setLoadingItem(item.id);

      // Get audio file URL
      const audioUrl = await VaultService.getFileUrl(vaultHandle, item.audio_file);

      // Parse SRT file to get practice items and detect language
      const { items: srtItems, language } = await VaultService.parseSrtFile(vaultHandle, item.subtitle_file);

      // Convert to PracticeSet format
      const practiceSet: PracticeSet = {
        name: `${metadata.folder_display_name} - ${item.id}`,
        items: srtItems,
        language: language
      };

      onStartPractice(practiceSet, audioUrl, item);
    } catch (error) {
      console.error('Error starting practice:', error);
      alert(`Failed to start practice: ${error instanceof Error ? error.message : 'Unknown error'}`);
    } finally {
      setLoadingItem(null);
    }
  }, [vaultHandle, metadata.folder_display_name, onStartPractice]);

  // YouTube URL management functions
  const handleStartEditYouTube = useCallback(() => {
    const currentUrl = metadata.motivational_youtube_url || '';
    
    setTempYouTubeUrl(currentUrl);
    setEditingYouTube({type: 'default'});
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

  const handleSaveYouTubeUrl = useCallback(async () => {
    if (!editingYouTube) return;
    
    const finalUrl = tempYouTubeUrl.trim() || undefined;
    
    // Validate if URL is provided
    if (finalUrl && youTubeValidation && !youTubeValidation.isValid) {
      return; // Don't save invalid URLs
    }

    const updatedMetadata: VaultMetadata = {
      ...metadata,
      motivational_youtube_url: finalUrl,
      updated_at: new Date().toISOString()
    };
    
    try {
      await VaultService.saveVaultMetadata(vaultHandle, updatedMetadata);
      onUpdateMetadata(updatedMetadata);
      setEditingYouTube(null);
      setTempYouTubeUrl('');
      setYouTubeValidation(null);
    } catch (error) {
      console.error('Error saving YouTube URL:', error);
      alert('Failed to save YouTube URL');
    }
  }, [editingYouTube, tempYouTubeUrl, youTubeValidation, metadata, vaultHandle, onUpdateMetadata]);

  const handleCancelEditYouTube = useCallback(() => {
    setEditingYouTube(null);
    setTempYouTubeUrl('');
    setYouTubeValidation(null);
  }, []);

  const getStatusIcon = (status: VaultItemStatus) => {
    switch (status) {
      case 'completed':
        return <CheckCircleIcon className="w-5 h-5 text-green-400" />;
      case 'practicing':
        return <ClockIcon className="w-5 h-5 text-yellow-400" />;
      default:
        return <ClockIcon className="w-5 h-5 text-gray-400" />;
    }
  };

  const getTrendIcon = (trend: string) => {
    switch (trend) {
      case 'improving':
        return <TrendingUpIcon className="w-4 h-4 text-green-400" />;
      case 'declining':
        return <TrendingDownIcon className="w-4 h-4 text-red-400" />;
      case 'stable':
        return <MinusIcon className="w-4 h-4 text-yellow-400" />;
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

  const filteredItems = metadata.items.filter(item => {
    if (filter === 'all') return true;
    return item.status === filter;
  });

  const stats = {
    total: metadata.items.length,
    completed: metadata.items.filter(item => item.status === 'completed').length,
    pending: metadata.items.filter(item => item.status === 'pending').length,
    practiced: metadata.items.filter(item => item.last_practiced !== null).length
  };

  const completionRate = stats.total > 0 ? (stats.completed / stats.total) * 100 : 0;

  return (
    <div className="max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div className="text-center flex-1">
          {editingDisplayName ? (
            <div className="flex items-center justify-center gap-2">
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="text-2xl font-bold text-white bg-brand-primary border border-gray-600 rounded-md px-3 py-1 text-center focus:outline-none focus:ring-2 focus:ring-brand-accent"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSaveDisplayName();
                  if (e.key === 'Escape') handleCancelEdit();
                }}
              />
              <button
                onClick={handleSaveDisplayName}
                className="px-3 py-1 bg-green-600 hover:bg-green-500 rounded text-white text-sm"
              >
                Save
              </button>
              <button
                onClick={handleCancelEdit}
                className="px-3 py-1 bg-gray-600 hover:bg-gray-500 rounded text-white text-sm"
              >
                Cancel
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-center gap-2">
              <h1 className="text-3xl font-bold text-white">{metadata.folder_display_name}</h1>
              <button
                onClick={() => setEditingDisplayName(true)}
                className="p-1 hover:bg-brand-primary rounded transition-colors"
                title="Edit vault name"
              >
                <PencilIcon className="w-5 h-5 text-brand-text-dim hover:text-white" />
              </button>
            </div>
          )}
          <p className="text-brand-text-dim mt-1">
            {metadata.folder_path} • Created {formatDate(metadata.created_at)}
          </p>
        </div>
      </div>

      {/* Action Bar */}
      <div className="flex flex-wrap items-center justify-center gap-3 mb-4">
        <button
          onClick={() => setShowImportModal(true)}
          disabled={!canImportFromYouTube}
          title={canImportFromYouTube ? undefined : 'YouTube import is available in the desktop app'}
          className="flex items-center gap-2 px-5 py-2.5 bg-linear-to-r from-brand-accent to-sky-400 text-brand-primary font-bold rounded-md hover:from-sky-400 hover:to-brand-accent disabled:from-gray-600 disabled:to-gray-600 disabled:text-gray-400 disabled:cursor-not-allowed transition-all"
        >
          <PlusIcon className="w-4 h-4" />
          Import YouTube
        </button>
        <button
          onClick={handleRescan}
          disabled={rescanLoading}
          className="flex items-center gap-2 px-4 py-2.5 bg-brand-secondary border border-gray-600 hover:border-brand-accent rounded-md font-semibold text-sm text-white disabled:opacity-60 transition-colors"
        >
          {rescanLoading ? <SpinnerIcon className="w-4 h-4" /> : null}
          {rescanLoading ? 'Rescanning...' : 'Rescan Folder'}
        </button>
        <button
          onClick={onBackToVaultSelector}
          className="px-4 py-2.5 bg-gray-600 hover:bg-gray-500 rounded-md font-semibold transition-colors text-sm text-white"
        >
          Switch Vault
        </button>
      </div>
      {actionError && (
        <div className="mb-4 p-3 bg-red-900/50 border border-red-500 rounded-md text-sm text-red-200">
          {actionError}
        </div>
      )}

      {/* Statistics */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <div className="bg-brand-secondary p-4 rounded-lg text-center">
          <div className="text-3xl font-bold text-brand-accent">{stats.total}</div>
          <div className="text-sm text-brand-text-dim">Total Items</div>
        </div>
        <div className="bg-brand-secondary p-4 rounded-lg text-center">
          <div className="text-3xl font-bold text-green-400">{stats.completed}</div>
          <div className="text-sm text-brand-text-dim">Completed</div>
        </div>
        <div className="bg-brand-secondary p-4 rounded-lg text-center">
          <div className="text-3xl font-bold text-yellow-400">{stats.pending}</div>
          <div className="text-sm text-brand-text-dim">Pending</div>
        </div>
        <div className="bg-brand-secondary p-4 rounded-lg text-center">
          <div className="text-3xl font-bold text-brand-accent">{completionRate.toFixed(1)}%</div>
          <div className="text-sm text-brand-text-dim">Progress</div>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="mb-6">
        <div className="w-full bg-brand-primary rounded-full h-3">
          <div 
            className="bg-linear-to-r from-green-500 to-green-400 h-3 rounded-full transition-all duration-500 ease-out" 
            style={{width: `${completionRate}%`}}
          />
        </div>
        <div className="flex justify-between text-xs text-brand-text-dim mt-1">
          <span>0%</span>
          <span>{completionRate.toFixed(1)}% Complete</span>
          <span>100%</span>
        </div>
      </div>

      {/* YouTube Configuration Section */}
      <div className="mb-6 bg-brand-secondary p-4 rounded-lg">
        <h3 className="text-lg font-semibold text-white mb-3 flex items-center gap-2">
          <LinkIcon className="w-5 h-5" />
          Motivational YouTube Video/Playlist
        </h3>
        
        {/* YouTube URL */}
        <div className="mb-4">
          <div className="flex items-center justify-between mb-2">
            <label className="text-sm font-medium text-brand-text-dim">
              YouTube video or playlist for motivation during practice:
            </label>
            <button
              onClick={handleStartEditYouTube}
              className="flex items-center gap-1 px-2 py-1 text-xs bg-brand-primary hover:bg-brand-accent hover:text-brand-primary rounded transition-colors"
            >
              <PencilIcon className="w-3 h-3" />
              {metadata.motivational_youtube_url ? 'Edit' : 'Add'}
            </button>
          </div>
          
          {metadata.motivational_youtube_url ? (
            <div className="flex items-center gap-2 p-2 bg-brand-primary rounded border">
              <LinkIcon className="w-4 h-4 text-green-400 shrink-0" />
              <span className="text-sm text-brand-text truncate flex-1" title={metadata.motivational_youtube_url}>
                {metadata.motivational_youtube_url}
              </span>
            </div>
          ) : (
            <div className="p-2 bg-brand-primary rounded border border-dashed border-gray-600 text-center">
              <span className="text-sm text-brand-text-dim">No motivational YouTube URL set</span>
            </div>
          )}
        </div>

        {/* YouTube URL Editor Modal */}
        {editingYouTube && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
            <div className="bg-brand-secondary p-6 rounded-lg shadow-xl max-w-md w-full mx-4">
              <h4 className="text-lg font-semibold text-white mb-4">
                Set Motivational YouTube URL
              </h4>
              
              <div className="space-y-3">
                <input
                  type="url"
                  value={tempYouTubeUrl}
                  onChange={(e) => handleYouTubeUrlChange(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=... or playlist URL"
                  className="w-full px-3 py-2 bg-brand-primary border border-gray-600 rounded-md text-brand-text placeholder-brand-text-dim focus:outline-none focus:ring-2 focus:ring-brand-accent"
                />
                
                {youTubeValidation && !youTubeValidation.isValid && (
                  <p className="text-red-400 text-sm">{youTubeValidation.error}</p>
                )}
                
                {youTubeValidation && youTubeValidation.isValid && (
                  <p className="text-green-400 text-sm">✓ Valid YouTube video/playlist URL</p>
                )}
                
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    onClick={handleCancelEditYouTube}
                    className="px-4 py-2 bg-gray-600 hover:bg-gray-500 rounded-md text-sm transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleSaveYouTubeUrl}
                    disabled={tempYouTubeUrl.trim() && youTubeValidation && !youTubeValidation.isValid}
                    className="px-4 py-2 bg-brand-accent hover:bg-sky-400 text-brand-primary font-semibold rounded-md text-sm transition-colors disabled:bg-gray-600 disabled:text-gray-400 disabled:cursor-not-allowed"
                  >
                    Save
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Filter Tabs */}
      <div className="flex gap-1 mb-6 bg-brand-primary p-1 rounded-lg w-fit">
        {[
          { key: 'all', label: 'All', count: stats.total },
          { key: 'pending', label: 'Pending', count: stats.pending },
          { key: 'completed', label: 'Completed', count: stats.completed }
        ].map((tab) => (
          <button
            key={tab.key}
            onClick={() => setFilter(tab.key as any)}
            className={`px-4 py-2 rounded-md font-semibold text-sm transition-colors ${
              filter === tab.key
                ? 'bg-brand-accent text-brand-primary'
                : 'text-brand-text-dim hover:text-white hover:bg-brand-secondary'
            }`}
          >
            {tab.label} ({tab.count})
          </button>
        ))}
      </div>

      {/* Practice Items */}
      <div className="space-y-3">
        {metadata.items.length === 0 ? (
          <div className="text-center py-12 px-6 text-brand-text-dim bg-brand-secondary rounded-lg space-y-4">
            <FolderOpenIcon className="w-12 h-12 mx-auto opacity-50" />
            <div>
              <p className="text-lg font-semibold text-white">This vault is empty</p>
              <p className="text-sm mt-1">
                Import a video from YouTube, or drop .mp3/.m4a audio files and matching .srt subtitles into the vault folder, then click Rescan Folder.
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-3">
              <button
                onClick={() => setShowImportModal(true)}
                disabled={!canImportFromYouTube}
                title={canImportFromYouTube ? undefined : 'YouTube import is available in the desktop app'}
                className="flex items-center gap-2 px-4 py-2 bg-brand-accent text-brand-primary font-bold rounded-md hover:bg-sky-400 disabled:bg-gray-600 disabled:text-gray-400 disabled:cursor-not-allowed transition-colors"
              >
                <PlusIcon className="w-4 h-4" />
                + Import YouTube
              </button>
              <button
                onClick={handleRescan}
                disabled={rescanLoading}
                className="px-4 py-2 bg-brand-primary border border-gray-600 hover:border-brand-accent rounded-md font-semibold text-sm text-white disabled:opacity-60"
              >
                {rescanLoading ? 'Rescanning...' : 'Rescan Folder'}
              </button>
            </div>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="text-center py-12 text-brand-text-dim">
            <ChartBarIcon className="w-12 h-12 mx-auto mb-4 opacity-50" />
            <p>No items match the selected filter.</p>
          </div>
        ) : (
          filteredItems.map((item) => (
            <div
              key={item.id}
              className={`bg-brand-secondary rounded-lg p-4 transition-colors ${
                highlightedItemId === item.id ? 'ring-2 ring-brand-accent shadow-lg' : 'hover:bg-brand-secondary/80'
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-4 flex-1">
                  {/* Status Icon */}
                  {getStatusIcon(item.status)}
                  
                  {/* Item Info */}
                  <div className="flex-1">
                    <div className="flex items-center gap-3 mb-1">
                      <h3 className="text-lg font-semibold text-white">{item.id}</h3>
                      {getTrendIcon(item.progress.trend)}
                    </div>
                    <div className="flex items-center gap-4 text-sm text-brand-text-dim">
                      <span>Audio: {item.audio_file}</span>
                      <span>•</span>
                      <span>Subtitle: {item.subtitle_file}</span>
                    </div>
                  </div>

                  {/* Progress Info */}
                  {item.progress.latest && (
                    <div className="text-right text-sm">
                      <div className="text-white font-semibold">
                        {item.progress.latest.accuracy_pct.toFixed(1)}% accuracy
                      </div>
                      <div className="text-brand-text-dim">
                        {formatTime(item.progress.latest.time_sec)} • {item.progress.latest.wpm.toFixed(0)} WPM
                      </div>
                      <div className="text-brand-text-dim">
                        Last: {formatDate(item.last_practiced)}
                      </div>
                    </div>
                  )}

                  {!item.progress.latest && (
                    <div className="text-right text-sm text-brand-text-dim">
                      <div>Never practiced</div>
                    </div>
                  )}
                </div>

                {/* Action Button */}
                <div className="ml-4">
                  <button
                    onClick={() => handleStartPracticeItem(item)}
                    disabled={loadingItem === item.id}
                    className="flex items-center gap-2 px-4 py-2 bg-linear-to-r from-brand-accent to-sky-400 text-brand-primary font-bold rounded-md hover:from-sky-400 hover:to-brand-accent disabled:from-gray-600 disabled:to-gray-600 disabled:cursor-not-allowed transition-all transform hover:scale-105 disabled:hover:scale-100"
                  >
                    {loadingItem === item.id ? (
                      <>
                        <SpinnerIcon className="w-4 h-4" />
                        Loading...
                      </>
                    ) : (
                      <>
                        <PlayIcon className="w-4 h-4" />
                        {item.status === 'completed' ? 'Practice Again' : 'Start Practice'}
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Progress Details */}
              {item.progress.latest && item.progress.previous && item.progress.delta_vs_previous && (
                <div className="mt-3 pt-3 border-t border-brand-primary/50">
                  <div className="grid grid-cols-2 md:grid-cols-5 gap-4 text-xs">
                    <div className="text-center">
                      <div className="text-brand-text-dim">Accuracy Δ</div>
                      <div className={`font-semibold ${
                        item.progress.delta_vs_previous.accuracy_pct > 0 ? 'text-green-400' : 
                        item.progress.delta_vs_previous.accuracy_pct < 0 ? 'text-red-400' : 'text-gray-400'
                      }`}>
                        {item.progress.delta_vs_previous.accuracy_pct > 0 ? '+' : ''}
                        {item.progress.delta_vs_previous.accuracy_pct.toFixed(1)}%
                      </div>
                    </div>
                    <div className="text-center">
                      <div className="text-brand-text-dim">Time Δ</div>
                      <div className={`font-semibold ${
                        item.progress.delta_vs_previous.time_sec < 0 ? 'text-green-400' : 
                        item.progress.delta_vs_previous.time_sec > 0 ? 'text-red-400' : 'text-gray-400'
                      }`}>
                        {item.progress.delta_vs_previous.time_sec > 0 ? '+' : ''}
                        {item.progress.delta_vs_previous.time_sec.toFixed(0)}s
                      </div>
                    </div>
                    <div className="text-center">
                      <div className="text-brand-text-dim">WPM Δ</div>
                      <div className={`font-semibold ${
                        item.progress.delta_vs_previous.wpm > 0 ? 'text-green-400' : 
                        item.progress.delta_vs_previous.wpm < 0 ? 'text-red-400' : 'text-gray-400'
                      }`}>
                        {item.progress.delta_vs_previous.wpm > 0 ? '+' : ''}
                        {item.progress.delta_vs_previous.wpm.toFixed(0)}
                      </div>
                    </div>
                    <div className="text-center">
                      <div className="text-brand-text-dim">Hints Δ</div>
                      <div className={`font-semibold ${
                        item.progress.delta_vs_previous.hints_used < 0 ? 'text-green-400' : 
                        item.progress.delta_vs_previous.hints_used > 0 ? 'text-red-400' : 'text-gray-400'
                      }`}>
                        {item.progress.delta_vs_previous.hints_used > 0 ? '+' : ''}
                        {item.progress.delta_vs_previous.hints_used}
                      </div>
                    </div>
                    <div className="text-center">
                      <div className="text-brand-text-dim">Trend</div>
                      <div className="flex items-center justify-center gap-1">
                        {getTrendIcon(item.progress.trend)}
                        <span className="font-semibold text-white capitalize">
                          {item.progress.trend}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Completion Rules */}
      <div className="mt-8 p-4 bg-brand-secondary/50 rounded-lg">
        <h3 className="text-lg font-semibold text-white mb-2">Completion Rules</h3>
        <p className="text-brand-text-dim">
          Items are marked as <strong>completed</strong> when you achieve at least{' '}
          <strong>{metadata.completion_rules.accuracy_pct_threshold}% accuracy</strong> in your latest attempt.
        </p>
      </div>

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
