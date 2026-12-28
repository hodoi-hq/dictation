import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import type { PracticeSet, PracticeItem, DiffSegment, VaultMetadata, VaultItem, VaultProgressMetrics } from '../types';
import { generateDiff } from '../services/diffService';
import { VaultService, type VaultHandle } from '../services/vaultService';
import { DiffStatus } from '../types';
import DiffDisplay from './DiffDisplay';
import PartialFeedback from './PartialFeedback';
import YoutubeEmbed from './MotivationalGif';
import YoutubeDictationPlayer, { type YoutubeDictationPlayerHandle } from './YoutubeDictationPlayer';
import {
  CheckIcon,
  XMarkIcon,
  ChevronDownIcon,
  PlayIcon,
  EyeIcon,
  EyeSlashIcon,
  PauseIcon,
  TrophyIcon,
  SpeakerWaveIcon,
  SpeakerXMarkIcon,
  AnimatedCheckIcon,
  AnimatedXMarkIcon,
  SpinnerIcon,
  ClockIcon,
  CheckCircleIcon,
  SignalIcon,
  ArrowLeftIcon
} from './icons';
import FullAudioLyricsView from './FullAudioLyricsView';
import { playSound, correctSoundOptions, incorrectSoundOptions, CorrectSoundName, IncorrectSoundName } from '../assets/sounds';
import { recordPracticeSession } from '../services/activityService';
import type { HodoiSession } from '../services/hodoiAuth';
import { enqueueActivity, flushActivityQueue, newCompletionId } from '../services/activitySync';

interface VaultPracticeViewProps {
  practiceSet: PracticeSet;
  mediaUrl: string | null;
  youtubeUrl: string;
  vaultMetadata: VaultMetadata;
  vaultItem: VaultItem;
  vaultHandle: VaultHandle;
  session: HodoiSession;
  onActivityQueued: () => void;
  onReset: () => void;
  onUpdateVaultMetadata: (updatedMetadata: VaultMetadata) => void;
  focusMode: boolean;
  onToggleFocusMode: () => void;
}

const formatSegmentTime = (seconds: number) => {
  if (isNaN(seconds) || seconds < 0) return '0:00.0';
  const mins = Math.floor(seconds / 60);
  const secs = (seconds % 60).toFixed(1).padStart(4, '0');
  return `${mins}:${secs}`;
};

const formatCueTime = (seconds: number) => {
  if (isNaN(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60).toString().padStart(2, '0');
  return `${mins}:${secs}`;
};

interface PracticeItemRowProps {
  item: PracticeItem;
  index: number;
  isCurrent: boolean;
  isCompleted: boolean;
  isRevealed: boolean;
  onSelectItem: (index: number) => void;
  onRevealHint: (index: number) => void;
}

const PracticeItemRow = React.memo<PracticeItemRowProps>(({
  item,
  index,
  isCurrent,
  isCompleted,
  isRevealed,
  onSelectItem,
  onRevealHint
}) => {
  const handleRevealClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    onRevealHint(index);
  }, [index, onRevealHint]);

  const handleRevealKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      onRevealHint(index);
    }
  }, [index, onRevealHint]);

  const handleSelectClick = useCallback(() => {
    onSelectItem(index);
  }, [index, onSelectItem]);

  const displayText = item.translation || item.text;
  const isMasked = !isRevealed && !isCompleted;

  return (
    <div data-cue-index={index} className="relative">
      <button
        onClick={handleSelectClick}
        className={`w-full text-left flex items-start gap-2.5 p-2.5 rounded-lg transition-all duration-200 border ${
          isCurrent
            ? 'bg-brand-accent/10 text-white border-brand-accent/40'
            : isCompleted
            ? 'border-transparent opacity-60 hover:opacity-100 hover:bg-white/5'
            : 'border-transparent hover:bg-white/5'
        }`}
      >
        <span className={`shrink-0 w-7 h-7 flex items-center justify-center rounded-md font-mono text-[11px] ${
          isCurrent ? 'bg-brand-accent text-brand-primary font-bold' : 'bg-white/5 text-brand-text-dim'
        }`}>
          {String(index + 1).padStart(2, '0')}
        </span>
        <span className="flex-1 min-w-0">
          <span className="block font-mono text-[11px] text-brand-text-dim">{formatCueTime(item.startTime)}</span>
          <span
            className={`block truncate text-sm transition-all duration-200 ${
              isMasked
                ? 'filter blur-sm text-transparent bg-linear-to-r from-brand-text-dim to-brand-text bg-clip-text select-none'
                : isCurrent ? 'text-white' : 'text-brand-text'
            }`}
            title={isMasked ? 'Click eye icon to reveal' : displayText}
          >
            {displayText}
          </span>
        </span>
        {isMasked && (
          <span
            onClick={handleRevealClick}
            role="button"
            tabIndex={0}
            onKeyDown={handleRevealKeyDown}
            className="shrink-0 p-1 hover:bg-white/10 rounded-md text-brand-text-dim hover:text-white transition-colors cursor-pointer"
            title="Reveal hint"
          >
            <EyeIcon className="w-4 h-4" />
          </span>
        )}
        {isCompleted && (
          <CheckIcon className="w-4 h-4 text-brand-success shrink-0 mt-1.5" />
        )}
      </button>
    </div>
  );
});

const VaultPracticeView: React.FC<VaultPracticeViewProps> = ({
  practiceSet,
  mediaUrl,
  youtubeUrl,
  vaultMetadata,
  vaultItem,
  vaultHandle,
  session,
  onActivityQueued,
  onReset,
  onUpdateVaultMetadata,
  focusMode,
  onToggleFocusMode
}) => {
  const videoId = vaultItem.youtube_video_id;
  const hasLocalAudio = Boolean(mediaUrl);
  const [mediaMode, setMediaMode] = useState<'video' | 'audio'>(() =>
    videoId ? 'video' : 'audio'
  );
  const [showVideo, setShowVideo] = useState(true);
  const [ytReady, setYtReady] = useState(false);
  const [ytError, setYtError] = useState<string | null>(null);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [userInput, setUserInput] = useState('');
  const [diff, setDiff] = useState<DiffSegment[] | null>(null);
  const [isCorrect, setIsCorrect] = useState(false);
  const [answeredCorrectly, setAnsweredCorrectly] = useState(new Set<number>());
  const [correctCount, setCorrectCount] = useState(0);
  const [showAnswer, setShowAnswer] = useState(false);
  const [isFinished, setIsFinished] = useState(false);
  const [selectedReviewIndex, setSelectedReviewIndex] = useState<number | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [inputStatus, setInputStatus] = useState<'default' | 'correct' | 'incorrect'>('default');
  const [isChecking, setIsChecking] = useState(false);
  const [hintsUsed, setHintsUsed] = useState(0);
  const [hintUsedItems, setHintUsedItems] = useState(new Set<number>());
  const [correctionViewedItems, setCorrectionViewedItems] = useState(new Set<number>());
  const [practiceItemRevealed, setPracticeItemRevealed] = useState(new Set<number>());
  const [showAudioSettings, setShowAudioSettings] = useState(false);

  const [isMuted, setIsMuted] = useState(() => JSON.parse(localStorage.getItem('dictation-isMuted') || 'false'));
  const [volume, setVolume] = useState(() => parseFloat(localStorage.getItem('dictation-volume') || '1'));
  const [volumeBoost, setVolumeBoost] = useState(() => parseFloat(localStorage.getItem('dictation-volumeBoost') || '1'));
  const [playbackSpeed, setPlaybackSpeed] = useState(() => parseFloat(localStorage.getItem('dictation-playbackSpeed') || '1'));
  const [correctSound, setCorrectSound] = useState<CorrectSoundName>(() => (localStorage.getItem('dictation-correctSound') as CorrectSoundName) || 'chime');
  const [incorrectSound, setIncorrectSound] = useState<IncorrectSoundName>(() => (localStorage.getItem('dictation-incorrectSound') as IncorrectSoundName) || 'buzz');

  const [isPlaying, setIsPlaying] = useState(false);
  const [segmentTime, setSegmentTime] = useState(0);
  const [isMediaReady, setIsMediaReady] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);

  const [isPlayingFullAudio, setIsPlayingFullAudio] = useState(false);
  const [fullAudioCurrentTime, setFullAudioCurrentTime] = useState(0);
  const [fullAudioDuration, setFullAudioDuration] = useState(0);
  const [hasPlayedFullAudio, setHasPlayedFullAudio] = useState(false);

  const mediaRef = useRef<HTMLAudioElement>(null);
  const ytPlayerRef = useRef<YoutubeDictationPlayerHandle>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const cueListRef = useRef<HTMLDivElement>(null);
  const playRequestRef = useRef(0);
  const ytSeekPendingRef = useRef<{ until: number; target: number } | null>(null);

  const currentItem = practiceSet.items[currentIndex];
  const isEnglishMode = practiceSet.language === 'english';
  const correctAnswer = currentItem?.text || '';
  const hintText = currentItem?.translation || currentItem?.reading || '';

  const practiceStartTime = useRef<Date | null>(null);
  const practiceSessionStartTime = useRef<Date | null>(null);
  const accumulatedTime = useRef(0);
  const isTrackingTime = useRef(false);
  const completionIdRef = useRef(newCompletionId());

  const startTimeTracking = useCallback(() => {
    if (isTrackingTime.current) return;
    practiceStartTime.current = new Date();
    isTrackingTime.current = true;
  }, []);

  const stopTimeTracking = useCallback(() => {
    if (!isTrackingTime.current || !practiceStartTime.current) return;
    const now = new Date();
    const sessionTime = Math.round((now.getTime() - practiceStartTime.current.getTime()) / 1000);
    accumulatedTime.current += sessionTime;
    isTrackingTime.current = false;
    practiceStartTime.current = null;
  }, []);

  useEffect(() => {
    if (!isFinished) {
      practiceSessionStartTime.current = new Date();
      startTimeTracking();
    }

    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopTimeTracking();
      } else if (!isFinished) {
        startTimeTracking();
      }
    };

    const handleFocus = () => {
      if (!isFinished) {
        startTimeTracking();
      }
    };

    const handleBlur = () => {
      stopTimeTracking();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('blur', handleBlur);

    return () => {
      stopTimeTracking();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('blur', handleBlur);
    };
  }, [startTimeTracking, stopTimeTracking, isFinished]);

  useEffect(() => {
    localStorage.setItem('dictation-isMuted', JSON.stringify(isMuted));
    localStorage.setItem('dictation-volume', volume.toString());
    localStorage.setItem('dictation-volumeBoost', volumeBoost.toString());
    localStorage.setItem('dictation-playbackSpeed', playbackSpeed.toString());
  }, [isMuted, volume, volumeBoost, playbackSpeed]);

  useEffect(() => {
    const media = mediaRef.current;
    if (!media || !isMediaReady) return;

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
  }, [isMuted, volume, volumeBoost, playbackSpeed, isMediaReady]);

  useEffect(() => {
    if (mediaMode !== 'video' || !ytReady) return;
    ytPlayerRef.current?.setPlaybackRate(playbackSpeed);
    ytPlayerRef.current?.setVolume(volume, isMuted || volume === 0);
  }, [mediaMode, ytReady, playbackSpeed, volume, isMuted]);

  useEffect(() => {
    return () => {
      if (audioContextRef.current) {
        audioContextRef.current.close().catch(() => {});
      }
    };
  }, []);

  useEffect(() => {
    localStorage.setItem('dictation-correctSound', correctSound);
  }, [correctSound]);

  useEffect(() => {
    localStorage.setItem('dictation-incorrectSound', incorrectSound);
  }, [incorrectSound]);

  useEffect(() => {
    if (!isFinished) {
      textareaRef.current?.focus();
    }
  }, [currentIndex, isFinished]);

  useEffect(() => {
    if (diff) {
      const timer = setTimeout(() => {
        feedbackRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [diff]);

  useEffect(() => {
    const container = cueListRef.current;
    const active = container?.querySelector<HTMLElement>(`[data-cue-index="${currentIndex}"]`);
    active?.scrollIntoView({ block: 'nearest' });
  }, [currentIndex]);

  useEffect(() => {
    setIsMediaReady(false);
    setMediaError(null);
    const media = mediaRef.current;
    if (media && media.readyState >= 2) {
      setIsMediaReady(true);
    }
  }, [mediaUrl]);

  const segmentDuration = useMemo(() => {
    if (!currentItem) return 0;
    if (mediaMode === 'video') {
      const endTime = currentItem.endTime;
      return Number.isFinite(endTime) ? Math.max(0, endTime - currentItem.startTime) : 0;
    }
    const media = mediaRef.current;
    if (!isMediaReady || !media) return 0;
    const endTime = currentItem.endTime ?? media.duration;
    if (!Number.isFinite(endTime)) return 0;
    return Math.max(0, endTime - currentItem.startTime);
  }, [currentItem, isMediaReady, mediaMode, mediaRef.current?.duration]);

  const playCurrentSegment = useCallback(() => {
    if (!currentItem) return;
    if (mediaMode === 'video') {
      if (!videoId) return;
      playRequestRef.current += 1;
      ytSeekPendingRef.current = { until: performance.now() + 450, target: currentItem.startTime };
      ytPlayerRef.current?.playSegment(currentItem.startTime, currentItem.endTime);
      return;
    }

    const media = mediaRef.current;
    if (!media) return;
    const requestToken = ++playRequestRef.current;

    if (!media.paused) {
      media.pause();
    }

    const startPlayback = () => {
      if (playRequestRef.current !== requestToken) return;
      media.play().catch((e) => console.error('Media playback failed:', e));
    };

    const startTime = currentItem.startTime;
    if (Math.abs(media.currentTime - startTime) > 0.04) {
      const handleSeeked = () => {
        if (playRequestRef.current !== requestToken) return;
        startPlayback();
      };
      media.addEventListener('seeked', handleSeeked, { once: true });
      media.currentTime = startTime;
    } else {
      startPlayback();
    }
  }, [currentItem, mediaMode, videoId]);

  useEffect(() => {
    const media = mediaRef.current;
    if (!media) return;

    const handlePlay = () => setIsPlaying(true);
    const handlePause = () => setIsPlaying(false);
    const handleEnded = () => setIsPlaying(false);

    media.addEventListener('play', handlePlay);
    media.addEventListener('pause', handlePause);
    media.addEventListener('ended', handleEnded);

    return () => {
      media.removeEventListener('play', handlePlay);
      media.removeEventListener('pause', handlePause);
      media.removeEventListener('ended', handleEnded);
    };
  }, [mediaUrl, isFinished]);

  useEffect(() => {
    const media = mediaRef.current;
    if (!media || !isMediaReady || isFinished || !currentItem || mediaMode !== 'audio') return;
    if (media.readyState < 2) return;
    playCurrentSegment();
  }, [isMediaReady, isFinished, currentItem, playCurrentSegment, mediaMode]);

  useEffect(() => {
    if (mediaMode !== 'video' || !ytReady || isFinished || !currentItem) return;
    ytSeekPendingRef.current = { until: performance.now() + 450, target: currentItem.startTime };
    ytPlayerRef.current?.playSegment(currentItem.startTime, currentItem.endTime);
  }, [mediaMode, ytReady, isFinished, currentItem]);

  useEffect(() => {
    if (!isPlaying || isFinished || !currentItem) return;

    let rafId = 0;
    const tick = () => {
      const startTime = currentItem.startTime;

      if (mediaMode === 'video') {
        const player = ytPlayerRef.current;
        if (!player) return;
        const endTime = currentItem.endTime;
        if (!Number.isFinite(endTime)) return;

        const now = player.getCurrentTime();
        const stopAt = endTime - startTime > 0.15 ? endTime - 0.02 : endTime;
        const pendingSeek = ytSeekPendingRef.current;
        if (pendingSeek) {
          if (Math.abs(now - pendingSeek.target) <= 0.75 || now < stopAt) {
            ytSeekPendingRef.current = null;
          } else if (performance.now() < pendingSeek.until) {
            rafId = requestAnimationFrame(tick);
            return;
          } else {
            ytSeekPendingRef.current = null;
          }
        }

        const elapsed = Math.max(0, Math.min(endTime - startTime, now - startTime));
        setSegmentTime(elapsed);

        if (now >= stopAt) {
          setSegmentTime(Math.max(0, endTime - startTime));
          player.pause();
          return;
        }

        rafId = requestAnimationFrame(tick);
        return;
      }

      const media = mediaRef.current;
      if (!media) return;

      const endTime = currentItem.endTime ?? (Number.isFinite(media.duration) ? media.duration : undefined);
      if (endTime === undefined) return;

      const elapsed = Math.max(0, Math.min(endTime - startTime, media.currentTime - startTime));
      setSegmentTime(elapsed);

      const stopAt = endTime - startTime > 0.15 ? endTime - 0.02 : endTime;
      if (media.currentTime >= stopAt) {
        setSegmentTime(Math.max(0, endTime - startTime));
        media.pause();
        return;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, isFinished, currentItem, mediaMode]);

  const togglePlayPause = () => {
    if (mediaMode === 'video') {
      if (!ytPlayerRef.current || !ytReady) return;
      if (isPlaying) ytPlayerRef.current.pause();
      else playCurrentSegment();
      return;
    }
    const media = mediaRef.current;
    if (!media) return;
    if (media.paused) playCurrentSegment();
    else media.pause();
  };

  const seekAudio = useCallback((amount: number) => {
    if (mediaMode === 'video') {
      const player = ytPlayerRef.current;
      if (!player || !ytReady || !currentItem) return;
      const newTime = Math.max(0, player.getCurrentTime() + amount);
      player.seekTo(newTime);
      const startTime = currentItem.startTime;
      const endTime = currentItem.endTime;
      if (newTime >= startTime && newTime <= endTime) setSegmentTime(newTime - startTime);
      else if (newTime < startTime) setSegmentTime(0);
      else setSegmentTime(Math.max(0, endTime - startTime));
      return;
    }

    const media = mediaRef.current;
    if (!media || !isMediaReady) return;
    const maxTime = Number.isFinite(media.duration) ? media.duration : Infinity;
    const newTime = Math.max(0, Math.min(media.currentTime + amount, maxTime));
    media.currentTime = newTime;
    if (media.paused && currentItem) {
      const startTime = currentItem.startTime;
      const endTime = currentItem.endTime ?? media.duration;
      if (newTime >= startTime && newTime <= endTime) setSegmentTime(newTime - startTime);
      else if (newTime < startTime) setSegmentTime(0);
      else setSegmentTime(Math.max(0, endTime - startTime));
    }
  }, [isMediaReady, currentItem, mediaMode, ytReady]);

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    const progressBar = progressBarRef.current;
    if (!progressBar || segmentDuration <= 0 || !currentItem) return;
    const rect = progressBar.getBoundingClientRect();
    const offsetX = e.clientX - rect.left;
    const percentage = Math.max(0, Math.min(1, offsetX / rect.width));
    const newTime = currentItem.startTime + percentage * segmentDuration;

    if (mediaMode === 'video') {
      if (!ytPlayerRef.current || !ytReady) return;
      ytPlayerRef.current.seekTo(newTime);
      setSegmentTime(percentage * segmentDuration);
      return;
    }

    const media = mediaRef.current;
    if (!media) return;
    media.currentTime = newTime;
    setSegmentTime(percentage * segmentDuration);
  };

  const handleMediaModeChange = (nextMode: 'video' | 'audio') => {
    if (nextMode === mediaMode) return;
    playRequestRef.current += 1;
    if (nextMode === 'audio') {
      ytPlayerRef.current?.pause();
      setYtError(null);
    } else {
      mediaRef.current?.pause();
      setYtReady(false);
    }
    setIsPlaying(false);
    setSegmentTime(0);
    setMediaMode(nextMode);
  };

  const handleCheckAnswer = useCallback(() => {
    if (!userInput) return;
    setIsChecking(true);

    const diffResult = generateDiff(correctAnswer, userInput);
    setDiff(diffResult);

    const wasCorrect = diffResult.every(segment => segment.status === DiffStatus.Correct);
    setIsCorrect(wasCorrect);

    if (wasCorrect) {
      if (!isMuted) playSound('correct', correctSound);
      setInputStatus('correct');
      if (!answeredCorrectly.has(currentIndex)) {
        const newSet = new Set(answeredCorrectly).add(currentIndex);
        setAnsweredCorrectly(newSet);
        setCorrectCount(newSet.size);
      }
      setShowAnswer(true);
    } else {
      if (!isMuted) playSound('incorrect', incorrectSound);
      setInputStatus('incorrect');
    }
    setIsChecking(false);
  }, [userInput, correctAnswer, currentIndex, answeredCorrectly, isMuted, correctSound, incorrectSound]);

  const handleNext = () => {
    if (currentIndex < practiceSet.items.length - 1) {
      setCurrentIndex(prev => prev + 1);
      resetQuestionState();
    } else {
      handleFinishPractice();
    }
  };

  const handleFinishPractice = useCallback(async () => {
    if (!practiceSessionStartTime.current || isFinished) return;

    ytPlayerRef.current?.pause();
    mediaRef.current?.pause();

    stopTimeTracking();
    const totalTimeSeconds = accumulatedTime.current;

    const endTime = new Date();
    const accuracy = (correctCount / practiceSet.items.length) * 100;
    const language = isEnglishMode ? 'english' : 'chinese';

    const referenceText = isEnglishMode
      ? practiceSet.items.map(item => item.text).join(' ')
      : practiceSet.items.map(item => item.text).join('');
    const hypothesisText = isEnglishMode
      ? practiceSet.items.map((item, index) => answeredCorrectly.has(index) ? item.text : '').join(' ')
      : practiceSet.items.map((item, index) => answeredCorrectly.has(index) ? item.text : '').join('');

    const errorRate = isEnglishMode
      ? VaultService.calculateWER(referenceText, hypothesisText)
      : VaultService.calculateCER(referenceText, hypothesisText);

    const timeForWpm = Math.max(totalTimeSeconds, 1);
    const wpm = (practiceSet.items.length / timeForWpm) * 60;

    const metrics: VaultProgressMetrics = {
      timestamp: endTime.toISOString(),
      accuracy_pct: accuracy,
      wer: errorRate,
      time_sec: totalTimeSeconds,
      wpm: wpm,
      hints_used: hintsUsed
    };

    recordPracticeSession(totalTimeSeconds, correctCount);

    const recordActivity = async () => {
      await enqueueActivity({
        rawActivityId: vaultItem.id,
        completionId: completionIdRef.current,
        durationSec: totalTimeSeconds,
        blocksSolved: correctCount,
        accuracyPct: accuracy,
        errorRate,
        metricType: isEnglishMode ? 'WER' : 'CER',
        language
      }, session);
      onActivityQueued();
      await flushActivityQueue(session);
      onActivityQueued();
    };
    recordActivity().catch((error) => console.error('Error syncing activity:', error));

    try {
      const updatedMetadata = VaultService.updateItemProgress(
        vaultMetadata,
        vaultItem.id,
        metrics,
        language
      );

      await VaultService.saveVaultMetadata(vaultHandle, updatedMetadata);
      onUpdateVaultMetadata(updatedMetadata);
    } catch (error) {
      console.error('Error updating vault progress:', error);
    }

    setIsFinished(true);
  }, [
    practiceSessionStartTime,
    stopTimeTracking,
    correctCount,
    practiceSet.items,
    answeredCorrectly,
    hintsUsed,
    vaultMetadata,
    vaultItem.id,
    vaultHandle,
    onUpdateVaultMetadata,
    isFinished,
    isEnglishMode,
    session,
    onActivityQueued
  ]);

  const resetQuestionState = () => {
    setUserInput('');
    setDiff(null);
    setIsCorrect(false);
    setShowAnswer(false);
    setShowHint(false);
    setInputStatus('default');
    playRequestRef.current += 1;
    if (mediaRef.current) mediaRef.current.pause();
    ytPlayerRef.current?.pause();
    setIsPlaying(false);
    setSegmentTime(0);
    setIsPlayingFullAudio(false);
    setFullAudioCurrentTime(0);
    setHasPlayedFullAudio(false);
  };

  const handleStartOver = () => {
    setCurrentIndex(0);
    setCorrectCount(0);
    setAnsweredCorrectly(new Set());
    setIsMediaReady(false);
    setIsFinished(false);
    setSelectedReviewIndex(null);
    setYtError(null);
    setYtReady(false);
    setHintsUsed(0);
    setHintUsedItems(new Set());
    setCorrectionViewedItems(new Set());
    setPracticeItemRevealed(new Set());
    resetQuestionState();
    accumulatedTime.current = 0;
    practiceSessionStartTime.current = new Date();
    completionIdRef.current = newCompletionId();
  };

  const handleSelectItem = useCallback((index: number) => {
    if (index === currentIndex) {
      playCurrentSegment();
      return;
    }
    setCurrentIndex(index);
    resetQuestionState();
  }, [currentIndex, playCurrentSegment, resetQuestionState]);

  const handleRevealPracticeItem = useCallback((index: number) => {
    setHintsUsed(prev => prev + 1);
    setPracticeItemRevealed(prev => new Set(prev).add(index));
  }, []);

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newVolume = parseFloat(e.target.value);
    setVolume(newVolume);
    if (newVolume > 0) {
      setIsMuted(false);
    }
  };

  const toggleMute = () => {
    if (isMuted || volume === 0) {
      setIsMuted(false);
      if (volume === 0) {
        setVolume(0.5);
      }
    } else {
      setIsMuted(true);
    }
  };

  const handleSpeedChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const newSpeed = parseFloat(e.target.value);
    setPlaybackSpeed(newSpeed);
    if (mediaRef.current) {
      mediaRef.current.playbackRate = newSpeed;
    }
  };

  const cycleVolumeBoost = () => {
    if (mediaMode === 'video') return;
    setVolumeBoost(prev => {
      if (prev < 1.25) return 1.5;
      if (prev < 1.75) return 2;
      return 1;
    });
  };

  const handleShowHint = useCallback(() => {
    if (!hintText) return;
    if (!showHint && !hintUsedItems.has(currentIndex)) {
      setHintsUsed(prev => prev + 1);
      setHintUsedItems(prev => new Set(prev).add(currentIndex));
    }
    if (!showHint) {
      setPracticeItemRevealed(prev => new Set(prev).add(currentIndex));
    }
    setShowHint(prev => !prev);
  }, [hintText, showHint, hintUsedItems, currentIndex]);

  useEffect(() => {
    const handleKeyPress = (event: KeyboardEvent) => {
      if (isChecking) return;
      if (event.altKey) {
        switch (event.key.toLowerCase()) {
          case 'r': event.preventDefault(); playCurrentSegment(); return;
          case 'arrowleft': event.preventDefault(); seekAudio(-1); return;
          case 'arrowright': event.preventDefault(); seekAudio(1); return;
          case '/': event.preventDefault(); handleShowHint(); return;
        }
      }
      if (event.key === 'Enter' && !event.shiftKey) {
        if (document.activeElement?.tagName === 'BUTTON' || document.activeElement?.tagName === 'SELECT') return;
        event.preventDefault();
        if (isCorrect || showAnswer) handleNext();
        else if (document.activeElement === textareaRef.current) handleCheckAnswer();
      }
    };
    window.addEventListener('keydown', handleKeyPress);
    return () => window.removeEventListener('keydown', handleKeyPress);
  }, [isCorrect, showAnswer, handleCheckAnswer, handleNext, playCurrentSegment, seekAudio, isChecking, handleShowHint]);

  useEffect(() => {
    const media = mediaRef.current;
    if (!media || !isFinished) return;

    const handleLoadedMetadata = () => {
      setFullAudioDuration(media.duration);
    };
    const handleTimeUpdate = () => {
      setFullAudioCurrentTime(media.currentTime);
    };
    const handlePlay = () => {
      setIsPlayingFullAudio(true);
    };
    const handlePause = () => {
      setIsPlayingFullAudio(false);
    };
    const handleEnded = () => {
      setIsPlayingFullAudio(false);
      setFullAudioCurrentTime(0);
      media.currentTime = 0;
      setHasPlayedFullAudio(false);
    };

    media.addEventListener('loadedmetadata', handleLoadedMetadata);
    media.addEventListener('timeupdate', handleTimeUpdate);
    media.addEventListener('play', handlePlay);
    media.addEventListener('pause', handlePause);
    media.addEventListener('ended', handleEnded);

    if (media.duration && !isNaN(media.duration)) {
      setFullAudioDuration(media.duration);
    }

    return () => {
      media.removeEventListener('loadedmetadata', handleLoadedMetadata);
      media.removeEventListener('timeupdate', handleTimeUpdate);
      media.removeEventListener('play', handlePlay);
      media.removeEventListener('pause', handlePause);
      media.removeEventListener('ended', handleEnded);
    };
  }, [isFinished]);

  const playFullAudio = useCallback(() => {
    const media = mediaRef.current;
    if (!media) return;

    if (!hasPlayedFullAudio) {
      media.currentTime = 0;
      setHasPlayedFullAudio(true);
    }

    media.muted = isMuted;
    media.volume = isMuted ? 0 : volume;
    media.playbackRate = playbackSpeed;

    media.play().catch(e => {
      console.error('Full audio playback failed:', e);
      setIsPlayingFullAudio(false);
    });
  }, [isMuted, volume, playbackSpeed, hasPlayedFullAudio]);

  const pauseFullAudio = useCallback(() => {
    const media = mediaRef.current;
    if (!media) return;
    media.pause();
    setIsPlayingFullAudio(false);
  }, []);

  const toggleFullAudioPlayback = useCallback(() => {
    if (isPlayingFullAudio) pauseFullAudio();
    else playFullAudio();
  }, [isPlayingFullAudio, playFullAudio, pauseFullAudio]);

  let textareaBorderClass = 'border-white/10 focus:border-brand-accent focus:ring-2 focus:ring-brand-accent/30';
  if (inputStatus === 'correct') textareaBorderClass = 'border-brand-success ring-2 ring-brand-success/30';
  else if (inputStatus === 'incorrect') textareaBorderClass = 'border-brand-error ring-2 ring-brand-error/30';

  const handleLyricsSeek = useCallback((time: number) => {
    const media = mediaRef.current;
    if (!media) return;
    media.currentTime = time;
    setFullAudioCurrentTime(time);
    setHasPlayedFullAudio(true);
    if (media.paused) {
      media.play().catch(e => console.error('Playback failed:', e));
    }
  }, []);

  const handleLyricsVolumeChange = useCallback((newVolume: number) => {
    setVolume(newVolume);
    if (newVolume > 0) setIsMuted(false);
  }, []);

  const handleLyricsSpeedChange = useCallback((newSpeed: number) => {
    setPlaybackSpeed(newSpeed);
    if (mediaRef.current) mediaRef.current.playbackRate = newSpeed;
  }, []);

  if (isFinished) {
    const finalAccuracy = (correctCount / practiceSet.items.length) * 100;
    const updatedVaultItem = vaultMetadata.items.find(item => item.id === vaultItem.id);
    const isCompleted = updatedVaultItem?.status === 'completed';

    return (
      <div className="space-y-6">
        {mediaUrl && (
          <audio ref={mediaRef} src={mediaUrl} onCanPlay={() => setIsMediaReady(true)} className="hidden" />
        )}

        <div className="text-center animate-pop-in">
          <div className="flex items-center justify-center gap-3 mb-2">
            <TrophyIcon className="w-10 h-10 text-brand-warning" />
            <div>
              <h2 className="text-2xl font-bold text-white">Practice Complete!</h2>
              <p className="text-brand-text-dim text-sm" title={practiceSet.name}>{practiceSet.name}</p>
            </div>
          </div>
          <div className="flex items-center justify-center gap-4 text-lg">
            <span className="text-brand-accent font-bold text-3xl">{finalAccuracy.toFixed(1)}%</span>
            <span className="text-brand-text-dim">•</span>
            <span className="text-brand-text">{correctCount}/{practiceSet.items.length} correct</span>
          </div>

          <div className="mt-3 inline-flex items-center gap-2 px-4 py-2 rounded-full bg-brand-secondary border border-white/10">
            {isCompleted ? (
              <>
                <CheckCircleIcon className="w-5 h-5 text-brand-success" />
                <span className="text-brand-success font-semibold text-sm">Item Completed!</span>
              </>
            ) : (
              <>
                <ClockIcon className="w-5 h-5 text-brand-warning" />
                <span className="text-brand-warning font-semibold text-sm">
                  Need {vaultMetadata.completion_rules.accuracy_pct_threshold}% to complete
                </span>
              </>
            )}
            {hintsUsed > 0 && (
              <span className="text-brand-text-dim text-xs ml-2">({hintsUsed} hints)</span>
            )}
          </div>
        </div>

        {mediaUrl ? (
          <FullAudioLyricsView
            items={practiceSet.items}
            isEnglishMode={isEnglishMode}
            currentTime={fullAudioCurrentTime}
            duration={fullAudioDuration}
            isPlaying={isPlayingFullAudio}
            isMuted={isMuted}
            volume={volume}
            volumeBoost={volumeBoost}
            playbackSpeed={playbackSpeed}
            onTogglePlayback={toggleFullAudioPlayback}
            onSeek={handleLyricsSeek}
            onToggleMute={toggleMute}
            onVolumeChange={handleLyricsVolumeChange}
            onSpeedChange={handleLyricsSpeedChange}
            onCycleVolumeBoost={cycleVolumeBoost}
          />
        ) : videoId ? (
          <div className="w-full max-w-2xl mx-auto rounded-2xl border border-white/10 bg-brand-secondary overflow-hidden shadow-2xl">
            <div className="border-b border-white/10 px-5 py-4">
              <h3 className="text-sm font-semibold text-brand-accent uppercase tracking-widest">Transcript Review</h3>
              <p className="mt-1 text-xs text-brand-text-dim">
                Subtitles-only YouTube item — no local audio file was downloaded.
              </p>
            </div>
            <div className="max-h-[50vh] overflow-y-auto p-4 space-y-2">
              {practiceSet.items.map((item, index) => {
                const isSelected = selectedReviewIndex === index;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setSelectedReviewIndex(isSelected ? null : index)}
                    className={`w-full text-left rounded-xl border p-3 transition-colors ${
                      isSelected
                        ? 'border-brand-accent/40 bg-brand-accent/10'
                        : 'border-white/5 bg-brand-primary/40 hover:border-white/15 hover:bg-white/5'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <span className="shrink-0 font-mono text-[11px] text-brand-text-dim tabular-nums mt-0.5">
                        {formatCueTime(item.startTime)}
                      </span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-base font-semibold text-white">{item.text}</span>
                        {item.reading && (
                          <span className="block text-sm text-brand-text-dim font-mono mt-1">{item.reading}</span>
                        )}
                        {item.translation && (
                          <span className="block text-sm text-brand-text-dim mt-1">{item.translation}</span>
                        )}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        <div className="flex justify-center gap-4 pt-2">
          <button onClick={handleStartOver} className="px-6 py-2 bg-brand-accent text-brand-primary font-bold rounded-lg hover:bg-sky-300 transition-colors">
            Practice Again
          </button>
          <button onClick={onReset} className="px-6 py-2 bg-brand-elevated hover:bg-slate-700 border border-white/10 rounded-lg font-semibold transition-colors text-white">
            Back to Vault
          </button>
        </div>
      </div>
    );
  }

  const isVideoActive = mediaMode === 'video' && Boolean(videoId);

  const MediaPlayerControls = (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <button
          onClick={togglePlayPause}
          className={`shrink-0 p-2.5 bg-brand-primary text-brand-accent rounded-full border border-white/10 hover:bg-sky-900/30 transition-colors focus:outline-none focus:ring-2 focus:ring-brand-accent ${
            isPlaying ? 'animate-pulse-glow' : ''
          }`}
          aria-label={isPlaying ? 'Pause media' : 'Play media'}
        >
          {isPlaying ? <PauseIcon className="w-5 h-5" /> : <PlayIcon className="w-5 h-5" />}
        </button>
        <div className="flex items-center gap-2 w-full">
          <span className="text-xs font-mono text-brand-text-dim tabular-nums">{formatSegmentTime(segmentTime)}</span>
          <div
            ref={progressBarRef}
            onClick={handleSeek}
            className="w-full h-2 bg-brand-primary rounded-full cursor-pointer group"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={segmentDuration}
            aria-valuenow={segmentTime}
          >
            <div
              className="h-full bg-brand-accent rounded-full relative transition-[width] duration-100"
              style={{ width: `${segmentDuration > 0 ? (segmentTime / segmentDuration) * 100 : 0}%` }}
            >
              <div className="absolute right-0 top-1/2 -translate-y-1/2 w-3 h-3 bg-white rounded-full opacity-0 group-hover:opacity-100 transition-all pointer-events-none -mr-1.5 group-hover:scale-125"></div>
            </div>
          </div>
          <span className="text-xs font-mono text-brand-text-dim tabular-nums">{formatSegmentTime(segmentDuration)}</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={toggleMute}
            className="p-1.5 hover:bg-brand-primary rounded-full text-brand-text-dim hover:text-white transition-colors"
            aria-label={isMuted || volume === 0 ? 'Unmute' : 'Mute'}
          >
            {isMuted || volume === 0 ? <SpeakerXMarkIcon className="w-5 h-5" /> : <SpeakerWaveIcon className="w-5 h-5" />}
          </button>
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={volume}
            onChange={handleVolumeChange}
            className="w-20 md:w-28 h-1.5 bg-brand-primary rounded-lg appearance-none cursor-pointer accent-brand-accent"
            aria-label="Volume control"
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] text-brand-text-dim font-mono">
        <span><kbd className="px-1.5 py-0.5 border border-white/10 bg-brand-primary rounded">Alt+R</kbd> Replay</span>
        <span><kbd className="px-1.5 py-0.5 border border-white/10 bg-brand-primary rounded">Alt+&larr;/&rarr;</kbd> Seek ±1s</span>
        <span><kbd className="px-1.5 py-0.5 border border-white/10 bg-brand-primary rounded">Alt+/</kbd> Hint</span>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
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
              `Could not decode audio file "${vaultItem.audio_file || 'audio'}" (media error ${code ?? 'unknown'}). If this is an .m4a file on Linux, install gstreamer1.0-libav.`
            );
          }}
          className="hidden"
        />
      )}
      {mediaError && (
        <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/40 text-sm text-rose-200">
          {mediaError}
        </div>
      )}

      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={onReset}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-white/10 bg-brand-secondary hover:border-brand-accent/50 text-xs font-medium text-brand-text-dim hover:text-white transition-colors shrink-0"
            >
              <ArrowLeftIcon className="w-4 h-4" />
              Vault
            </button>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-semibold text-white truncate" title={practiceSet.name}>
                {vaultMetadata.folder_display_name} <span className="text-brand-text-dim">/</span> {vaultItem.id}
              </h2>
            </div>
            <span className="shrink-0 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-xs font-mono text-brand-accent tabular-nums">
              {currentIndex + 1} / {practiceSet.items.length}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {videoId && hasLocalAudio && (
              <div className="flex items-center rounded-lg border border-white/10 bg-brand-secondary p-0.5 text-xs">
                <button
                  onClick={() => handleMediaModeChange('video')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                    mediaMode === 'video' ? 'bg-brand-accent text-brand-primary' : 'text-brand-text-dim hover:text-white'
                  }`}
                >
                  Video
                </button>
                <button
                  onClick={() => handleMediaModeChange('audio')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                    mediaMode === 'audio' ? 'bg-brand-accent text-brand-primary' : 'text-brand-text-dim hover:text-white'
                  }`}
                >
                  Audio
                </button>
              </div>
            )}
            {videoId && !hasLocalAudio && (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/30 bg-rose-500/10 px-2.5 py-1.5 text-xs font-semibold text-rose-300">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
                YouTube Stream
              </span>
            )}

            <div className="flex items-center gap-1.5">
              <label htmlFor="playback-speed" className="sr-only">Playback Speed</label>
              <span className="text-brand-text-dim text-xs">Speed</span>
              <select
                id="playback-speed"
                value={playbackSpeed}
                onChange={handleSpeedChange}
                className="bg-brand-secondary text-xs rounded-lg px-2 py-1.5 border border-white/10 hover:border-white/20 focus:ring-1 focus:ring-brand-accent focus:outline-none text-brand-text"
              >
                <option value="0.25">0.25x</option>
                <option value="0.5">0.5x</option>
                <option value="0.75">0.75x</option>
                <option value="1">1x</option>
                <option value="1.25">1.25x</option>
                <option value="1.5">1.5x</option>
                <option value="2">2x</option>
              </select>
            </div>

            <button
              onClick={cycleVolumeBoost}
              disabled={mediaMode === 'video'}
              className={`flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs transition-colors border ${
                mediaMode === 'video'
                  ? 'bg-brand-secondary/50 text-brand-text-dim/50 border-white/5 cursor-not-allowed'
                  : volumeBoost > 1
                  ? 'bg-amber-500/15 text-brand-warning border-brand-warning/40'
                  : 'bg-brand-secondary text-brand-text-dim border-white/10 hover:border-white/20'
              }`}
              title={mediaMode === 'video' ? 'Volume boost is available in Audio mode' : `Volume Boost: ${volumeBoost}x (click to cycle)`}
              aria-label={mediaMode === 'video' ? 'Volume boost is available in Audio mode' : `Volume boost ${volumeBoost}x`}
            >
              <SignalIcon className="w-3.5 h-3.5" />
              <span>{volumeBoost}x</span>
            </button>

            <div className="relative">
              <button
                onClick={() => setShowAudioSettings(prev => !prev)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs bg-brand-secondary text-brand-text-dim hover:text-white border border-white/10 hover:border-white/20 transition-colors"
                title="Audio settings"
              >
                <span>Settings</span>
                <ChevronDownIcon className={`w-3.5 h-3.5 transition-transform ${showAudioSettings ? 'rotate-180' : ''}`} />
              </button>
              {showAudioSettings && (
                <div className="absolute right-0 top-full mt-2 z-30 w-72 rounded-xl border border-white/10 bg-brand-elevated p-3 shadow-2xl space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="correct-sound" className="text-xs text-brand-text-dim">Correct Sound</label>
                    <div className="flex items-center gap-2">
                      <CheckIcon className="w-4 h-4 text-brand-success shrink-0" />
                      <select
                        id="correct-sound"
                        value={correctSound}
                        onChange={(e) => setCorrectSound(e.target.value as CorrectSoundName)}
                        className="bg-brand-primary text-sm rounded-md p-1 border border-white/10 focus:ring-1 focus:ring-brand-accent focus:outline-none text-brand-text"
                      >
                        {Object.entries(correctSoundOptions).map(([key, { name }]) => (
                          <option key={key} value={key}>{name}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="incorrect-sound" className="text-xs text-brand-text-dim">Incorrect Sound</label>
                    <div className="flex items-center gap-2">
                      <XMarkIcon className="w-4 h-4 text-brand-error shrink-0" />
                      <select
                        id="incorrect-sound"
                        value={incorrectSound}
                        onChange={(e) => setIncorrectSound(e.target.value as IncorrectSoundName)}
                        className="bg-brand-primary text-sm rounded-md p-1 border border-white/10 focus:ring-1 focus:ring-brand-accent focus:outline-none text-brand-text"
                      >
                        {Object.entries(incorrectSoundOptions).map(([key, { name }]) => (
                          <option key={key} value={key}>{name}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <button
              onClick={onToggleFocusMode}
              className={`px-2.5 py-1.5 rounded-lg text-xs border transition-colors ${
                focusMode
                  ? 'bg-brand-accent/15 border-brand-accent/40 text-brand-accent'
                  : 'bg-brand-secondary border-white/10 text-brand-text-dim hover:text-white hover:border-white/20'
              }`}
              title={focusMode ? 'Show sidebar' : 'Hide sidebar for distraction-free typing'}
            >
              {focusMode ? 'Show Sidebar' : 'Zen Mode'}
            </button>
          </div>
        </div>

        <div className="w-full bg-brand-primary rounded-full h-1.5 overflow-hidden">
          <div
            className="bg-brand-accent h-full rounded-full transition-all duration-300 ease-out"
            style={{ width: `${((currentIndex + 1) / practiceSet.items.length) * 100}%` }}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-8 xl:col-span-9 space-y-4 min-w-0">
          {isVideoActive && (
            <div className="space-y-2">
              <div className="flex items-center justify-end">
                <button
                  onClick={() => setShowVideo(prev => !prev)}
                  className="px-2.5 py-1 rounded-lg text-xs border border-white/10 bg-brand-secondary text-brand-text-dim hover:text-white hover:border-white/20 transition-colors"
                >
                  {showVideo ? 'Hide Video' : 'Show Video'}
                </button>
              </div>
              {ytError && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-4 py-3 text-sm text-rose-200 flex flex-wrap items-center justify-between gap-3">
                  <span>{ytError}</span>
                  {hasLocalAudio && (
                    <button
                      onClick={() => handleMediaModeChange('audio')}
                      className="px-3 py-1.5 rounded-lg bg-rose-500/20 border border-rose-400/40 text-rose-100 hover:bg-rose-500/30 text-xs font-semibold whitespace-nowrap"
                    >
                      Switch to Audio Only (Offline)
                    </button>
                  )}
                </div>
              )}
              <div
                className={showVideo ? 'w-full mx-auto' : 'hidden'}
                style={{ maxWidth: 'min(48rem, calc(40vh * 16 / 9))' }}
              >
                <div className="rounded-xl overflow-hidden border border-white/10 bg-black shadow-2xl">
                  <YoutubeDictationPlayer
                    ref={ytPlayerRef}
                    videoId={videoId!}
                    playbackRate={playbackSpeed}
                    volume={volume}
                    muted={isMuted || volume === 0}
                    onReady={() => setYtReady(true)}
                    onPlayingChange={(playing) => setIsPlaying(playing)}
                    onError={(message) => setYtError(message)}
                  />
                </div>
              </div>
            </div>
          )}

          <div className="rounded-xl border border-white/10 bg-brand-secondary/80 p-4">
            {MediaPlayerControls}
          </div>

          <div className="rounded-xl border border-white/10 bg-brand-secondary p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <p className="text-sm text-brand-text-dim">
                {isEnglishMode ? 'Listen and type what you hear:' : 'Listen and type the Hanzi:'}
              </p>
              {hintText && (
                <button
                  onClick={handleShowHint}
                  className="flex items-center gap-2 text-sm text-brand-text-dim hover:text-brand-accent transition-colors"
                  title="Toggle Hint (Alt + /)"
                >
                  {showHint ? <EyeSlashIcon className="w-4 h-4" /> : <EyeIcon className="w-4 h-4" />}
                  <span>
                    {showHint ? 'Hide' : 'Show'} {currentItem.translation ? (isEnglishMode ? 'Translation' : 'Vietnamese') : 'Hint'}
                  </span>
                  {hintsUsed > 0 && <span className="text-xs bg-amber-500/20 text-brand-warning px-2 py-0.5 rounded-full">{hintsUsed}</span>}
                </button>
              )}
            </div>

            {showHint && hintText && (
              <div className="animate-fade-in bg-brand-primary/60 border border-white/5 p-3.5 rounded-lg">
                <p className="text-2xl text-white font-semibold">{hintText}</p>
              </div>
            )}

            <textarea
              ref={textareaRef}
              value={userInput}
              onChange={(e) => setUserInput(e.target.value)}
              placeholder={isEnglishMode ? 'Type English dictation here...' : 'Type Chinese dictation here...'}
              disabled={isCorrect || showAnswer}
              rows={3}
              className={`w-full bg-brand-primary border rounded-xl p-3.5 text-lg text-brand-text placeholder-brand-text-dim focus:outline-none resize-y transition-all duration-200 ${textareaBorderClass} disabled:bg-slate-900/60 disabled:text-slate-500 disabled:cursor-not-allowed`}
            />

            {diff && (
              <div ref={feedbackRef} className="animate-pop-in space-y-3">
                <div className={`flex items-center gap-3 p-3 rounded-lg border ${
                  isCorrect ? 'bg-emerald-950/40 border-emerald-500/30 text-brand-success' : 'bg-rose-950/40 border-rose-500/30 text-brand-error'
                }`}>
                  {isCorrect ? <AnimatedCheckIcon className="w-6 h-6" /> : <AnimatedXMarkIcon className="w-6 h-6" />}
                  <span className="text-lg font-bold">{isCorrect ? 'Correct!' : 'Needs improvement'}</span>
                </div>

                {!isCorrect && !showAnswer ? (
                  <div>
                    <PartialFeedback correct={correctAnswer} userInput={userInput} />
                    <p className="text-sm text-brand-text-dim text-center mt-2">
                      Correctly placed characters are shown. Keep trying or show the full answer.
                    </p>
                  </div>
                ) : (
                  <DiffDisplay diff={diff} />
                )}

                <div>
                  <button
                    onClick={() => {
                      if (!showAnswer && !correctionViewedItems.has(currentIndex)) {
                        setHintsUsed(prev => prev + 1);
                        setCorrectionViewedItems(prev => new Set(prev).add(currentIndex));
                      }
                      setShowAnswer(!showAnswer);
                    }}
                    className="flex justify-between items-center w-full text-left p-2 rounded-lg hover:bg-white/5 transition-colors"
                  >
                    <span className="font-semibold text-brand-text-dim text-sm">
                      {showAnswer ? 'Hide' : 'Show'} {isEnglishMode ? 'Full Answer' : 'Full Answer & Pinyin'}
                    </span>
                    <ChevronDownIcon className={`w-5 h-5 text-brand-text-dim transition-transform ${showAnswer ? 'rotate-180' : ''}`} />
                  </button>
                  <div className={`overflow-hidden transition-all duration-500 ease-in-out ${showAnswer ? 'max-h-96' : 'max-h-0'}`}>
                    <div className="mt-2 p-4 bg-brand-primary rounded-lg space-y-3 border-l-4 border-brand-accent">
                      <div>
                        <p className="text-xs font-semibold text-brand-text-dim uppercase tracking-wider">Correct Answer</p>
                        <p className="text-xl text-white font-semibold">{currentItem.text}</p>
                      </div>
                      {currentItem.reading && (
                        <div>
                          <p className="text-xs font-semibold text-brand-text-dim uppercase tracking-wider">Pinyin</p>
                          <p className="text-base text-brand-text-dim font-mono">{currentItem.reading}</p>
                        </div>
                      )}
                      {currentItem.translation && (
                        <div>
                          <p className="text-xs font-semibold text-brand-text-dim uppercase tracking-wider">Vietnamese Translation</p>
                          <p className="text-lg text-white font-semibold">{currentItem.translation}</p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="flex justify-end">
              {isCorrect || showAnswer ? (
                <button
                  onClick={handleNext}
                  className="px-8 py-2.5 bg-brand-accent text-brand-primary font-bold rounded-lg hover:bg-sky-300 transition-colors"
                >
                  {currentIndex === practiceSet.items.length - 1 ? 'Finish' : 'Next'}
                </button>
              ) : (
                <button
                  onClick={handleCheckAnswer}
                  disabled={!userInput || isChecking}
                  className="min-w-44 px-8 py-2.5 bg-brand-accent text-brand-primary font-bold rounded-lg hover:bg-sky-300 disabled:bg-slate-700 disabled:text-slate-400 disabled:cursor-not-allowed transition-colors"
                >
                  {isChecking ? (
                    <span className="flex items-center justify-center gap-2">
                      <SpinnerIcon className="w-5 h-5" />
                      <span>Checking...</span>
                    </span>
                  ) : 'Check Answer'}
                </button>
              )}
            </div>
          </div>

          {youtubeUrl && mediaMode === 'audio' && (
            <div className="rounded-xl border border-white/10 bg-brand-secondary/70 p-4 animate-fade-in">
              <YoutubeEmbed youtubeUrl={youtubeUrl} isSmall={!!diff} />
            </div>
          )}
        </div>

        <div className="lg:col-span-4 xl:col-span-3 min-w-0">
          <div className="rounded-xl border border-white/10 bg-brand-secondary lg:sticky lg:top-4 lg:h-[calc(100vh-8.5rem)] flex flex-col">
            <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-white/10">
              <h3 className="text-sm font-semibold text-white">Practice Items</h3>
              <span className="text-xs font-mono text-brand-text-dim tabular-nums">
                {answeredCorrectly.size} / {practiceSet.items.length}
              </span>
            </div>
            <div ref={cueListRef} className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1.5 max-h-[24rem] lg:max-h-none">
              {practiceSet.items.map((item, index) => (
                <PracticeItemRow
                  key={item.id}
                  item={item}
                  index={index}
                  isCurrent={currentIndex === index}
                  isCompleted={answeredCorrectly.has(index)}
                  isRevealed={practiceItemRevealed.has(index)}
                  onSelectItem={handleSelectItem}
                  onRevealHint={handleRevealPracticeItem}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default VaultPracticeView;
