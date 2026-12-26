import React, { useEffect, useRef, useMemo, useCallback } from 'react';
import type { PracticeItem } from '../types';
import { PlayIcon, PauseIcon, SpeakerWaveIcon, SpeakerXMarkIcon, SignalIcon } from './icons';

interface FullAudioLyricsViewProps {
  items: PracticeItem[];
  isEnglishMode: boolean;
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  isMuted: boolean;
  volume: number;
  volumeBoost: number;
  playbackSpeed: number;
  onTogglePlayback: () => void;
  onSeek: (time: number) => void;
  onToggleMute: () => void;
  onVolumeChange: (volume: number) => void;
  onSpeedChange: (speed: number) => void;
  onCycleVolumeBoost: () => void;
}

const formatTime = (seconds: number) => {
  if (isNaN(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60).toString().padStart(2, '0');
  return `${mins}:${secs}`;
};

const FullAudioLyricsView: React.FC<FullAudioLyricsViewProps> = ({
  items,
  isEnglishMode,
  currentTime,
  duration,
  isPlaying,
  isMuted,
  volume,
  volumeBoost,
  playbackSpeed,
  onTogglePlayback,
  onSeek,
  onToggleMute,
  onVolumeChange,
  onSpeedChange,
  onCycleVolumeBoost,
}) => {
  const lyricsContainerRef = useRef<HTMLDivElement>(null);
  const activeLineRef = useRef<HTMLDivElement>(null);
  const lastScrolledIndex = useRef<number>(-1);

  // Find the current active line based on playback time
  const activeIndex = useMemo(() => {
    for (let i = items.length - 1; i >= 0; i--) {
      if (currentTime >= items[i].timestamp) {
        return i;
      }
    }
    return -1;
  }, [items, currentTime]);

  // Auto-scroll to active line with smooth animation
  useEffect(() => {
    if (activeIndex !== lastScrolledIndex.current && activeLineRef.current && lyricsContainerRef.current) {
      const container = lyricsContainerRef.current;
      const activeLine = activeLineRef.current;
      
      const containerRect = container.getBoundingClientRect();
      const lineRect = activeLine.getBoundingClientRect();
      
      // Calculate the scroll position to center the active line
      const scrollTarget = activeLine.offsetTop - container.offsetTop - (containerRect.height / 2) + (lineRect.height / 2);
      
      container.scrollTo({
        top: Math.max(0, scrollTarget),
        behavior: 'smooth'
      });
      
      lastScrolledIndex.current = activeIndex;
    }
  }, [activeIndex]);

  const handleLineClick = useCallback((timestamp: number) => {
    onSeek(timestamp);
  }, [onSeek]);

  const handleProgressClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const percentage = (e.clientX - rect.left) / rect.width;
    onSeek(percentage * duration);
  }, [duration, onSeek]);

  const progressPercentage = duration > 0 ? (currentTime / duration) * 100 : 0;

  return (
    <div className="w-full max-w-2xl mx-auto">
      {/* Spotify-inspired lyrics container */}
      <div className="relative bg-linear-to-b from-brand-secondary via-brand-primary to-brand-primary rounded-2xl overflow-hidden shadow-2xl">
        
        {/* Header with title */}
        <div className="sticky top-0 z-10 bg-linear-to-b from-brand-secondary to-transparent px-6 pt-6 pb-8">
          <h3 className="text-center text-sm font-semibold text-brand-accent uppercase tracking-widest mb-1">
            Now Playing
          </h3>
          <p className="text-center text-xs text-brand-text-dim">
            {items.length} {items.length === 1 ? 'line' : 'lines'} • {formatTime(duration)}
          </p>
        </div>

        {/* Scrollable lyrics area */}
        <div 
          ref={lyricsContainerRef}
          className="h-[50vh] overflow-y-auto px-6 pb-24 scroll-smooth lyrics-scroll-container"
          style={{
            maskImage: 'linear-gradient(to bottom, transparent 0%, black 10%, black 85%, transparent 100%)',
            WebkitMaskImage: 'linear-gradient(to bottom, transparent 0%, black 10%, black 85%, transparent 100%)',
          }}
        >
          {/* Top padding for first items */}
          <div className="h-[20vh]" />
          
          {items.map((item, index) => {
            const isActive = index === activeIndex;
            const isPast = index < activeIndex;
            const isFuture = index > activeIndex;
            
            return (
              <div
                key={item.id}
                ref={isActive ? activeLineRef : null}
                onClick={() => handleLineClick(item.timestamp)}
                className={`
                  py-4 px-4 -mx-4 rounded-xl cursor-pointer
                  transition-all duration-500 ease-out
                  ${isActive 
                    ? 'scale-100 opacity-100' 
                    : isPast 
                      ? 'scale-95 opacity-40' 
                      : 'scale-95 opacity-50'
                  }
                  hover:opacity-100 hover:bg-white/5
                  group
                `}
              >
                {/* Main text (Hanzi or English) */}
                <p className={`
                  text-center font-semibold leading-relaxed
                  transition-all duration-500
                  ${isActive 
                    ? 'text-2xl md:text-3xl text-white drop-shadow-[0_0_20px_rgba(56,189,248,0.5)]' 
                    : 'text-xl md:text-2xl text-brand-text'
                  }
                `}>
                  {isEnglishMode ? item.english : item.hanzi}
                </p>
                
                {/* Translation/Vietnamese - shows on hover or when active */}
                <p className={`
                  text-center mt-2 transition-all duration-300
                  ${isActive 
                    ? 'text-base text-brand-accent opacity-100' 
                    : 'text-sm text-brand-text-dim opacity-0 group-hover:opacity-70'
                  }
                `}>
                  {isEnglishMode ? item.vietnamese : item.vietnamese}
                </p>
                
                {/* Pinyin for Chinese mode - shows on active */}
                {!isEnglishMode && item.pinyin && isActive && (
                  <p className="text-center mt-1 text-sm text-brand-text-dim/70 font-mono animate-fade-in">
                    {item.pinyin}
                  </p>
                )}
                
                {/* Timestamp indicator */}
                <p className={`
                  text-center mt-2 text-xs font-mono
                  transition-opacity duration-300
                  ${isActive ? 'text-brand-accent/60' : 'text-brand-text-dim/40 opacity-0 group-hover:opacity-100'}
                `}>
                  {formatTime(item.timestamp)}
                </p>
              </div>
            );
          })}
          
          {/* Bottom padding for last items */}
          <div className="h-[30vh]" />
        </div>
        
        {/* Fixed bottom controls */}
        <div className="absolute bottom-0 left-0 right-0 bg-linear-to-t from-brand-primary via-brand-primary/95 to-transparent pt-12 pb-6 px-6">
          
          {/* Progress bar */}
          <div className="mb-4">
            <div 
              className="w-full h-1.5 bg-white/20 rounded-full cursor-pointer overflow-hidden group"
              onClick={handleProgressClick}
            >
              <div 
                className="h-full bg-brand-accent rounded-full relative transition-all duration-100"
                style={{ width: `${progressPercentage}%` }}
              >
                {/* Progress knob - appears on hover */}
                <div className="absolute right-0 top-1/2 -translate-y-1/2 w-3 h-3 bg-white rounded-full shadow-lg opacity-0 group-hover:opacity-100 transition-opacity -mr-1.5" />
              </div>
            </div>
            
            {/* Time display */}
            <div className="flex justify-between mt-2 text-xs text-brand-text-dim font-mono">
              <span>{formatTime(currentTime)}</span>
              <span>{formatTime(duration)}</span>
            </div>
          </div>
          
          {/* Playback controls */}
          <div className="flex items-center justify-center gap-6">
            {/* Volume controls */}
            <div className="flex items-center gap-2">
              <button 
                onClick={onToggleMute}
                className="p-2 text-brand-text-dim hover:text-white transition-colors"
              >
                {isMuted || volume === 0 ? (
                  <SpeakerXMarkIcon className="w-5 h-5" />
                ) : (
                  <SpeakerWaveIcon className="w-5 h-5" />
                )}
              </button>
              <input
                type="range"
                min="0"
                max="1"
                step="0.01"
                value={isMuted ? 0 : volume}
                onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
                className="w-16 h-1 bg-white/20 rounded-lg appearance-none cursor-pointer accent-brand-accent"
              />
            </div>
            
            {/* Main play/pause button */}
            <button 
              onClick={onTogglePlayback}
              className={`
                flex items-center justify-center w-14 h-14 
                bg-white rounded-full shadow-xl
                transform transition-all duration-200
                hover:scale-105 active:scale-95
                ${isPlaying ? 'shadow-brand-accent/30' : ''}
              `}
            >
              {isPlaying ? (
                <PauseIcon className="w-7 h-7 text-brand-primary" />
              ) : (
                <PlayIcon className="w-7 h-7 text-brand-primary ml-1" />
              )}
            </button>
            
            {/* Speed and boost controls */}
            <div className="flex items-center gap-2">
              <select
                value={playbackSpeed}
                onChange={(e) => onSpeedChange(parseFloat(e.target.value))}
                className="bg-transparent text-brand-text-dim text-sm rounded px-2 py-1 border border-white/20 hover:border-brand-accent focus:border-brand-accent focus:outline-none cursor-pointer"
              >
                <option value="0.5" className="bg-brand-primary">0.5x</option>
                <option value="0.75" className="bg-brand-primary">0.75x</option>
                <option value="1" className="bg-brand-primary">1x</option>
                <option value="1.25" className="bg-brand-primary">1.25x</option>
                <option value="1.5" className="bg-brand-primary">1.5x</option>
                <option value="2" className="bg-brand-primary">2x</option>
              </select>
              
              <button
                onClick={onCycleVolumeBoost}
                className={`
                  flex items-center gap-1 px-2 py-1 rounded text-xs transition-colors
                  ${volumeBoost > 1 
                    ? 'bg-amber-500/20 text-amber-400 border border-amber-500/50' 
                    : 'text-brand-text-dim border border-white/20 hover:border-brand-accent'
                  }
                `}
                title={`Volume Boost: ${volumeBoost}x`}
              >
                <SignalIcon className="w-3.5 h-3.5" />
                <span>{volumeBoost}x</span>
              </button>
            </div>
          </div>
        </div>
      </div>
      
      {/* Subtle instruction */}
      <p className="text-center text-xs text-brand-text-dim/60 mt-4">
        Click any line to jump to that moment
      </p>
    </div>
  );
};

export default FullAudioLyricsView;

