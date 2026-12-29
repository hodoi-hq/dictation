import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PracticeSet, VaultMetadata, VaultItem } from '../types';
import YoutubeDictationPlayer, { type YoutubeDictationPlayerHandle } from './YoutubeDictationPlayer';
import FullAudioLyricsView from './FullAudioLyricsView';
import { useI18n } from '../i18n';
import { MusicalNoteIcon } from './icons';

const readStoredBool = (key: string, fallback: boolean): boolean => {
  try {
    const raw = localStorage.getItem(key);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
  } catch {
    // Ignore storage failures.
  }
  return fallback;
};

const readStoredNumber = (key: string, fallback: number, min: number, max: number): number => {
  try {
    const parsed = parseFloat(localStorage.getItem(key) || '');
    if (Number.isFinite(parsed)) return Math.min(max, Math.max(min, parsed));
  } catch {
    // Ignore storage failures.
  }
  return fallback;
};

interface VaultListenViewProps {
  practiceSet: PracticeSet;
  mediaUrl: string | null;
  vaultMetadata: VaultMetadata;
  vaultItem: VaultItem;
  onReset: () => void;
  onSwitchToDictation: () => void;
  focusMode: boolean;
  onToggleFocusMode: () => void;
}

const VaultListenView: React.FC<VaultListenViewProps> = ({
  practiceSet,
  mediaUrl,
  vaultMetadata,
  vaultItem,
  onReset,
  onSwitchToDictation,
  focusMode,
  onToggleFocusMode,
}) => {
  const { t } = useI18n();
  const videoId = vaultItem.youtube_video_id;
  const hasLocalAudio = Boolean(mediaUrl);
  const fallbackDuration = practiceSet.items[practiceSet.items.length - 1]?.endTime || 0;

  const [mediaMode, setMediaMode] = useState<'video' | 'audio'>(() => (videoId ? 'video' : 'audio'));
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(fallbackDuration);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMediaReady, setIsMediaReady] = useState(false);
  const [ytReady, setYtReady] = useState(false);
  const [ytError, setYtError] = useState<string | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);

  const [isMuted, setIsMuted] = useState(() => readStoredBool('dictation-isMuted', false));
  const [volume, setVolume] = useState(() => readStoredNumber('dictation-volume', 1, 0, 1));
  const [volumeBoost, setVolumeBoost] = useState(() => readStoredNumber('dictation-volumeBoost', 1, 1, 2));
  const [playbackSpeed, setPlaybackSpeed] = useState(() => readStoredNumber('dictation-playbackSpeed', 1, 0.5, 2));

  const mediaRef = useRef<HTMLAudioElement>(null);
  const ytPlayerRef = useRef<YoutubeDictationPlayerHandle>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
  const progressFillRef = useRef<HTMLDivElement>(null);
  const durationRef = useRef(duration);
  durationRef.current = duration;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const pairs: Array<[string, string]> = [
          ['dictation-isMuted', JSON.stringify(isMuted)],
          ['dictation-volume', volume.toString()],
          ['dictation-volumeBoost', volumeBoost.toString()],
          ['dictation-playbackSpeed', playbackSpeed.toString()],
        ];
        for (const [key, value] of pairs) {
          if (localStorage.getItem(key) !== value) {
            localStorage.setItem(key, value);
          }
        }
      } catch {
        // Ignore storage failures.
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [isMuted, volume, volumeBoost, playbackSpeed]);

  useEffect(() => {
    const media = mediaRef.current;
    if (!media || !isMediaReady || mediaMode !== 'audio') return;

    if (volumeBoost > 1 && !audioContextRef.current) {
      try {
        const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
        const source = audioContext.createMediaElementSource(media);
        const gainNode = audioContext.createGain();

        source.connect(gainNode);
        gainNode.connect(audioContext.destination);

        audioContextRef.current = audioContext;
        sourceNodeRef.current = source;
        gainNodeRef.current = gainNode;
      } catch (e) {
        console.error('Failed to setup Web Audio API for volume boost:', e);
      }
    }

    if (gainNodeRef.current) {
      gainNodeRef.current.gain.value = isMuted ? 0 : volumeBoost;
      media.volume = volume;
    } else {
      media.volume = isMuted ? 0 : volume;
    }

    media.muted = false;
    media.playbackRate = playbackSpeed;
  }, [isMuted, volume, volumeBoost, playbackSpeed, isMediaReady, mediaMode]);

  useEffect(() => {
    return () => {
      if (audioContextRef.current) {
        audioContextRef.current.close().catch(() => {});
      }
    };
  }, []);

  useEffect(() => {
    const media = mediaRef.current;
    if (!media) return;

    const handleTimeUpdate = () => setCurrentTime(media.currentTime);
    const handleLoadedMetadata = () => {
      setIsMediaReady(true);
      if (Number.isFinite(media.duration)) setDuration(media.duration);
    };
    const handlePlay = () => setIsPlaying(true);
    const handlePause = () => setIsPlaying(false);
    const handleEnded = () => setIsPlaying(false);

    media.addEventListener('timeupdate', handleTimeUpdate);
    media.addEventListener('loadedmetadata', handleLoadedMetadata);
    media.addEventListener('play', handlePlay);
    media.addEventListener('pause', handlePause);
    media.addEventListener('ended', handleEnded);

    if (media.readyState >= 1) {
      setIsMediaReady(true);
      if (Number.isFinite(media.duration)) setDuration(media.duration);
    }

    return () => {
      media.removeEventListener('timeupdate', handleTimeUpdate);
      media.removeEventListener('loadedmetadata', handleLoadedMetadata);
      media.removeEventListener('play', handlePlay);
      media.removeEventListener('pause', handlePause);
      media.removeEventListener('ended', handleEnded);
    };
  }, [mediaUrl]);

  useEffect(() => {
    if (mediaMode !== 'video' || !isPlaying) return;
    let rafId = 0;
    let lastRawYt = -1;
    let anchorYt = 0;
    let anchorWall = performance.now();
    let lastCommitWall = 0;
    let lastCommittedIdx = -2;

    const findCueIndex = (tSec: number) => {
      for (let i = practiceSet.items.length - 1; i >= 0; i--) {
        if (tSec >= practiceSet.items[i].startTime) return i;
      }
      return -1;
    };

    const tick = () => {
      const player = ytPlayerRef.current;
      if (!player) {
        rafId = requestAnimationFrame(tick);
        return;
      }
      const rawNow = player.getCurrentTime();
      const nowMs = performance.now();
      if (lastRawYt < 0 || Math.abs(rawNow - lastRawYt) > 0.005) {
        lastRawYt = rawNow;
        anchorYt = rawNow;
        anchorWall = nowMs;
      }
      const nextDuration = player.getDuration();
      const effectiveDuration = nextDuration > 0 ? nextDuration : durationRef.current;
      if (nextDuration > 0 && Math.abs(nextDuration - durationRef.current) > 0.5) {
        durationRef.current = nextDuration;
        setDuration(nextDuration);
      }
      const smoothNow = anchorYt + ((nowMs - anchorWall) / 1000) * playbackSpeed;
      const clamped = effectiveDuration > 0
        ? Math.min(effectiveDuration, Math.max(0, smoothNow))
        : Math.max(0, smoothNow);

      const fill = progressFillRef.current;
      if (fill && effectiveDuration > 0) {
        fill.style.width = `${Math.min(100, Math.max(0, (clamped / effectiveDuration) * 100))}%`;
      }

      const cueIdx = findCueIndex(clamped);
      if (cueIdx !== lastCommittedIdx || nowMs - lastCommitWall >= 200) {
        lastCommittedIdx = cueIdx;
        lastCommitWall = nowMs;
        setCurrentTime(clamped);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [mediaMode, isPlaying, playbackSpeed, practiceSet.items]);

  useEffect(() => {
    return () => {
      mediaRef.current?.pause();
    };
  }, []);

  const activeIndex = useMemo(() => {
    for (let i = practiceSet.items.length - 1; i >= 0; i--) {
      if (currentTime >= practiceSet.items[i].startTime) return i;
    }
    return -1;
  }, [practiceSet.items, currentTime]);

  const handleYtReady = useCallback(() => {
    setYtReady(true);
    const player = ytPlayerRef.current;
    const nextDuration = player?.getDuration ? Number(player.getDuration()) || 0 : 0;
    if (nextDuration > 0) setDuration(nextDuration);
  }, []);

  const handleTogglePlayback = useCallback(() => {
    if (mediaMode === 'video') {
      if (!ytReady) return;
      if (isPlaying) ytPlayerRef.current?.pause();
      else ytPlayerRef.current?.play();
      return;
    }
    const media = mediaRef.current;
    if (!media) return;
    if (media.paused) {
      media.play().catch((e) => {
        console.error('Media playback failed:', e);
        setMediaError(t('practice.mediaPlayError'));
      });
    } else {
      media.pause();
    }
  }, [mediaMode, isPlaying, ytReady, t]);

  const handleSeek = useCallback((time: number) => {
    const dur = durationRef.current;
    if (progressFillRef.current && dur > 0) {
      progressFillRef.current.style.width = `${Math.min(100, Math.max(0, (time / dur) * 100))}%`;
    }
    if (mediaMode === 'video') {
      const player = ytPlayerRef.current;
      if (!player) return;
      player.seekTo(time);
      player.play();
      setCurrentTime(time);
      return;
    }
    const media = mediaRef.current;
    if (!media) return;
    const max = Number.isFinite(media.duration) ? media.duration : Infinity;
    const target = Math.max(0, Math.min(time, max));
    media.currentTime = target;
    setCurrentTime(target);
    if (media.paused) {
      media.play().catch((e) => console.error('Media playback failed:', e));
    }
  }, [mediaMode]);

  const handlePrevLine = useCallback(() => {
    const items = practiceSet.items;
    if (!items.length) return;
    const index = activeIndex <= 0 ? 0 : activeIndex - 1;
    handleSeek(items[index].startTime);
  }, [activeIndex, practiceSet.items, handleSeek]);

  const handleNextLine = useCallback(() => {
    const items = practiceSet.items;
    if (!items.length) return;
    const index = activeIndex < 0 ? 0 : Math.min(items.length - 1, activeIndex + 1);
    handleSeek(items[index].startTime);
  }, [activeIndex, practiceSet.items, handleSeek]);

  const seekBy = useCallback((delta: number) => {
    if (mediaMode === 'video') {
      const player = ytPlayerRef.current;
      if (!player) return;
      const max = duration > 0 ? duration : Infinity;
      const target = Math.max(0, Math.min(player.getCurrentTime() + delta, max));
      player.seekTo(target);
      setCurrentTime(target);
      return;
    }
    const media = mediaRef.current;
    if (!media) return;
    const max = Number.isFinite(media.duration) ? media.duration : Infinity;
    const target = Math.max(0, Math.min(media.currentTime + delta, max));
    media.currentTime = target;
    setCurrentTime(target);
  }, [mediaMode, duration]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const activeElement = document.activeElement as HTMLElement | null;
      const tag = activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;
      if (event.key === ' ') {
        event.preventDefault();
        handleTogglePlayback();
        return;
      }
      if (event.altKey && event.key === 'ArrowLeft') {
        event.preventDefault();
        seekBy(-5);
        return;
      }
      if (event.altKey && event.key === 'ArrowRight') {
        event.preventDefault();
        seekBy(5);
        return;
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        handlePrevLine();
        return;
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        handleNextLine();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleTogglePlayback, seekBy, handlePrevLine, handleNextLine]);

  const handleSwitchMedia = (next: 'video' | 'audio') => {
    if (next === mediaMode) return;
    if (next === 'video') {
      mediaRef.current?.pause();
      setYtError(null);
      setYtReady(false);
    } else {
      ytPlayerRef.current?.pause();
      setYtReady(false);
    }
    setIsPlaying(false);
    setCurrentTime(0);
    if (next === 'audio' && mediaRef.current && Number.isFinite(mediaRef.current.duration)) {
      setDuration(mediaRef.current.duration);
    } else {
      setDuration(fallbackDuration);
    }
    setMediaMode(next);
  };

  const handleVolumeChange = (newVolume: number) => {
    setVolume(newVolume);
    if (newVolume > 0) setIsMuted(false);
  };

  const handleToggleMute = () => {
    if (isMuted || volume === 0) {
      setIsMuted(false);
      if (volume === 0) setVolume(0.5);
    } else {
      setIsMuted(true);
    }
  };

  const handleSpeedChange = (newSpeed: number) => {
    setPlaybackSpeed(newSpeed);
    if (mediaRef.current) mediaRef.current.playbackRate = newSpeed;
  };

  const cycleVolumeBoost = () => {
    if (mediaMode === 'video') return;
    setVolumeBoost(prev => {
      if (prev < 1.25) return 1.5;
      if (prev < 1.75) return 2;
      return 1;
    });
  };

  const pauseAll = () => {
    mediaRef.current?.pause();
    ytPlayerRef.current?.pause();
  };

  const activeLine = activeIndex >= 0 ? practiceSet.items[activeIndex] : null;
  const title = vaultItem.title || vaultItem.id;

  let mediaNode: React.ReactNode;
  if (mediaMode === 'video' && videoId) {
    mediaNode = (
      <div className="space-y-2 w-full">
        <div
          className="w-full mx-auto rounded-2xl overflow-hidden bg-black shadow-[0_18px_42px_-16px_rgba(15,13,11,0.55)] ring-1 ring-white/10"
          style={{ maxWidth: 'min(34rem, calc(40vh * 16 / 9))' }}
        >
          <YoutubeDictationPlayer
            ref={ytPlayerRef}
            videoId={videoId}
            playbackRate={playbackSpeed}
            volume={volume}
            muted={isMuted || volume === 0}
            onReady={handleYtReady}
            onPlayingChange={(playing) => setIsPlaying(playing)}
            onError={(message) => setYtError(message)}
          />
        </div>
        {ytError && (
          <div className="rounded-2xl border border-rose-500/40 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">
            {ytError}
          </div>
        )}
      </div>
    );
  } else {
    mediaNode = (
      <div className="space-y-2 w-full">
        <div
          className="relative aspect-video w-full mx-auto rounded-2xl overflow-hidden border border-white/10 bg-[#171614] shadow-[0_18px_42px_-16px_rgba(15,13,11,0.55)]"
          style={{ maxWidth: 'min(34rem, calc(40vh * 16 / 9))' }}
        >
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_75%_22%,rgba(235,84,50,0.28),transparent_52%),radial-gradient(circle_at_24%_82%,rgba(54,185,126,0.18),transparent_50%),linear-gradient(155deg,#241f1b,#131210)]" />
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center">
            <div className="w-14 h-14 rounded-full border border-white/15 bg-black/40 backdrop-blur-md flex items-center justify-center">
              <MusicalNoteIcon className="w-6 h-6 text-white/80" />
            </div>
            {activeLine && (
              <p className="max-w-md text-sm sm:text-base font-medium text-white/85 line-clamp-2">{activeLine.text}</p>
            )}
          </div>
        </div>
        {mediaError && (
          <div className="rounded-2xl border border-rose-500/40 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">
            {mediaError}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="lg:h-full lg:min-h-0 flex flex-col">
      {mediaUrl && (
        <audio
          ref={mediaRef}
          src={mediaUrl}
          onCanPlay={() => {
            setMediaError(null);
            setIsMediaReady(true);
          }}
          onError={() => {
            const code = mediaRef.current?.error?.code;
            setMediaError(
              t('practice.mediaDecodeError', {
                file: vaultItem.audio_file || 'audio',
                code: code ?? t('practice.mediaErrorUnknown'),
              })
            );
          }}
          className="hidden"
        />
      )}

      <FullAudioLyricsView
        items={practiceSet.items}
        activeIndex={activeIndex}
        currentTime={currentTime}
        duration={duration}
        isPlaying={isPlaying}
        isMuted={isMuted}
        volume={volume}
        volumeBoost={volumeBoost}
        playbackSpeed={playbackSpeed}
        title={title}
        vaultName={vaultMetadata.folder_display_name}
        mediaMode={mediaMode}
        canSwitchMedia={Boolean(videoId && hasLocalAudio)}
        mediaNode={mediaNode}
        progressFillRef={progressFillRef}
        onTogglePlayback={handleTogglePlayback}
        onSeek={handleSeek}
        onPrevLine={handlePrevLine}
        onNextLine={handleNextLine}
        onToggleMute={handleToggleMute}
        onVolumeChange={handleVolumeChange}
        onSpeedChange={handleSpeedChange}
        onCycleVolumeBoost={cycleVolumeBoost}
        onSwitchMedia={handleSwitchMedia}
        onReset={() => {
          pauseAll();
          onReset();
        }}
        onSwitchToDictation={() => {
          pauseAll();
          onSwitchToDictation();
        }}
        focusMode={focusMode}
        onToggleFocusMode={onToggleFocusMode}
      />
    </div>
  );
};

export default VaultListenView;
