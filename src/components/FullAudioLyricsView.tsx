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
    <div className="flex flex-col gap-4 lg:h-full overflow-hidden">
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={onReset}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-white/[0.08] bg-white/[0.04] hover:bg-white/[0.08] text-xs font-medium text-brand-text-dim hover:text-white transition-colors shrink-0"
          >
            <ArrowLeftIcon className="w-4 h-4" />
            {t('practice.backToVault')}
          </button>
          <h2 className="text-sm sm:text-base font-semibold text-white truncate" title={title}>
            {title}
          </h2>
          <span className="inline-flex shrink-0 items-center rounded-full border border-white/[0.08] bg-white/[0.04] px-3 py-1 text-xs font-mono text-brand-text-dim tabular-nums">
            {t('listen.listenOnlyBadge')} • {items.length} {t('listen.lines')} • {formatTime(duration)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canSwitchMedia && (
            <div className="flex items-center rounded-full border border-white/[0.08] bg-white/[0.04] p-1 text-xs">
              <button
                onClick={() => onSwitchMedia('video')}
                className={`px-3 py-1 rounded-full font-semibold transition-colors ${
                  mediaMode === 'video' ? 'bg-white text-black' : 'text-brand-text-dim hover:text-white'
                }`}
              >
                {t('practice.video')}
              </button>
              <button
                onClick={() => onSwitchMedia('audio')}
                className={`px-3 py-1 rounded-full font-semibold transition-colors ${
                  mediaMode === 'audio' ? 'bg-white text-black' : 'text-brand-text-dim hover:text-white'
                }`}
              >
                {t('practice.audio')}
              </button>
            </div>
          )}
          <button
            onClick={() => setAutoScroll(prev => !prev)}
            aria-pressed={autoScroll}
            className={`px-3 py-1.5 rounded-full text-xs border transition-colors ${
              autoScroll
                ? 'bg-white/[0.10] border-white/15 text-white font-semibold'
                : 'bg-white/[0.04] border-white/[0.08] text-brand-text-dim hover:text-white hover:border-white/20'
            }`}
          >
            {t('listen.autoScroll')}
          </button>
          <button
            onClick={onSwitchToDictation}
            className="px-3 py-1.5 rounded-full text-xs border border-white/[0.08] bg-white/[0.04] text-brand-text-dim hover:text-white hover:border-white/20 transition-colors"
          >
            {t('listen.switchToDictation')}
          </button>
          <button
            onClick={onToggleFocusMode}
            className={`px-3 py-1.5 rounded-full text-xs border transition-colors ${
              focusMode
                ? 'bg-white/[0.10] border-white/15 text-white font-semibold'
                : 'bg-white/[0.04] border-white/[0.08] text-brand-text-dim hover:text-white hover:border-white/20'
            }`}
          >
            {focusMode ? t('nav.showSidebar') : t('nav.zenMode')}
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-5 overflow-hidden">
        <div className="lg:col-span-5 flex flex-col justify-center gap-4 min-w-0">
          {mediaNode}
          <div className="space-y-2 min-w-0">
            <h3 className="text-lg sm:text-xl font-bold text-white truncate" title={title}>{title}</h3>
            <p className="text-sm text-brand-text-dim truncate">{vaultName}</p>
            <div className="text-xs font-mono text-brand-text-dim tabular-nums">
              {items.length > 0
                ? t('listen.lineProgress', { current: activeIndex >= 0 ? activeIndex + 1 : 1, total: items.length })
                : t('listen.noLines')}
            </div>
            <p className="text-[11px] text-brand-text-dim/80 font-mono">
              {t('listen.shortcutsLine')}
            </p>
          </div>
        </div>

        <div className="lg:col-span-7 min-h-0 flex flex-col rounded-2xl bg-white/[0.03] border border-white/[0.07] overflow-hidden">
          <div
            ref={lyricsContainerRef}
            className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-7 py-6 scroll-smooth max-h-[48vh] lg:max-h-none lyrics-scroll-container"
            style={{
              maskImage: 'linear-gradient(to bottom, transparent 0%, black 7%, black 93%, transparent 100%)',
              WebkitMaskImage: 'linear-gradient(to bottom, transparent 0%, black 7%, black 93%, transparent 100%)',
            }}
          >
            <div className="h-14" />
            {items.map((item, index) => {
              const isActive = index === activeIndex;
              const isPast = index < activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  ref={isActive ? activeLineRef : null}
                  onClick={() => handleLineClick(item.startTime)}
                  className={`w-full text-left flex items-start gap-3.5 px-4 py-3 rounded-xl transition-all duration-300 group ${
                    isActive
                      ? 'bg-white/[0.07] border border-white/[0.10]'
                      : 'border border-transparent hover:bg-white/[0.03]'
                  }`}
                >
                  <span className={`font-mono text-xs tabular-nums shrink-0 mt-1.5 ${
                    isActive ? 'text-brand-accent' : 'text-brand-text-dim/50'
                  }`}>
                    {formatTime(item.startTime)}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className={`block leading-snug transition-all duration-300 ${
                      isActive
                        ? 'text-lg sm:text-xl xl:text-2xl font-bold text-white'
                        : isPast
                        ? 'text-base sm:text-lg font-medium text-white/35 group-hover:text-white/80'
                        : 'text-base sm:text-lg font-medium text-white/55 group-hover:text-white/90'
                    }`}>
                      {item.text}
                    </span>
                    {item.reading && (
                      <span className={`block mt-1 font-mono text-sm transition-opacity duration-300 ${
                        isActive
                          ? 'text-brand-text-dim'
                          : 'text-brand-text-dim/70 opacity-0 group-hover:opacity-70'
                      }`}>
                        {item.reading}
                      </span>
                    )}
                    {item.translation && (
                      <span className={`block mt-1 text-sm transition-opacity duration-300 ${
                        isActive
                          ? 'text-brand-accent'
                          : 'text-brand-text-dim opacity-0 group-hover:opacity-70'
                      }`}>
                        {item.translation}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
            <div className="h-14" />
          </div>
        </div>
      </div>

      <div className="shrink-0 rounded-2xl bg-white/[0.04] backdrop-blur-md border border-white/[0.08] px-5 py-3.5 space-y-2.5">
        <div className="flex items-center gap-3">
          <span className="text-xs font-mono text-brand-text-dim tabular-nums w-12 text-right">{formatTime(currentTime)}</span>
          <div
            onClick={handleProgressClick}
            className="flex-1 min-w-0 h-1.5 bg-white/[0.08] rounded-full cursor-pointer group"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={duration}
            aria-valuenow={currentTime}
          >
            <div
              className="h-full bg-brand-accent rounded-full relative transition-[width] duration-100"
              style={{ width: `${progressPercentage}%` }}
            >
              <div className="absolute right-0 top-1/2 -translate-y-1/2 w-3 h-3 bg-white rounded-full shadow opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none -mr-1.5" />
            </div>
          </div>
          <span className="text-xs font-mono text-brand-text-dim tabular-nums w-12">{formatTime(duration)}</span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              onClick={onToggleMute}
              className="p-1.5 hover:bg-white/[0.06] rounded-full text-brand-text-dim hover:text-white transition-colors"
              aria-label={isMuted || volume === 0 ? t('practice.unmute') : t('practice.mute')}
            >
              {isMuted || volume === 0 ? <SpeakerXMarkIcon className="w-5 h-5" /> : <SpeakerWaveIcon className="w-5 h-5" />}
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
              className="p-2 rounded-full hover:bg-white/[0.06] text-brand-text-dim hover:text-white transition-colors"
              aria-label={t('listen.prevLine')}
              title={t('listen.prevLine')}
            >
              <BackwardIcon className="w-5 h-5" />
            </button>
            <button
              onClick={onTogglePlayback}
              className="w-11 h-11 flex items-center justify-center bg-white text-black rounded-full shadow-xl hover:scale-105 active:scale-95 transition-transform"
              aria-label={isPlaying ? t('practice.pauseMedia') : t('practice.playMedia')}
            >
              {isPlaying ? <PauseIcon className="w-5 h-5" /> : <PlayIcon className="w-5 h-5 ml-0.5" />}
            </button>
            <button
              onClick={onNextLine}
              className="p-2 rounded-full hover:bg-white/[0.06] text-brand-text-dim hover:text-white transition-colors"
              aria-label={t('listen.nextLine')}
              title={t('listen.nextLine')}
            >
              <ForwardIcon className="w-5 h-5" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={playbackSpeed}
              onChange={(e) => onSpeedChange(parseFloat(e.target.value))}
              className="bg-white/[0.04] text-xs rounded-full px-3 py-1.5 border border-white/[0.08] hover:border-white/20 focus:border-brand-accent focus:outline-none text-brand-text"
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
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs transition-colors border ${
                mediaMode === 'video'
                  ? 'bg-white/[0.02] text-brand-text-dim/50 border-white/5 cursor-not-allowed'
                  : volumeBoost > 1
                  ? 'bg-amber-500/15 text-brand-warning border-brand-warning/40'
                  : 'bg-white/[0.04] text-brand-text-dim border-white/[0.08] hover:border-white/20'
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
