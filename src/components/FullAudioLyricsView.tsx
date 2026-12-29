import React, { useEffect, useRef, useCallback, useState } from 'react';
import type { PracticeItem } from '../types';
import { useI18n } from '../i18n';
import {
  ArrowLeftIcon,
  BackwardIcon,
  ForwardIcon,
  PauseIcon,
  PlayIcon,
  SignalIcon,
  SpeakerWaveIcon,
  SpeakerXMarkIcon,
} from './icons';

interface FullAudioLyricsViewProps {
  items: PracticeItem[];
  activeIndex: number;
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  isMuted: boolean;
  volume: number;
  volumeBoost: number;
  playbackSpeed: number;
  title: string;
  vaultName: string;
  mediaMode: 'video' | 'audio';
  canSwitchMedia: boolean;
  mediaNode: React.ReactNode;
  progressFillRef?: React.RefObject<HTMLDivElement | null>;
  onTogglePlayback: () => void;
  onSeek: (time: number) => void;
  onPrevLine: () => void;
  onNextLine: () => void;
  onToggleMute: () => void;
  onVolumeChange: (volume: number) => void;
  onSpeedChange: (speed: number) => void;
  onCycleVolumeBoost: () => void;
  onSwitchMedia: (mode: 'video' | 'audio') => void;
  onReset: () => void;
  onSwitchToDictation: () => void;
  focusMode: boolean;
  onToggleFocusMode: () => void;
}

const formatTime = (seconds: number) => {
  if (isNaN(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60).toString().padStart(2, '0');
  return `${mins}:${secs}`;
};

const FullAudioLyricsView: React.FC<FullAudioLyricsViewProps> = ({
  items,
  activeIndex,
  currentTime,
  duration,
  isPlaying,
  isMuted,
  volume,
  volumeBoost,
  playbackSpeed,
  title,
  vaultName,
  mediaMode,
  canSwitchMedia,
  mediaNode,
  progressFillRef,
  onTogglePlayback,
  onSeek,
  onPrevLine,
  onNextLine,
  onToggleMute,
  onVolumeChange,
  onSpeedChange,
  onCycleVolumeBoost,
  onSwitchMedia,
  onReset,
  onSwitchToDictation,
  focusMode,
  onToggleFocusMode,
}) => {
  const { t } = useI18n();
  const lyricsContainerRef = useRef<HTMLDivElement>(null);
  const activeLineRef = useRef<HTMLButtonElement>(null);
  const lastScrolledIndex = useRef<number>(-1);
  const [autoScroll, setAutoScroll] = useState(true);

  useEffect(() => {
    if (!autoScroll) return;
    if (activeIndex === lastScrolledIndex.current) return;
    const container = lyricsContainerRef.current;
    const activeLine = activeLineRef.current;
    lastScrolledIndex.current = activeIndex;
    if (!container || !activeLine) return;

    const containerRect = container.getBoundingClientRect();
    const lineRect = activeLine.getBoundingClientRect();
    const top = container.scrollTop + lineRect.top - containerRect.top - containerRect.height / 2 + lineRect.height / 2;
    container.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  }, [activeIndex, autoScroll]);

  const handleLineClick = useCallback((timestamp: number) => {
    onSeek(timestamp);
  }, [onSeek]);

  const handleProgressClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (duration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const percentage = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeek(percentage * duration);
  }, [duration, onSeek]);

  const progressPercentage = duration > 0
    ? Math.min(100, Math.max(0, (currentTime / duration) * 100))
    : 0;

  return (
    <div className="flex flex-col gap-3.5 lg:h-full lg:min-h-0 max-w-[1440px] mx-auto w-full lg:overflow-hidden">
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            onClick={onReset}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl glass-card text-xs font-medium text-brand-text-dim hover:text-brand-text transition-colors shrink-0"
          >
            <ArrowLeftIcon className="w-4 h-4" />
            {t('practice.backToVault')}
          </button>
          <h2 className="text-sm sm:text-base font-semibold text-brand-text truncate" title={title}>
            {title}
          </h2>
          <span className="hidden sm:inline-flex shrink-0 items-center rounded-full glass-well px-3 py-1 text-xs font-mono text-brand-text-dim tabular-nums">
            {t('listen.listenOnlyBadge')} • {items.length} {t('listen.lines')} • {formatTime(duration)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {canSwitchMedia && (
            <div className="flex items-center rounded-xl glass-well p-0.5 text-xs">
              <button
                onClick={() => onSwitchMedia('video')}
                className={`px-2.5 py-1 rounded-lg font-semibold transition-all ${
                  mediaMode === 'video' ? 'glass-pill text-brand-text' : 'text-brand-text-dim hover:text-brand-text'
                }`}
              >
                {t('practice.video')}
              </button>
              <button
                onClick={() => onSwitchMedia('audio')}
                className={`px-2.5 py-1 rounded-lg font-semibold transition-all ${
                  mediaMode === 'audio' ? 'glass-pill text-brand-text' : 'text-brand-text-dim hover:text-brand-text'
                }`}
              >
                {t('practice.audio')}
              </button>
            </div>
          )}
          <button
            onClick={() => setAutoScroll(prev => !prev)}
            aria-pressed={autoScroll}
            className={`px-3 py-1.5 rounded-xl text-xs transition-all ${
              autoScroll
                ? 'glass-pill text-brand-text font-semibold'
                : 'glass-card text-brand-text-dim hover:text-brand-text'
            }`}
          >
            {t('listen.autoScroll')}
          </button>
          <button
            onClick={onSwitchToDictation}
            className="px-3 py-1.5 rounded-xl text-xs bg-white text-black font-semibold hover:opacity-90 transition-all"
          >
            {t('listen.switchToDictation')}
          </button>
          <button
            onClick={onToggleFocusMode}
            className={`px-3 py-1.5 rounded-xl text-xs transition-all ${
              focusMode
                ? 'glass-pill text-brand-text font-semibold'
                : 'glass-card text-brand-text-dim hover:text-brand-text'
            }`}
          >
            {focusMode ? t('nav.showSidebar') : t('nav.zenMode')}
          </button>
        </div>
      </div>

      {/* Balanced 5:7 split on desktop; both sides stay fitted inside viewport height */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-5 overflow-hidden">
        <div className="lg:col-span-5 flex flex-col justify-center gap-3.5 min-w-0 lg:min-h-0">
          <div className="glass-card rounded-2xl p-4 space-y-3.5">
            {mediaNode}
            <div className="space-y-1.5 min-w-0 px-0.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-bold text-brand-text truncate" title={title}>{title}</h3>
                  <p className="text-xs text-brand-text-dim truncate mt-0.5">{vaultName}</p>
                </div>
                {items.length > 0 && (
                  <span className="shrink-0 font-dot text-base text-brand-accent tabular-nums">
                    {String(activeIndex >= 0 ? activeIndex + 1 : 1).padStart(2, '0')} / {items.length}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-brand-text-dim font-mono pt-1 border-t border-white/[0.06]">
                {t('listen.shortcutsLine')}
              </p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 min-h-0 flex flex-col rounded-2xl glass-card overflow-hidden">
          <div className="shrink-0 flex items-center justify-between px-4 sm:px-5 py-3 border-b border-white/[0.06]">
            <span className="text-xs font-semibold uppercase tracking-[0.12em] text-brand-text-dim">
              {t('listen.listenOnlyBadge')}
            </span>
            <span className="text-xs font-mono text-brand-text-dim tabular-nums">
              {items.length > 0
                ? t('listen.lineProgress', { current: activeIndex >= 0 ? activeIndex + 1 : 1, total: items.length })
                : t('listen.noLines')}
            </span>
          </div>
          <div
            ref={lyricsContainerRef}
            className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-5 py-4 scroll-smooth max-h-[46vh] lg:max-h-none lyrics-scroll-container space-y-1.5"
          >
            {items.map((item, index) => {
              const isActive = index === activeIndex;
              const isPast = index < activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  ref={isActive ? activeLineRef : null}
                  onClick={() => handleLineClick(item.startTime)}
                  className={`w-full text-left flex items-start gap-3 px-3.5 py-3 rounded-xl transition-all duration-200 group border ${
                    isActive
                      ? 'glass-pill'
                      : 'border-transparent hover:bg-white/[0.06]'
                  }`}
                >
                  <span className={`font-mono text-[11px] tabular-nums shrink-0 mt-1 ${
                    isActive ? 'text-brand-accent font-semibold' : 'text-brand-text-dim/65'
                  }`}>
                    {formatTime(item.startTime)}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className={`block leading-snug transition-all duration-200 ${
                      isActive
                        ? 'text-base sm:text-lg font-semibold text-brand-text'
                        : isPast
                        ? 'text-sm sm:text-base font-medium text-brand-text-dim/65 group-hover:text-brand-text'
                        : 'text-sm sm:text-base font-medium text-brand-text-dim group-hover:text-brand-text'
                    }`}>
                      {item.text}
                    </span>
                    {item.reading && (
                      <span className={`block mt-1 font-mono text-xs transition-opacity duration-200 ${
                        isActive ? 'text-brand-text-dim' : 'text-brand-text-dim/75'
                      }`}>
                        {item.reading}
                      </span>
                    )}
                    {item.translation && (
                      <span className={`block mt-1 text-xs sm:text-sm transition-opacity duration-200 ${
                        isActive ? 'text-brand-accent' : 'text-brand-text-dim/80'
                      }`}>
                        {item.translation}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Smoked Liquid-Glass Hardware Control Dock */}
      <div className="shrink-0 rounded-2xl glass-player px-5 py-3 space-y-2">
        <div className="flex items-center gap-3">
          <span className="text-xs font-mono text-white/70 tabular-nums w-12 text-right">{formatTime(currentTime)}</span>
          <div
            onClick={handleProgressClick}
            className="flex-1 min-w-0 h-1.5 bg-white/15 rounded-full cursor-pointer group"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={duration}
            aria-valuenow={currentTime}
          >
            <div
              ref={progressFillRef}
              className="h-full bg-brand-accent rounded-full relative"
              style={{ width: `${progressPercentage}%` }}
            >
              <div className="absolute right-0 top-1/2 -translate-y-1/2 w-2.5 h-2.5 bg-white rounded-full shadow transition-transform pointer-events-none -mr-1 group-hover:scale-125" />
            </div>
          </div>
          <span className="text-xs font-mono text-white/70 tabular-nums w-12">{formatTime(duration)}</span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              onClick={onToggleMute}
              className="p-1.5 hover:bg-white/10 rounded-full text-white/75 hover:text-white transition-colors"
              aria-label={isMuted || volume === 0 ? t('practice.unmute') : t('practice.mute')}
            >
              {isMuted || volume === 0 ? <SpeakerXMarkIcon className="w-4 h-4" /> : <SpeakerWaveIcon className="w-4 h-4" />}
            </button>
            <input
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={isMuted ? 0 : volume}
              onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
              className="w-20 sm:w-24 h-1 bg-white/20 rounded-full appearance-none cursor-pointer accent-brand-accent"
              aria-label={t('practice.volumeControl')}
            />
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <button
              onClick={onPrevLine}
              className="p-2 rounded-full hover:bg-white/10 text-white/75 hover:text-white transition-colors"
              aria-label={t('listen.prevLine')}
              title={t('listen.prevLine')}
            >
              <BackwardIcon className="w-4 h-4" />
            </button>
            <button
              onClick={onTogglePlayback}
              className="w-10 h-10 flex items-center justify-center bg-brand-accent text-white rounded-full shadow-[0_6px_18px_-4px_rgba(235,84,50,0.75)] hover:scale-105 active:scale-95 transition-transform"
              aria-label={isPlaying ? t('practice.pauseMedia') : t('practice.playMedia')}
            >
              {isPlaying ? <PauseIcon className="w-5 h-5" /> : <PlayIcon className="w-5 h-5 ml-0.5" />}
            </button>
            <button
              onClick={onNextLine}
              className="p-2 rounded-full hover:bg-white/10 text-white/75 hover:text-white transition-colors"
              aria-label={t('listen.nextLine')}
              title={t('listen.nextLine')}
            >
              <ForwardIcon className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={playbackSpeed}
              onChange={(e) => onSpeedChange(parseFloat(e.target.value))}
              className="bg-white/10 text-xs rounded-xl px-2.5 py-1.5 border border-white/15 hover:border-white/30 focus:border-brand-accent focus:outline-none text-white"
              aria-label={t('practice.playbackSpeed')}
            >
              <option value="0.5">0.5x</option>
              <option value="0.75">0.75x</option>
              <option value="1">1x</option>
              <option value="1.25">1.25x</option>
              <option value="1.5">1.5x</option>
              <option value="2">2x</option>
            </select>
            <button
              onClick={onCycleVolumeBoost}
              disabled={mediaMode === 'video'}
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs transition-colors border ${
                mediaMode === 'video'
                  ? 'bg-white/5 text-white/35 border-white/10 cursor-not-allowed'
                  : volumeBoost > 1
                  ? 'bg-amber-500/20 text-amber-300 border-amber-400/40'
                  : 'bg-white/10 text-white/80 border-white/15 hover:border-white/30'
              }`}
              title={mediaMode === 'video' ? t('practice.volumeBoostAudioOnly') : t('practice.volumeBoostHint', { boost: volumeBoost })}
            >
              <SignalIcon className="w-3.5 h-3.5" />
              <span>{volumeBoost}x</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default FullAudioLyricsView;
