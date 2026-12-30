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
  PlayIcon,
  EyeIcon,
  PauseIcon,
  TrophyIcon,
  SpeakerWaveIcon,
  SpeakerXMarkIcon,
  SpinnerIcon,
  ClockIcon,
  CheckCircleIcon,
  SignalIcon,
  ArrowLeftIcon,
  Cog6ToothIcon
} from './icons';
import { playSound, correctSoundOptions, incorrectSoundOptions, CorrectSoundName, IncorrectSoundName } from '../assets/sounds';
import { recordPracticeSession } from '../services/activityService';
import type { HodoiSession } from '../services/hodoiAuth';
import { enqueueActivity, flushActivityQueue, newCompletionId } from '../services/activitySync';
import { useI18n } from '../i18n';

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

const DRAFT_SAVE_DEBOUNCE_MS = 3500;

interface VaultPracticeViewProps {
  practiceSet: PracticeSet;
  mediaUrl: string | null;
  youtubeUrl: string;
  vaultMetadata: VaultMetadata;
  vaultItem: VaultItem;
  vaultHandle: VaultHandle;
  session: HodoiSession | null;
  onActivityQueued: () => void;
  onReset: () => void;
  onUpdateVaultMetadata: (updatedMetadata: VaultMetadata) => void;
  onSwitchToListen: () => void;
  startFresh?: boolean;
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
  const { t } = useI18n();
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

  const displayText = item.text;
  const isMasked = !isRevealed && !isCompleted;
  const hasSecondary = Boolean(item.reading || item.translation);

  return (
    <div data-cue-index={index} className="relative">
      <button
        onClick={handleSelectClick}
        className={`group w-full text-left flex items-start gap-2.5 p-2.5 rounded-xl transition-all duration-200 border ${
          isCurrent
            ? 'glass-pill text-brand-text'
            : isCompleted
            ? 'border-transparent text-brand-text hover:bg-white/[0.06]'
            : 'border-transparent text-brand-text-dim opacity-70 hover:opacity-100 hover:bg-white/[0.06]'
        }`}
      >
        <span className={`shrink-0 w-7 h-7 flex items-center justify-center rounded-lg font-mono text-[11px] ${
          isCurrent ? 'bg-white text-black font-bold' : 'glass-well text-brand-text-dim'
        }`}>
          {String(index + 1).padStart(2, '0')}
        </span>
        <span className="flex-1 min-w-0">
          <span className="block font-mono text-[11px] text-brand-text-dim">{formatCueTime(item.startTime)}</span>
          <span
            className={`block text-sm transition-all duration-200 ${
              isMasked
                ? 'truncate filter blur-sm text-transparent bg-linear-to-r from-brand-text-dim to-brand-text bg-clip-text select-none'
                : `truncate group-hover:whitespace-normal group-hover:break-words ${isCurrent ? 'text-brand-text font-medium' : 'text-brand-text'}`
            }`}
            title={isMasked ? t('practice.clickEyeToReveal') : undefined}
          >
            {displayText}
          </span>
          {!isMasked && hasSecondary && (
            <span className="grid grid-rows-[0fr] opacity-0 transition-[grid-template-rows,opacity] duration-200 ease-out group-hover:grid-rows-[1fr] group-hover:opacity-100">
              <span className="overflow-hidden block">
                {item.reading && (
                  <span className="block pt-1 text-[11px] font-mono text-brand-text-dim leading-snug">
                    {item.reading}
                  </span>
                )}
                {item.translation && (
                  <span className="block pt-0.5 text-xs text-brand-accent leading-snug">
                    {item.translation}
                  </span>
                )}
              </span>
            </span>
          )}
        </span>
        {isMasked && (
          <span
            onClick={handleRevealClick}
            role="button"
            tabIndex={0}
            onKeyDown={handleRevealKeyDown}
            className="shrink-0 p-1 hover:bg-white/10 rounded-md text-brand-text-dim hover:text-white transition-colors cursor-pointer"
            title={t('practice.revealHint')}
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
  onSwitchToListen,
  startFresh = false
}) => {
  const { t } = useI18n();
  const videoId = vaultItem.youtube_video_id;
  const initialDraft = !startFresh
    && vaultItem.draft
    && vaultItem.draft.total_blocks === practiceSet.items.length
    && vaultItem.draft.total_blocks > 0
    ? vaultItem.draft
    : null;
  const initialAnsweredIndices = initialDraft
    ? Array.from(new Set(
        initialDraft.answered_indices.filter(
          index => Number.isInteger(index) && index >= 0 && index < practiceSet.items.length
        )
      ))
    : [];
  const hasLocalAudio = Boolean(mediaUrl);
  const [mediaMode, setMediaMode] = useState<'video' | 'audio'>(() =>
    videoId ? 'video' : 'audio'
  );
  const [showVideo, setShowVideo] = useState(true);
  const [ytReady, setYtReady] = useState(false);
  const [ytError, setYtError] = useState<string | null>(null);

  const [currentIndex, setCurrentIndex] = useState(() => (
    initialDraft
      ? Math.max(0, Math.min(Math.floor(initialDraft.current_index), practiceSet.items.length - 1))
      : 0
  ));
  const [userInput, setUserInput] = useState('');
  const [diff, setDiff] = useState<DiffSegment[] | null>(null);
  const [isCorrect, setIsCorrect] = useState(false);
  const [answeredCorrectly, setAnsweredCorrectly] = useState<Set<number>>(() => new Set(initialAnsweredIndices));
  const [correctCount, setCorrectCount] = useState(() => initialAnsweredIndices.length);
  const [showAnswer, setShowAnswer] = useState(false);
  const [isFinished, setIsFinished] = useState(false);
  const [inputStatus, setInputStatus] = useState<'default' | 'correct' | 'incorrect'>('default');
  const [isChecking, setIsChecking] = useState(false);
  const [hintsUsed, setHintsUsed] = useState(() => (
    initialDraft ? Math.max(0, Math.floor(initialDraft.hints_used)) : 0
  ));
  const [correctionViewedItems, setCorrectionViewedItems] = useState(new Set<number>());
  const [practiceItemRevealed, setPracticeItemRevealed] = useState(new Set<number>());
  const [showAudioSettings, setShowAudioSettings] = useState(false);

  const [isMuted, setIsMuted] = useState(() => readStoredBool('dictation-isMuted', false));
  const [volume, setVolume] = useState(() => readStoredNumber('dictation-volume', 1, 0, 1));
  const [volumeBoost, setVolumeBoost] = useState(() => readStoredNumber('dictation-volumeBoost', 1, 1, 2));
  const [playbackSpeed, setPlaybackSpeed] = useState(() => readStoredNumber('dictation-playbackSpeed', 1, 0.5, 2));
  const [correctSound, setCorrectSound] = useState<CorrectSoundName>(() => {
    try {
      const saved = localStorage.getItem('dictation-correctSound') as CorrectSoundName | null;
      if (saved && saved in correctSoundOptions) return saved;
    } catch {
      // Ignore storage failures.
    }
    return 'chime';
  });
  const [incorrectSound, setIncorrectSound] = useState<IncorrectSoundName>(() => {
    try {
      const saved = localStorage.getItem('dictation-incorrectSound') as IncorrectSoundName | null;
      if (saved && saved in incorrectSoundOptions) return saved;
    } catch {
      // Ignore storage failures.
    }
    return 'buzz';
  });

  const [isPlaying, setIsPlaying] = useState(false);
  const [segmentTime, setSegmentTime] = useState(0);
  const [isMediaReady, setIsMediaReady] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);

  const mediaRef = useRef<HTMLAudioElement>(null);
  const ytPlayerRef = useRef<YoutubeDictationPlayerHandle>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);
  const progressFillRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const cueListRef = useRef<HTMLDivElement>(null);
  const settingsMenuRef = useRef<HTMLDivElement>(null);
  const playRequestRef = useRef(0);
  const ytSeekPendingRef = useRef<{ until: number; target: number } | null>(null);
  const draftSaveTimerRef = useRef<number | null>(null);
  const pendingDraftMetaRef = useRef<VaultMetadata | null>(null);
  const lastSavedDraftSigRef = useRef<string>(
    initialDraft
      ? `${initialDraft.current_index}|${initialDraft.hints_used}|${initialDraft.answered_indices.join(',')}`
      : ''
  );

  const currentItem = practiceSet.items[currentIndex];
  const isEnglishMode = practiceSet.language === 'english';
  const correctAnswer = currentItem?.text || '';

  const practiceStartTime = useRef<Date | null>(null);
  const practiceSessionStartTime = useRef<Date | null>(null);
  const accumulatedTime = useRef(initialDraft ? Math.max(0, initialDraft.accumulated_time_sec) : 0);
  const isTrackingTime = useRef(false);
  const completionIdRef = useRef(newCompletionId());

  const draftStateRef = useRef({
    currentIndex,
    answeredCorrectly,
    hintsUsed,
    isFinished,
    vaultMetadata,
  });
  draftStateRef.current = {
    currentIndex,
    answeredCorrectly,
    hintsUsed,
    isFinished,
    vaultMetadata,
  };

  const draftContextRef = useRef({
    totalBlocks: practiceSet.items.length,
    itemId: vaultItem.id,
    vaultHandle,
    onUpdateVaultMetadata,
  });
  draftContextRef.current = {
    totalBlocks: practiceSet.items.length,
    itemId: vaultItem.id,
    vaultHandle,
    onUpdateVaultMetadata,
  };

  const cancelPendingDraftWrite = useCallback(() => {
    if (draftSaveTimerRef.current !== null) {
      window.clearTimeout(draftSaveTimerRef.current);
      draftSaveTimerRef.current = null;
    }
    pendingDraftMetaRef.current = null;
  }, []);

  const flushPendingDraftWrite = useCallback(() => {
    if (draftSaveTimerRef.current !== null) {
      window.clearTimeout(draftSaveTimerRef.current);
      draftSaveTimerRef.current = null;
    }
    const pending = pendingDraftMetaRef.current;
    if (!pending) return;
    pendingDraftMetaRef.current = null;
    const context = draftContextRef.current;
    VaultService.saveVaultMetadata(context.vaultHandle, pending).catch((error) => {
      console.error('Error saving dictation draft:', error);
    });
  }, []);

  const persistDraft = useCallback((
    overrides?: {
      currentIndex?: number;
      answeredCorrectly?: Set<number>;
      hintsUsed?: number;
    },
    immediate = false
  ) => {
    const state = draftStateRef.current;
    if (state.isFinished) return;

    const nextIndex = overrides?.currentIndex ?? state.currentIndex;
    const nextAnswered = overrides?.answeredCorrectly ?? state.answeredCorrectly;
    const nextHints = overrides?.hintsUsed ?? state.hintsUsed;
    if (!(nextIndex > 0 || nextAnswered.size > 0 || nextHints > 0)) return;

    const sortedAnswered = Array.from(nextAnswered).sort((a, b) => a - b);
    const sig = `${nextIndex}|${nextHints}|${sortedAnswered.join(',')}`;
    if (sig === lastSavedDraftSigRef.current && !pendingDraftMetaRef.current) {
      return;
    }

    const context = draftContextRef.current;
    const liveSegment = isTrackingTime.current && practiceStartTime.current
      ? Math.max(0, (Date.now() - practiceStartTime.current.getTime()) / 1000)
      : 0;
    const elapsedSec = Math.max(0, accumulatedTime.current + liveSegment);
    const updated = VaultService.updateItemDraft(state.vaultMetadata, context.itemId, {
      current_index: nextIndex,
      total_blocks: context.totalBlocks,
      answered_indices: sortedAnswered,
      hints_used: nextHints,
      accumulated_time_sec: elapsedSec,
      updated_at: new Date().toISOString(),
    });

    draftStateRef.current = {
      ...state,
      currentIndex: nextIndex,
      answeredCorrectly: nextAnswered,
      hintsUsed: nextHints,
      vaultMetadata: updated,
    };
    lastSavedDraftSigRef.current = sig;
    context.onUpdateVaultMetadata(updated);
    pendingDraftMetaRef.current = updated;

    if (immediate) {
      flushPendingDraftWrite();
      return;
    }

    if (draftSaveTimerRef.current !== null) {
      window.clearTimeout(draftSaveTimerRef.current);
    }
    draftSaveTimerRef.current = window.setTimeout(() => {
      flushPendingDraftWrite();
    }, DRAFT_SAVE_DEBOUNCE_MS);
  }, [flushPendingDraftWrite]);

  useEffect(() => {
    if (!startFresh || !vaultItem.draft) return;
    const updated = VaultService.clearItemDraft(vaultMetadata, vaultItem.id);
    if (updated === vaultMetadata) return;
    lastSavedDraftSigRef.current = '';
    onUpdateVaultMetadata(updated);
    VaultService.saveVaultMetadata(vaultHandle, updated).catch((error) => {
      console.error('Error clearing dictation draft:', error);
    });
  }, []);

  useEffect(() => {
    const handleBeforeUnload = () => persistDraft(undefined, true);
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      persistDraft(undefined, true);
      flushPendingDraftWrite();
    };
  }, [persistDraft, flushPendingDraftWrite]);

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
    if (!showAudioSettings) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (settingsMenuRef.current && !settingsMenuRef.current.contains(event.target as Node)) {
        setShowAudioSettings(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowAudioSettings(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [showAudioSettings]);

  useEffect(() => {
    if (!isFinished) {
      textareaRef.current?.focus();
    }
  }, [currentIndex, isFinished]);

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
    if (progressFillRef.current) progressFillRef.current.style.width = '0%';
    setSegmentTime(0);
    if (mediaMode === 'video') {
      if (!videoId) return;
      playRequestRef.current += 1;
      ytSeekPendingRef.current = { until: performance.now() + 900, target: currentItem.startTime };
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
    setSegmentTime(0);
    ytSeekPendingRef.current = { until: performance.now() + 900, target: currentItem.startTime };
    ytPlayerRef.current?.playSegment(currentItem.startTime, currentItem.endTime);
  }, [mediaMode, ytReady, isFinished, currentItem]);

  useEffect(() => {
    if (!isPlaying || isFinished || !currentItem) return;

    let rafId = 0;
    let lastRawYt = -1;
    let anchorYt = currentItem.startTime;
    let anchorWall = performance.now();
    let lastRenderedTenth = -1;

    const updateProgressDisplay = (elapsed: number, totalDuration: number, force = false) => {
      const fill = progressFillRef.current;
      if (fill && totalDuration > 0) {
        const pct = Math.min(100, Math.max(0, (elapsed / totalDuration) * 100));
        fill.style.width = `${pct}%`;
      }
      const tenth = Math.floor(elapsed * 10);
      if (force || tenth !== lastRenderedTenth) {
        lastRenderedTenth = tenth;
        setSegmentTime(elapsed);
      }
    };

    const tick = () => {
      const startTime = currentItem.startTime;

      if (mediaMode === 'video') {
        const player = ytPlayerRef.current;
        if (!player) {
          rafId = requestAnimationFrame(tick);
          return;
        }
        const endTime = currentItem.endTime;
        if (!Number.isFinite(endTime)) return;

        const rawNow = player.getCurrentTime();
        const stopAt = endTime - startTime > 0.15 ? endTime - 0.02 : endTime;
        const pendingSeek = ytSeekPendingRef.current;
        if (pendingSeek) {
          const nearTarget = Math.abs(rawNow - pendingSeek.target) <= 0.75;
          const insideSegment = rawNow >= startTime - 0.25 && rawNow < stopAt;
          if (nearTarget || insideSegment) {
            ytSeekPendingRef.current = null;
            lastRawYt = rawNow;
            anchorYt = rawNow;
            anchorWall = performance.now();
          } else if (performance.now() < pendingSeek.until) {
            rafId = requestAnimationFrame(tick);
            return;
          } else {
            ytSeekPendingRef.current = null;
            lastRawYt = rawNow;
            anchorYt = rawNow;
            anchorWall = performance.now();
          }
        }

        const nowMs = performance.now();
        if (lastRawYt < 0 || Math.abs(rawNow - lastRawYt) > 0.005) {
          lastRawYt = rawNow;
          anchorYt = rawNow;
          anchorWall = nowMs;
        }
        const totalDur = Math.max(0, endTime - startTime);
        const smoothNow = anchorYt + ((nowMs - anchorWall) / 1000) * playbackSpeed;
        const effectiveNow = Math.min(endTime, Math.max(rawNow, smoothNow));
        const elapsed = Math.max(0, Math.min(totalDur, effectiveNow - startTime));
        updateProgressDisplay(elapsed, totalDur);

        if (rawNow >= stopAt || (rawNow >= startTime - 0.25 && effectiveNow >= stopAt)) {
          updateProgressDisplay(totalDur, totalDur, true);
          player.pause();
          return;
        }

        rafId = requestAnimationFrame(tick);
        return;
      }

      const media = mediaRef.current;
      if (!media) {
        rafId = requestAnimationFrame(tick);
        return;
      }

      const endTime = currentItem.endTime ?? (Number.isFinite(media.duration) ? media.duration : undefined);
      if (endTime === undefined) {
        rafId = requestAnimationFrame(tick);
        return;
      }

      const totalDur = Math.max(0, endTime - startTime);
      const elapsed = Math.max(0, Math.min(totalDur, media.currentTime - startTime));
      updateProgressDisplay(elapsed, totalDur);

      const stopAt = endTime - startTime > 0.15 ? endTime - 0.02 : endTime;
      if (media.currentTime >= stopAt) {
        updateProgressDisplay(totalDur, totalDur, true);
        media.pause();
        return;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, isFinished, currentItem, mediaMode, playbackSpeed]);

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
      if (progressFillRef.current) progressFillRef.current.style.width = `${percentage * 100}%`;
      setSegmentTime(percentage * segmentDuration);
      return;
    }

    const media = mediaRef.current;
    if (!media) return;
    media.currentTime = newTime;
    if (progressFillRef.current) progressFillRef.current.style.width = `${percentage * 100}%`;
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
      let newSet = answeredCorrectly;
      if (!answeredCorrectly.has(currentIndex)) {
        newSet = new Set(answeredCorrectly).add(currentIndex);
        setAnsweredCorrectly(newSet);
        setCorrectCount(newSet.size);
      }
      setShowAnswer(true);
      persistDraft({ answeredCorrectly: newSet });
    } else {
      if (!isMuted) playSound('incorrect', incorrectSound);
      setInputStatus('incorrect');
    }
    setIsChecking(false);
  }, [userInput, correctAnswer, currentIndex, answeredCorrectly, isMuted, correctSound, incorrectSound, persistDraft]);

  const handleNext = () => {
    if (currentIndex < practiceSet.items.length - 1) {
      persistDraft({ currentIndex: currentIndex + 1 });
      setCurrentIndex(prev => prev + 1);
      resetQuestionState();
    } else {
      handleFinishPractice();
    }
  };

  const handleFinishPractice = useCallback(async () => {
    if (!practiceSessionStartTime.current || isFinished || draftStateRef.current.isFinished) return;
    cancelPendingDraftWrite();
    draftStateRef.current = { ...draftStateRef.current, isFinished: true };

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
    setInputStatus('default');
    playRequestRef.current += 1;
    if (mediaRef.current) mediaRef.current.pause();
    ytPlayerRef.current?.pause();
    setIsPlaying(false);
    if (progressFillRef.current) progressFillRef.current.style.width = '0%';
    setSegmentTime(0);
  };

  const handleStartOver = () => {
    cancelPendingDraftWrite();
    lastSavedDraftSigRef.current = '';
    const currentMetadata = draftStateRef.current.vaultMetadata;
    const updated = VaultService.clearItemDraft(currentMetadata, vaultItem.id);
    if (updated !== currentMetadata) {
      onUpdateVaultMetadata(updated);
      VaultService.saveVaultMetadata(vaultHandle, updated).catch((error) => {
        console.error('Error clearing dictation draft:', error);
      });
    }
    const emptyAnswered = new Set<number>();
    draftStateRef.current = {
      currentIndex: 0,
      answeredCorrectly: emptyAnswered,
      hintsUsed: 0,
      isFinished: false,
      vaultMetadata: updated,
    };
    setCurrentIndex(0);
    setCorrectCount(0);
    setAnsweredCorrectly(emptyAnswered);
    setIsFinished(false);
    setYtError(null);
    setHintsUsed(0);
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
    persistDraft({ currentIndex: index });
    setCurrentIndex(index);
    resetQuestionState();
  }, [currentIndex, playCurrentSegment, resetQuestionState, persistDraft]);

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

  useEffect(() => {
    const handleKeyPress = (event: KeyboardEvent) => {
      if (isChecking) return;
      if (event.altKey) {
        switch (event.key.toLowerCase()) {
          case 'r': event.preventDefault(); playCurrentSegment(); return;
          case 'arrowleft': event.preventDefault(); seekAudio(-1); return;
          case 'arrowright': event.preventDefault(); seekAudio(1); return;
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
  }, [isCorrect, showAnswer, handleCheckAnswer, handleNext, playCurrentSegment, seekAudio, isChecking]);

  let textareaBorderClass = 'border-white/10 focus:border-brand-accent/60 focus:ring-2 focus:ring-brand-accent/20';
  if (inputStatus === 'correct') textareaBorderClass = 'border-brand-success ring-2 ring-brand-success/30';
  else if (inputStatus === 'incorrect') textareaBorderClass = 'border-brand-error ring-2 ring-brand-error/30';

  const pauseMedia = () => {
    mediaRef.current?.pause();
    ytPlayerRef.current?.pause();
    setIsPlaying(false);
  };

  const handleLeavePractice = () => {
    persistDraft(undefined, true);
    pauseMedia();
    onReset();
  };

  const handleSwitchToListen = () => {
    persistDraft(undefined, true);
    pauseMedia();
    onSwitchToListen();
  };

  const handleShowAnswer = () => {
    if (!showAnswer && !correctionViewedItems.has(currentIndex)) {
      setHintsUsed(prev => prev + 1);
      setCorrectionViewedItems(prev => new Set(prev).add(currentIndex));
    }
    setShowAnswer(true);
  };

  if (isFinished) {
    const finalAccuracy = (correctCount / practiceSet.items.length) * 100;
    const updatedVaultItem = vaultMetadata.items.find(item => item.id === vaultItem.id);
    const isCompleted = updatedVaultItem?.status === 'completed';

    return (
      <div className="min-h-full flex items-center justify-center py-6">
        <div className="w-full max-w-xl rounded-2xl border border-white/[0.08] bg-white/[0.035] p-8 text-center space-y-5 shadow-2xl animate-pop-in">
          <div className="flex flex-col items-center gap-2">
            <TrophyIcon className="w-10 h-10 text-brand-warning" />
            <h2 className="text-2xl font-bold text-white">{t('practice.completeTitle')}</h2>
            <p className="text-brand-text-dim text-sm truncate max-w-full" title={practiceSet.name}>
              {vaultItem.title || vaultItem.id}
            </p>
          </div>
          <div className="flex items-center justify-center gap-4 text-lg">
            <span className="text-brand-success font-bold text-4xl">{finalAccuracy.toFixed(1)}%</span>
            <span className="text-brand-text-dim">•</span>
            <span className="text-brand-text">{t('practice.correctCount', { correct: correctCount, total: practiceSet.items.length })}</span>
          </div>

          <div className="inline-flex flex-wrap items-center justify-center gap-2 px-4 py-2 rounded-full bg-white/[0.04] border border-white/[0.08]">
            {isCompleted ? (
              <>
                <CheckCircleIcon className="w-5 h-5 text-brand-success" />
                <span className="text-brand-success font-semibold text-sm">{t('practice.itemCompleted')}</span>
              </>
            ) : (
              <>
                <ClockIcon className="w-5 h-5 text-brand-warning" />
                <span className="text-brand-warning font-semibold text-sm">
                  {t('practice.needThresholdPct', { threshold: vaultMetadata.completion_rules.accuracy_pct_threshold })}
                </span>
              </>
            )}
            <span className="text-brand-text-dim text-xs ml-1">{t('practice.hintsCount', { count: hintsUsed })}</span>
          </div>

          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <button
              onClick={handleSwitchToListen}
              className="px-6 py-2.5 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] font-semibold transition-colors text-white"
            >
              {t('practice.listenOnly')}
            </button>
            <button onClick={handleStartOver} className="px-6 py-2.5 rounded-full bg-white text-black font-semibold hover:bg-neutral-200 transition-colors">
              {t('vaultPanel.practiceAgain')}
            </button>
            <button onClick={handleLeavePractice} className="px-6 py-2.5 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] font-semibold transition-colors text-white">
              {t('practice.backToVault')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isVideoActive = mediaMode === 'video' && Boolean(videoId);
  const feedbackSurfaceClass = !diff
    ? 'bg-black/25 border-white/[0.06]'
    : isCorrect
    ? 'bg-emerald-950/35 border-emerald-500/30'
    : !showAnswer
    ? 'bg-rose-950/25 border-rose-500/30'
    : 'bg-black/40 border-brand-accent/35';

  const MediaPlayerControls = (
    <div className="flex items-center gap-3">
      <button
        onClick={togglePlayPause}
        className="shrink-0 w-9 h-9 flex items-center justify-center bg-brand-accent text-white rounded-full shadow-[0_6px_16px_-4px_rgba(235,84,50,0.65)] hover:scale-105 transition-transform focus:outline-none focus:ring-2 focus:ring-brand-accent"
        aria-label={isPlaying ? t('practice.pauseMedia') : t('practice.playMedia')}
      >
        {isPlaying ? <PauseIcon className="w-4 h-4" /> : <PlayIcon className="w-4 h-4 ml-0.5" />}
      </button>
      <span className="shrink-0 text-xs font-mono text-white/70 tabular-nums w-12 text-right">{formatSegmentTime(segmentTime)}</span>
      <div
        ref={progressBarRef}
        onClick={handleSeek}
        className="flex-1 min-w-0 h-1.5 bg-white/15 rounded-full cursor-pointer group"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={segmentDuration}
        aria-valuenow={segmentTime}
      >
        <div
          ref={progressFillRef}
          className="h-full bg-brand-accent rounded-full relative"
          style={{ width: `${segmentDuration > 0 ? Math.min(100, Math.max(0, (segmentTime / segmentDuration) * 100)) : 0}%` }}
        >
          <div className="absolute right-0 top-1/2 -translate-y-1/2 w-2.5 h-2.5 bg-white rounded-full shadow transition-transform pointer-events-none -mr-1 group-hover:scale-125"></div>
        </div>
      </div>
      <span className="shrink-0 text-xs font-mono text-white/70 tabular-nums w-12">{formatSegmentTime(segmentDuration)}</span>
      <div className="shrink-0 flex items-center gap-2">
        <button
          onClick={toggleMute}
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
          onChange={handleVolumeChange}
          className="w-16 md:w-20 h-1 bg-white/20 rounded-full appearance-none cursor-pointer accent-brand-accent"
          aria-label={t('practice.volumeControl')}
        />
        <select
          id="playback-speed"
          value={playbackSpeed}
          onChange={handleSpeedChange}
          className="bg-white/10 text-xs rounded-xl px-2 py-1 border border-white/15 hover:border-white/30 focus:border-brand-accent focus:outline-none text-white"
          aria-label={t('practice.playbackSpeed')}
        >
          <option value="0.25">0.25x</option>
          <option value="0.5">0.5x</option>
          <option value="0.75">0.75x</option>
          <option value="1">1x</option>
          <option value="1.25">1.25x</option>
          <option value="1.5">1.5x</option>
          <option value="2">2x</option>
        </select>
        {mediaMode === 'audio' && (
          <button
            onClick={cycleVolumeBoost}
            className={`flex items-center gap-1 px-2 py-1 rounded-xl text-xs transition-colors border ${
              volumeBoost > 1
                ? 'bg-amber-500/20 text-amber-300 border-amber-400/40'
                : 'bg-white/10 text-white/80 border-white/15 hover:border-white/30'
            }`}
            title={t('practice.volumeBoostHint', { boost: volumeBoost })}
            aria-label={t('practice.volumeBoostHint', { boost: volumeBoost })}
          >
            <SignalIcon className="w-3.5 h-3.5" />
            <span>{volumeBoost}x</span>
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex flex-col gap-3 lg:h-full lg:min-h-0 max-w-[1440px] mx-auto w-full">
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
      {mediaError && (
        <div className="shrink-0 p-3 rounded-2xl bg-rose-950/40 border border-rose-500/40 text-sm text-rose-200">
          {mediaError}
        </div>
      )}

      <div className="flex flex-col gap-2 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              onClick={handleLeavePractice}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl glass-card text-xs font-medium text-brand-text-dim hover:text-brand-text transition-colors shrink-0"
            >
              <ArrowLeftIcon className="w-4 h-4" />
              {t('practice.backToVault')}
            </button>
            <h2 className="text-sm sm:text-base font-semibold text-brand-text truncate" title={practiceSet.name}>
              {vaultItem.title || vaultItem.id}
            </h2>
            <span className="shrink-0 rounded-full glass-well px-2.5 py-0.5 font-mono text-xs font-semibold text-brand-accent tabular-nums">
              {String(currentIndex + 1).padStart(2, '0')} / {practiceSet.items.length}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center rounded-xl glass-well p-0.5 text-xs">
              <button
                type="button"
                aria-current="page"
                className="px-3 py-1 rounded-lg font-semibold glass-pill text-brand-text"
              >
                {t('practice.dictationTab')}
              </button>
              <button
                type="button"
                onClick={handleSwitchToListen}
                title={t('practice.listenHintTitle')}
                className="px-3 py-1 rounded-lg font-medium text-brand-text-dim hover:text-brand-text transition-colors"
              >
                {t('practice.listenOnly')}
              </button>
            </div>

            <div className="relative" ref={settingsMenuRef}>
              <button
                type="button"
                onClick={() => setShowAudioSettings(prev => !prev)}
                aria-expanded={showAudioSettings}
                aria-label={t('practice.audioSettings')}
                title={t('practice.audioSettings')}
                className={`w-8 h-8 rounded-xl flex items-center justify-center transition-all border ${
                  showAudioSettings
                    ? 'bg-brand-accent text-white border-brand-accent shadow-[0_6px_16px_-6px_rgba(235,84,50,0.55)]'
                    : 'glass-card text-brand-text-dim hover:text-brand-text'
                }`}
              >
                <Cog6ToothIcon className="w-4 h-4" />
              </button>
              {showAudioSettings && (
                <div className="absolute right-0 top-full mt-2 z-30 w-72 rounded-2xl glass-modal p-4 space-y-3.5">
                  {(isVideoActive || (videoId && hasLocalAudio)) && (
                    <div className="space-y-2.5 pb-3 border-b border-white/[0.08]">
                      <div className="text-[10.5px] font-semibold uppercase tracking-wider text-brand-text-dim">
                        {t('practice.displayOptions')}
                      </div>
                      {videoId && hasLocalAudio && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs text-brand-text-dim">{t('practice.video')} / {t('practice.audio')}</span>
                          <div className="flex items-center rounded-lg glass-well p-0.5 text-xs">
                            <button
                              type="button"
                              onClick={() => handleMediaModeChange('video')}
                              className={`px-2.5 py-1 rounded-md font-semibold transition-all ${
                                mediaMode === 'video' ? 'glass-pill text-brand-text' : 'text-brand-text-dim hover:text-brand-text'
                              }`}
                            >
                              {t('practice.video')}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMediaModeChange('audio')}
                              className={`px-2.5 py-1 rounded-md font-semibold transition-all ${
                                mediaMode === 'audio' ? 'glass-pill text-brand-text' : 'text-brand-text-dim hover:text-brand-text'
                              }`}
                            >
                              {t('practice.audio')}
                            </button>
                          </div>
                        </div>
                      )}
                      {isVideoActive && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs text-brand-text-dim">{showVideo ? t('practice.hideVideo') : t('practice.showVideo')}</span>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={showVideo}
                            onClick={() => setShowVideo(prev => !prev)}
                            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                              showVideo ? 'bg-brand-accent' : 'bg-white/15'
                            }`}
                          >
                            <span
                              className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
                                showVideo ? 'translate-x-4.5' : 'translate-x-1'
                              }`}
                            />
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="space-y-2.5">
                    <div className="text-[10.5px] font-semibold uppercase tracking-wider text-brand-text-dim">
                      {t('practice.soundOptions')}
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="correct-sound" className="text-xs text-brand-text-dim">{t('practice.correctSound')}</label>
                      <div className="flex items-center gap-2">
                        <CheckIcon className="w-4 h-4 text-brand-success shrink-0" />
                        <select
                          id="correct-sound"
                          value={correctSound}
                          onChange={(e) => setCorrectSound(e.target.value as CorrectSoundName)}
                          className="glass-input text-xs rounded-lg px-2 py-1 focus:ring-1 focus:ring-brand-accent focus:outline-none text-brand-text"
                        >
                          {Object.entries(correctSoundOptions).map(([key, { name }]) => (
                            <option key={key} value={key}>{name}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="incorrect-sound" className="text-xs text-brand-text-dim">{t('practice.incorrectSound')}</label>
                      <div className="flex items-center gap-2">
                        <XMarkIcon className="w-4 h-4 text-brand-error shrink-0" />
                        <select
                          id="incorrect-sound"
                          value={incorrectSound}
                          onChange={(e) => setIncorrectSound(e.target.value as IncorrectSoundName)}
                          className="glass-input text-xs rounded-lg px-2 py-1 focus:ring-1 focus:ring-brand-accent focus:outline-none text-brand-text"
                        >
                          {Object.entries(incorrectSoundOptions).map(([key, { name }]) => (
                            <option key={key} value={key}>{name}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="w-full hm-empty rounded-full h-1 overflow-hidden">
          <div
            className="bg-brand-success h-full rounded-full transition-all duration-300 ease-out"
            style={{ width: `${((currentIndex + 1) / practiceSet.items.length) * 100}%` }}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch lg:flex-1 lg:min-h-0">
        <div className="lg:col-span-7 xl:col-span-8 flex flex-col gap-3 min-w-0 lg:min-h-0 lg:overflow-y-auto pr-0.5">
          {isVideoActive && (
            <div className="shrink-0 space-y-2">
              {ytError && (
                <div className="rounded-2xl border border-rose-500/40 bg-rose-950/40 px-4 py-3 text-sm text-rose-200 flex flex-wrap items-center justify-between gap-3">
                  <span>{ytError}</span>
                  {hasLocalAudio && (
                    <button
                      onClick={() => handleMediaModeChange('audio')}
                      className="px-3 py-1.5 rounded-xl bg-rose-500/20 border border-rose-400/40 text-rose-100 hover:bg-rose-500/30 text-xs font-semibold whitespace-nowrap"
                    >
                      {t('practice.switchToAudioOffline')}
                    </button>
                  )}
                </div>
              )}
              <div
                className={showVideo ? 'w-full mx-auto shrink-0' : 'hidden'}
                style={{ maxWidth: 'min(38rem, calc(29vh * 16 / 9))' }}
              >
                <div className="rounded-2xl overflow-hidden bg-black shadow-[0_18px_42px_-16px_rgba(15,13,11,0.55)] ring-1 ring-white/10">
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

          <div className="shrink-0 rounded-2xl glass-player px-4 py-2.5">
            {MediaPlayerControls}
          </div>

          <div className="shrink-0 rounded-2xl glass-card p-4 space-y-3">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <p className="text-xs sm:text-sm font-medium text-brand-text-dim">
                {isEnglishMode ? t('practice.listenAndTypeEn') : t('practice.listenAndTypeZh')}
              </p>
            </div>

            <textarea
              ref={textareaRef}
              value={userInput}
              onChange={(e) => setUserInput(e.target.value)}
              placeholder={isEnglishMode ? t('practice.placeholderEn') : t('practice.placeholderZh')}
              disabled={isCorrect || showAnswer}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              rows={2}
              className={`w-full glass-input rounded-xl px-3.5 py-2.5 text-base sm:text-lg text-brand-text placeholder-brand-text-dim focus:outline-none resize-none transition-all duration-200 ${textareaBorderClass} disabled:opacity-60 disabled:cursor-not-allowed`}
            />

            <div className={`h-[104px] rounded-xl border px-4 py-2.5 flex flex-col justify-center overflow-y-auto transition-colors duration-200 ${feedbackSurfaceClass}`}>
              {!diff ? (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-brand-text-dim">
                  <span className="inline-flex items-center gap-1.5"><kbd className="kbd-cap">Enter</kbd> {t('practice.shortcutCheck')}</span>
                  <span className="inline-flex items-center gap-1.5"><kbd className="kbd-cap">Alt+R</kbd> {t('practice.shortcutReplay')}</span>
                  <span className="inline-flex items-center gap-1.5"><kbd className="kbd-cap">Alt+&larr;/&rarr;</kbd> {t('practice.shortcutSeek')}</span>
                </div>
              ) : isCorrect ? (
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold uppercase tracking-wider text-brand-success">✓ {t('practice.correct')}</span>
                    {!isEnglishMode && currentItem.reading && (
                      <span className="text-xs text-brand-text-dim font-mono truncate">
                        {currentItem.reading}
                      </span>
                    )}
                  </div>
                  <div className="select-text text-base sm:text-lg font-semibold text-brand-text leading-snug">{currentItem.text}</div>
                  {currentItem.translation && (
                    <div className="select-text pt-0.5 border-t border-brand-success/20 text-xs sm:text-sm text-brand-accent leading-snug">
                      {currentItem.translation}
                    </div>
                  )}
                </div>
              ) : !showAnswer ? (
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <PartialFeedback correct={correctAnswer} userInput={userInput} compact />
                  </div>
                  <button
                    onClick={handleShowAnswer}
                    className="shrink-0 px-3 py-1.5 rounded-xl bg-white text-black text-xs font-semibold hover:opacity-90 transition-all"
                  >
                    {t('practice.showAnswer')}
                  </button>
                </div>
              ) : (
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-3">
                    <div className="select-text text-sm sm:text-base font-semibold text-brand-text min-w-0 truncate">{currentItem.text}</div>
                    <button
                      onClick={() => setShowAnswer(false)}
                      className="shrink-0 px-2.5 py-1 rounded-lg glass-well text-[11px] font-semibold text-brand-text-dim hover:text-brand-text transition-colors"
                    >
                      {t('practice.hide')}
                    </button>
                  </div>
                  <DiffDisplay diff={diff} compact />
                  {(currentItem.reading || currentItem.translation) && (
                    <div className="text-xs text-brand-accent leading-snug">
                      {[currentItem.reading, currentItem.translation].filter(Boolean).join(' · ')}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-brand-text-dim">
                {isCorrect || showAnswer
                  ? t('practice.pressEnterNext')
                  : diff && !isCorrect
                  ? t('practice.editAndRetry')
                  : t('practice.altRReplay')}
              </span>
              {isCorrect || showAnswer ? (
                <button
                  onClick={handleNext}
                  className="px-7 py-2 rounded-xl bg-white text-black font-semibold hover:opacity-90 transition-all"
                >
                  {currentIndex === practiceSet.items.length - 1 ? t('common.finish') : t('common.next')}
                </button>
              ) : (
                <button
                  onClick={handleCheckAnswer}
                  disabled={!userInput || isChecking}
                  className="min-w-36 px-7 py-2 rounded-xl bg-white text-black font-semibold hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
                >
                  {isChecking ? (
                    <span className="flex items-center justify-center gap-2">
                      <SpinnerIcon className="w-5 h-5" />
                      <span>{t('practice.checking')}</span>
                    </span>
                  ) : t('practice.checkAnswer')}
                </button>
              )}
            </div>
          </div>

          {youtubeUrl && mediaMode === 'audio' && (
            <div className="flex-1 min-h-0 flex items-start justify-center pt-0.5 animate-fade-in">
              <YoutubeEmbed youtubeUrl={youtubeUrl} />
            </div>
          )}
        </div>

        <div className="lg:col-span-5 xl:col-span-4 min-w-0 lg:min-h-0 flex flex-col">
          <div className="rounded-2xl glass-card flex-1 min-h-0 flex flex-col overflow-hidden max-h-[42vh] lg:max-h-none">
            <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-white/[0.06] shrink-0">
              <h3 className="text-sm font-semibold text-brand-text">{t('practice.practiceItems')}</h3>
              <div className="flex items-center gap-2">
                {(currentIndex > 0 || answeredCorrectly.size > 0) && (
                  <button
                    onClick={handleStartOver}
                    className="px-2.5 py-0.5 rounded-full glass-well text-[11px] font-medium text-brand-text-dim hover:text-brand-text transition-colors"
                    title={t('practice.restartTitle')}
                  >
                    {t('common.restart')}
                  </button>
                )}
                <span className="text-xs font-mono text-brand-text-dim tabular-nums">
                  {answeredCorrectly.size} / {practiceSet.items.length}
                </span>
              </div>
            </div>
            <div ref={cueListRef} className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1">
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
