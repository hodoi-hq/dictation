import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import type { PracticeSet, PracticeItem, DiffSegment, VaultMetadata, VaultItem, VaultProgressMetrics } from '../types';
import { generateDiff } from '../services/diffService';
import { VaultService, type VaultHandle } from '../services/vaultService';
import { DiffStatus } from '../types';
import DiffDisplay from './DiffDisplay';
import PartialFeedback from './PartialFeedback';
import YoutubeEmbed from './MotivationalGif';
import { CheckIcon, XMarkIcon, ChevronDownIcon, PlayIcon, EyeIcon, EyeSlashIcon, PauseIcon, TrophyIcon, SpeakerWaveIcon, SpeakerXMarkIcon, AnimatedCheckIcon, AnimatedXMarkIcon, SpinnerIcon, ClockIcon, CheckCircleIcon, SignalIcon } from './icons';
import FullAudioLyricsView from './FullAudioLyricsView';
import { playSound, correctSoundOptions, incorrectSoundOptions, CorrectSoundName, IncorrectSoundName } from '../assets/sounds';
import { recordPracticeSession } from '../services/activityService';
import type { HodoiSession } from '../services/hodoiAuth';
import { enqueueActivity, flushActivityQueue, newCompletionId } from '../services/activitySync';

interface VaultPracticeViewProps {
  practiceSet: PracticeSet;
  mediaUrl: string;
  youtubeUrl: string;
  vaultMetadata: VaultMetadata;
  vaultItem: VaultItem;
  vaultHandle: VaultHandle;
  session: HodoiSession;
  onActivityQueued: () => void;
  onReset: () => void;
  onUpdateVaultMetadata: (updatedMetadata: VaultMetadata) => void;
}

const formatTime = (seconds: number) => {
    if (isNaN(seconds) || seconds < 0) return '00:00';
    const mins = Math.floor(seconds / 60).toString().padStart(2, '0');
    const secs = Math.floor(seconds % 60).toString().padStart(2, '0');
    return `${mins}:${secs}`;
};

const formatSegmentTime = (seconds: number) => {
    if (isNaN(seconds) || seconds < 0) return '0:00.0';
    const mins = Math.floor(seconds / 60);
    const secs = (seconds % 60).toFixed(1).padStart(4, '0');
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

  return (
    <div className="relative">
      <button
        onClick={handleSelectClick}
        className={`w-full text-left flex items-center gap-3 p-3 rounded-md transition-all duration-200 border-l-4 ${
          isCurrent
            ? 'bg-brand-accent/20 text-brand-accent border-brand-accent'
            : isCompleted
            ? 'border-transparent opacity-60 hover:opacity-100 hover:bg-brand-primary/60'
            : 'border-transparent hover:bg-brand-primary/60'
        }`}
      >
        <span className={`shrink-0 font-mono text-sm ${isCurrent ? 'text-brand-accent' : 'text-brand-text-dim'}`}>
          {String(index + 1).padStart(2, '0')}
        </span>
        <span className={`grow truncate transition-all duration-200 ${
          !isRevealed && !isCompleted
            ? 'filter blur-sm text-transparent bg-linear-to-r from-brand-text-dim to-brand-text bg-clip-text'
            : ''
        }`} title={isRevealed || isCompleted ? displayText : 'Click eye icon to reveal'}>
          {displayText}
        </span>
        {!isRevealed && !isCompleted && (
          <span
            onClick={handleRevealClick}
            role="button"
            tabIndex={0}
            onKeyDown={handleRevealKeyDown}
            className="shrink-0 p-1 hover:bg-brand-primary rounded-full text-brand-text-dim hover:text-white transition-colors cursor-pointer"
            title="Reveal hint"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
            </svg>
          </span>
        )}
        {isCompleted && !isCurrent && (
          <CheckIcon className="w-5 h-5 text-brand-success shrink-0" />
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
  onUpdateVaultMetadata
}) => {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [userInput, setUserInput] = useState('');
  const [diff, setDiff] = useState<DiffSegment[] | null>(null);
  const [isCorrect, setIsCorrect] = useState(false);
  const [answeredCorrectly, setAnsweredCorrectly] = useState(new Set<number>());
  const [correctCount, setCorrectCount] = useState(0);
  const [showAnswer, setShowAnswer] = useState(false);
  const [isFinished, setIsFinished] = useState(false);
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
  const audioContextRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const playRequestRef = useRef(0);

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
    setIsMediaReady(false);
    setMediaError(null);
    const media = mediaRef.current;
    if (media && media.readyState >= 2) {
      setIsMediaReady(true);
    }
  }, [mediaUrl]);

  const segmentDuration = useMemo(() => {
    const media = mediaRef.current;
    if (!currentItem || !isMediaReady || !media) return 0;
    const endTime = currentItem.endTime ?? media.duration;
    if (!Number.isFinite(endTime)) return 0;
    return Math.max(0, endTime - currentItem.startTime);
  }, [currentItem, isMediaReady, mediaRef.current?.duration]);

  const playCurrentSegment = useCallback(() => {
    const media = mediaRef.current;
    if (!media || !currentItem) return;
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
  }, [currentItem]);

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
    if (!media || !isMediaReady || isFinished || !currentItem) return;
    if (media.readyState < 2) return;
    playCurrentSegment();
  }, [isMediaReady, isFinished, currentItem, playCurrentSegment]);

  useEffect(() => {
    if (!isPlaying || isFinished) return;

    let rafId = 0;
    const tick = () => {
      const media = mediaRef.current;
      if (!media || !currentItem) return;

      const startTime = currentItem.startTime;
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
  }, [isPlaying, isFinished, currentItem]);

  const togglePlayPause = () => {
    const media = mediaRef.current;
    if (!media) return;
    if (media.paused) playCurrentSegment();
    else media.pause();
  };

  const seekAudio = useCallback((amount: number) => {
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
  }, [isMediaReady, currentItem]);

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    const media = mediaRef.current;
    const progressBar = progressBarRef.current;
    if (!media || !progressBar || segmentDuration <= 0 || !currentItem) return;
    const rect = progressBar.getBoundingClientRect();
    const offsetX = e.clientX - rect.left;
    const percentage = Math.max(0, Math.min(1, offsetX / rect.width));
    const newTime = currentItem.startTime + percentage * segmentDuration;
    media.currentTime = newTime;
    setSegmentTime(percentage * segmentDuration);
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

  const seekFullAudio = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const media = mediaRef.current;
    if (!media || fullAudioDuration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const offsetX = e.clientX - rect.left;
    const percentage = Math.max(0, Math.min(1, offsetX / rect.width));
    const newTime = percentage * fullAudioDuration;
    media.currentTime = newTime;
    setFullAudioCurrentTime(newTime);
    setHasPlayedFullAudio(true);
  }, [fullAudioDuration]);

  let textareaBorderClass = 'border-gray-600 focus:ring-2 focus:ring-brand-accent focus:shadow-[0_0_15px_rgba(56,189,248,0.4)]';
  if (inputStatus === 'correct') textareaBorderClass = 'border-brand-success ring-2 ring-brand-success/50';
  else if (inputStatus === 'incorrect') textareaBorderClass = 'border-brand-error ring-2 ring-brand-error/50';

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
        <audio ref={mediaRef} src={mediaUrl} onCanPlay={() => setIsMediaReady(true)} className="hidden" />

        <div className="text-center animate-pop-in">
          <div className="flex items-center justify-center gap-3 mb-2">
            <TrophyIcon className="w-10 h-10 text-yellow-400" />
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

          <div className="mt-3 inline-flex items-center gap-2 px-4 py-2 rounded-full bg-brand-primary/50">
            {isCompleted ? (
              <>
                <CheckCircleIcon className="w-5 h-5 text-green-400" />
                <span className="text-green-400 font-semibold text-sm">Item Completed!</span>
              </>
            ) : (
              <>
                <ClockIcon className="w-5 h-5 text-yellow-400" />
                <span className="text-yellow-400 font-semibold text-sm">
                  Need {vaultMetadata.completion_rules.accuracy_pct_threshold}% to complete
                </span>
              </>
            )}
            {hintsUsed > 0 && (
              <span className="text-brand-text-dim text-xs ml-2">({hintsUsed} hints)</span>
            )}
          </div>
        </div>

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

        <div className="flex justify-center gap-4 pt-2">
          <button onClick={handleStartOver} className="px-6 py-2 bg-brand-accent text-brand-primary font-bold rounded-md hover:bg-sky-400 transition-all transform hover:scale-105">
            Practice Again
          </button>
          <button onClick={onReset} className="px-6 py-2 bg-gray-600 hover:bg-gray-500 rounded-md font-semibold transition-colors">
            Back to Vault
          </button>
        </div>
      </div>
    );
  }

  const MediaPlayerControls = (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <button onClick={togglePlayPause} className={`shrink-0 p-2 bg-brand-primary text-brand-accent rounded-full hover:bg-sky-900/50 transition-colors focus:outline-none focus:ring-2 focus:ring-brand-accent ${isPlaying ? 'animate-pulse-glow' : ''}`} aria-label={isPlaying ? 'Pause media' : 'Play media'}>
          {isPlaying ? <PauseIcon className="w-5 h-5" /> : <PlayIcon className="w-5 h-5" />}
        </button>
        <div className="flex items-center gap-2 w-full">
          <span className="text-xs font-mono text-brand-text-dim tabular-nums">{formatSegmentTime(segmentTime)}</span>
          <div ref={progressBarRef} onClick={handleSeek} className="w-full h-2 bg-brand-primary rounded-full cursor-pointer group" role="progressbar" aria-valuemin={0} aria-valuemax={segmentDuration} aria-valuenow={segmentTime}>
            <div className="h-full bg-brand-accent rounded-full relative" style={{ width: `${segmentDuration > 0 ? (segmentTime / segmentDuration) * 100 : 0}%` }}>
              <div className="absolute right-0 top-1/2 -translate-y-1/2 w-3 h-3 bg-white rounded-full opacity-0 group-hover:opacity-100 transition-all pointer-events-none -mr-1.5 group-hover:scale-150"></div>
            </div>
          </div>
          <span className="text-xs font-mono text-brand-text-dim tabular-nums">{formatSegmentTime(segmentDuration)}</span>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={toggleMute} className="p-1.5 hover:bg-brand-primary rounded-full text-brand-text-dim hover:text-white transition-colors" aria-label={isMuted || volume === 0 ? 'Unmute' : 'Mute'}>
            {isMuted || volume === 0 ? <SpeakerXMarkIcon className="w-5 h-5" /> : <SpeakerWaveIcon className="w-5 h-5" />}
          </button>
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={volume}
            onChange={handleVolumeChange}
            className="w-20 md:w-24 h-2 bg-brand-primary rounded-lg appearance-none cursor-pointer accent-brand-accent"
            aria-label="Volume control"
          />
        </div>
      </div>
      <div className="text-center text-xs text-brand-text-dim font-mono">
        <kbd className="px-1.5 py-0.5 border border-gray-600 bg-brand-primary rounded">Alt+R</kbd> Replay
        <kbd className="ml-2 px-1.5 py-0.5 border border-gray-600 bg-brand-primary rounded">Alt+&larr;/&rarr;</kbd> Seek
        <kbd className="ml-2 px-1.5 py-0.5 border border-gray-600 bg-brand-primary rounded">Alt+/</kbd> Hint
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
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
            `Could not decode audio file "${vaultItem.audio_file}" (media error ${code ?? 'unknown'}). If this is an .m4a file on Linux, re-import from YouTube (downloads .webm Opus) or install gstreamer1.0-libav.`
          );
        }}
        className="hidden"
      />
      {mediaError && (
        <div className="p-3 rounded-md bg-red-900/50 border border-red-500 text-sm text-red-200">
          {mediaError}
        </div>
      )}

      <div className="w-full bg-brand-primary rounded-full h-2.5">
        <div
          className="bg-brand-accent h-2.5 rounded-full transition-all duration-300 ease-out"
          style={{ width: `${((currentIndex + 1) / practiceSet.items.length) * 100}%` }}>
        </div>
      </div>

      <div className="flex justify-between items-center text-brand-text-dim">
        <h2 className="text-xl font-bold text-white truncate pr-4" title={practiceSet.name}>
          {vaultMetadata.folder_display_name} - {vaultItem.id}
        </h2>
        <div className="flex items-center gap-2 sm:gap-4">
          <div className="flex items-center gap-1 sm:gap-2">
            <label htmlFor="playback-speed" className="sr-only">Playback Speed</label>
            <span className="text-brand-text-dim text-xs">Speed</span>
            <select
              id="playback-speed"
              value={playbackSpeed}
              onChange={handleSpeedChange}
              className="bg-brand-secondary text-sm rounded-md p-1 border border-transparent hover:border-gray-600 focus:ring-1 focus:ring-brand-accent focus:outline-none"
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
            className={`flex items-center gap-1 px-1.5 py-1 rounded text-xs transition-colors ${
              volumeBoost > 1
                ? 'bg-amber-500/20 text-amber-400 border border-amber-500/50'
                : 'bg-brand-secondary text-brand-text-dim border border-transparent hover:border-gray-600'
            }`}
            title={`Volume Boost: ${volumeBoost}x (click to cycle)`}
          >
            <SignalIcon className="w-3.5 h-3.5" />
            <span>{volumeBoost}x</span>
          </button>
          <button
            onClick={() => setShowAudioSettings(prev => !prev)}
            className="flex items-center gap-1 px-2 py-1 rounded text-xs bg-brand-secondary text-brand-text-dim hover:text-white border border-transparent hover:border-gray-600 transition-colors"
            title="Audio settings"
          >
            <span>Audio settings</span>
            <ChevronDownIcon className={`w-4 h-4 transition-transform ${showAudioSettings ? 'rotate-180' : ''}`} />
          </button>
          <div className="font-semibold text-lg text-white tabular-nums">{currentIndex + 1} / {practiceSet.items.length}</div>
        </div>
      </div>

      {showAudioSettings && (
        <div className="flex flex-wrap items-center gap-4 bg-brand-secondary p-3 rounded-md">
          <div className="flex items-center gap-2">
            <label htmlFor="correct-sound" className="text-xs text-brand-text-dim">Correct Sound</label>
            <CheckIcon className="w-4 h-4 text-brand-success shrink-0" />
            <select
              id="correct-sound"
              value={correctSound}
              onChange={(e) => setCorrectSound(e.target.value as CorrectSoundName)}
              className="bg-brand-primary text-sm rounded-md p-1 border border-transparent hover:border-gray-600 focus:ring-1 focus:ring-brand-accent focus:outline-none"
            >
              {Object.entries(correctSoundOptions).map(([key, { name }]) => (
                <option key={key} value={key}>{name}</option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="incorrect-sound" className="text-xs text-brand-text-dim">Incorrect Sound</label>
            <XMarkIcon className="w-4 h-4 text-brand-error shrink-0" />
            <select
              id="incorrect-sound"
              value={incorrectSound}
              onChange={(e) => setIncorrectSound(e.target.value as IncorrectSoundName)}
              className="bg-brand-primary text-sm rounded-md p-1 border border-transparent hover:border-gray-600 focus:ring-1 focus:ring-brand-accent focus:outline-none"
            >
              {Object.entries(incorrectSoundOptions).map(([key, { name }]) => (
                <option key={key} value={key}>{name}</option>
              ))}
            </select>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-4">
          <div className="bg-brand-secondary p-6 rounded-lg shadow-lg">
            <div className="mb-4 space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-sm text-brand-text-dim">{isEnglishMode ? 'Listen and type what you hear:' : 'Listen and type the Hanzi:'}</p>
                {hintText && (
                  <button onClick={handleShowHint} className="flex items-center gap-2 text-sm text-brand-text-dim hover:text-brand-accent transition-colors" title="Toggle Hint (Alt + /)">
                    {showHint ? <EyeSlashIcon className="w-5 h-5" /> : <EyeIcon className="w-5 h-5" />}
                    <span>{showHint ? 'Hide' : 'Show'} {currentItem.translation ? (isEnglishMode ? 'Translation' : 'Vietnamese') : 'Hint'}</span>
                    {hintsUsed > 0 && <span className="text-xs bg-yellow-600 text-white px-2 py-1 rounded-full">{hintsUsed}</span>}
                  </button>
                )}
              </div>

              {MediaPlayerControls}

              {showHint && hintText && (
                <div className="animate-fade-in bg-brand-primary/50 p-4 rounded-md">
                  <p className="text-2xl text-white font-semibold">{hintText}</p>
                </div>
              )}
            </div>

            <textarea ref={textareaRef} value={userInput} onChange={(e) => setUserInput(e.target.value)} placeholder={isEnglishMode ? 'Type English dictation here...' : 'Type Chinese dictation here...'} disabled={isCorrect || showAnswer} rows={3}
              className={`w-full bg-brand-primary border rounded-md p-3 text-lg text-brand-text placeholder-brand-text-dim focus:outline-none resize-y transition-all duration-200 ${textareaBorderClass} disabled:bg-gray-800/50 disabled:text-gray-400 disabled:cursor-not-allowed`}
            />
          </div>

          {(youtubeUrl || diff) && (
            <div className="bg-brand-secondary p-6 rounded-lg shadow-lg space-y-4 min-h-[260px] flex flex-col items-center justify-center animate-fade-in">
              {youtubeUrl && <YoutubeEmbed youtubeUrl={youtubeUrl} isSmall={!!diff} />}

              {diff && (
                <div ref={feedbackRef} className={`w-full space-y-4 animate-pop-in ${youtubeUrl ? 'mt-4' : ''}`}>
                  <div className={`flex items-center gap-3 p-3 rounded-md ${isCorrect ? 'bg-green-900/50 text-brand-success' : 'bg-red-900/50 text-brand-error'}`}>
                    {isCorrect ? <AnimatedCheckIcon className="w-7 h-7" /> : <AnimatedXMarkIcon className="w-7 h-7" />}
                    <span className="text-xl font-bold">{isCorrect ? 'Correct!' : 'Needs improvement'}</span>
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

                  <div className="pt-2">
                    <button onClick={() => {
                      if (!showAnswer && !correctionViewedItems.has(currentIndex)) {
                        setHintsUsed(prev => prev + 1);
                        setCorrectionViewedItems(prev => new Set(prev).add(currentIndex));
                      }
                      setShowAnswer(!showAnswer);
                    }} className="flex justify-between items-center w-full text-left p-2 rounded-md hover:bg-brand-primary">
                      <span className="font-semibold text-brand-text-dim">{showAnswer ? 'Hide' : 'Show'} {isEnglishMode ? 'Full Answer' : 'Full Answer & Pinyin'}</span>
                      <ChevronDownIcon className={`w-5 h-5 transition-transform ${showAnswer ? 'rotate-180' : ''}`} />
                    </button>
                    <div className={`overflow-hidden transition-all duration-500 ease-in-out ${showAnswer ? 'max-h-96' : 'max-h-0'}`}>
                      <div className="mt-2 p-4 bg-brand-primary rounded-md space-y-3 border-l-4 border-brand-accent">
                        <div>
                          <p className="text-sm font-semibold text-brand-text-dim uppercase tracking-wider">Correct Answer</p>
                          <p className="text-xl text-white font-semibold">{currentItem.text}</p>
                        </div>
                        {currentItem.reading && (
                          <div>
                            <p className="text-sm font-semibold text-brand-text-dim uppercase tracking-wider">Pinyin</p>
                            <p className="text-md text-brand-text-dim font-mono">{currentItem.reading}</p>
                          </div>
                        )}
                        {currentItem.translation && (
                          <div>
                            <p className="text-sm font-semibold text-brand-text-dim uppercase tracking-wider">Vietnamese Translation</p>
                            <p className="text-lg text-white font-semibold">{currentItem.translation}</p>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex justify-between items-center pt-2">
            <button onClick={onReset} className="px-4 py-2 bg-gray-600 hover:bg-gray-500 rounded-md font-semibold transition-colors text-sm">
              &larr; Back to Vault
            </button>
            {isCorrect || showAnswer ? (
              <button onClick={handleNext} className="px-8 py-3 bg-linear-to-r from-sky-400 to-brand-accent text-brand-primary font-bold rounded-md hover:from-sky-500 hover:to-sky-400 transition-all transform hover:scale-105">
                {currentIndex === practiceSet.items.length - 1 ? 'Finish' : 'Next'}
              </button>
            ) : (
              <button onClick={handleCheckAnswer} disabled={!userInput || isChecking} className="w-44 px-8 py-3 bg-linear-to-r from-sky-400 to-brand-accent text-brand-primary font-bold rounded-md hover:from-sky-500 hover:to-sky-400 disabled:bg-none disabled:bg-gray-600 disabled:text-gray-400 disabled:cursor-wait transition-all transform hover:scale-105">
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

        <div className="order-first lg:order-last lg:col-span-1">
          <div className="bg-brand-secondary rounded-lg shadow-lg p-4 sticky top-6">
            <h3 className="text-lg font-bold text-white mb-3 px-2">Practice Items</h3>
            <div className="space-y-2 max-h-[calc(100vh-16rem)] overflow-y-auto pr-2">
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
