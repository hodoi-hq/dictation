import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import type { PracticeSet, DiffSegment, PracticeSubMode } from '../types';
import type { PracticeMode } from '../App';
import { generateDiff } from '../services/diffService';
import { DiffStatus } from '../types';
import DiffDisplay from './DiffDisplay';
import PartialFeedback from './PartialFeedback';
import YoutubeEmbed from './MotivationalGif';
import { CheckIcon, XMarkIcon, ChevronDownIcon, PlayIcon, EyeIcon, EyeSlashIcon, PauseIcon, TrophyIcon, SpeakerWaveIcon, SpeakerXMarkIcon, AnimatedCheckIcon, AnimatedXMarkIcon, SpinnerIcon, SignalIcon } from './icons';
import FullAudioLyricsView from './FullAudioLyricsView';
import { playSound, correctSoundOptions, incorrectSoundOptions, CorrectSoundName, IncorrectSoundName } from '../assets/sounds';
import { recordPracticeSession } from '../services/activityService';
import type { HodoiSession } from '../services/hodoiAuth';
import { enqueueActivity, flushActivityQueue, newCompletionId } from '../services/activitySync';
import { calculateWER, calculateCER } from '../services/metrics';

interface PracticeViewProps {
  practiceSet: PracticeSet;
  mediaUrl: string;
  mode: PracticeMode;
  subMode: PracticeSubMode;
  youtubeUrl: string;
  session: HodoiSession;
  onActivityQueued: () => void;
  onReset: () => void;
}

const formatTime = (seconds: number) => {
    if (isNaN(seconds) || seconds < 0) return '00:00';
    const mins = Math.floor(seconds / 60).toString().padStart(2, '0');
    const secs = Math.floor(seconds % 60).toString().padStart(2, '0');
    return `${mins}:${secs}`;
};

const PracticeView: React.FC<PracticeViewProps> = ({ practiceSet, mediaUrl, mode, subMode, youtubeUrl, session, onActivityQueued, onReset }) => {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [userInput, setUserInput] = useState('');
  const [diff, setDiff] = useState<DiffSegment[] | null>(null);
  const [isCorrect, setIsCorrect] = useState(false);
  const [answeredCorrectly, setAnsweredCorrectly] = useState(new Set<number>());
  const [correctCount, setCorrectCount] = useState(0);
  const [showAnswer, setShowAnswer] = useState(false);
  const [isFinished, setIsFinished] = useState(false);
  const [showVietnamese, setShowVietnamese] = useState(false);
  const [inputStatus, setInputStatus] = useState<'default' | 'correct' | 'incorrect'>('default');
  const [isChecking, setIsChecking] = useState(false);
  const [hintsUsed, setHintsUsed] = useState(0);
  const [hintUsedItems, setHintUsedItems] = useState(new Set<number>()); // Track which items had hints used
  const [correctionViewedItems, setCorrectionViewedItems] = useState(new Set<number>()); // Track which items had correction viewed
  const [practiceItemRevealed, setPracticeItemRevealed] = useState(new Set<number>()); // Track revealed practice items
  
  const [isMuted, setIsMuted] = useState(() => JSON.parse(localStorage.getItem('dictation-isMuted') || 'false'));
  const [volume, setVolume] = useState(() => parseFloat(localStorage.getItem('dictation-volume') || '1'));
  const [volumeBoost, setVolumeBoost] = useState(() => parseFloat(localStorage.getItem('dictation-volumeBoost') || '1'));
  const [playbackSpeed, setPlaybackSpeed] = useState(() => parseFloat(localStorage.getItem('dictation-playbackSpeed') || '1'));
  const [correctSound, setCorrectSound] = useState<CorrectSoundName>(() => (localStorage.getItem('dictation-correctSound') as CorrectSoundName) || 'chime');
  const [incorrectSound, setIncorrectSound] = useState<IncorrectSoundName>(() => (localStorage.getItem('dictation-incorrectSound') as IncorrectSoundName) || 'buzz');

  const [isPlaying, setIsPlaying] = useState(false);
  const [segmentTime, setSegmentTime] = useState(0);
  const [isMediaReady, setIsMediaReady] = useState(false);

  // States for Chill & Learn mode
  const [activeItemIndex, setActiveItemIndex] = useState(0);

  // States for full audio playback after completion
  const [isPlayingFullAudio, setIsPlayingFullAudio] = useState(false);
  const [fullAudioCurrentTime, setFullAudioCurrentTime] = useState(0);
  const [fullAudioDuration, setFullAudioDuration] = useState(0);
  const [hasPlayedFullAudio, setHasPlayedFullAudio] = useState(false);

  const mediaRef = useRef<HTMLAudioElement & HTMLVideoElement>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const subtitleListRef = useRef<HTMLDivElement>(null);
  const activeSubtitleRef = useRef<HTMLDivElement>(null);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const currentItem = practiceSet.items[currentIndex];
  const isEnglishMode = practiceSet.language === 'english';
  const correctAnswer = isEnglishMode ? currentItem.english || '' : currentItem.hanzi;
  
  // Refs for activity tracking
  const practiceStartTime = useRef<Date | null>(null);
  const sessionBlocksSolved = useRef(0);
  const accumulatedTime = useRef(0); // Track accumulated practice time
  const sessionTotalTime = useRef(0); // Track full active time for the activity event
  const isTrackingTime = useRef(false); // Track if we're currently counting time
  const completionIdRef = useRef(newCompletionId());
  
  const isChillMode = mode === 'video' && subMode === 'chill';
  
  // Function to start time tracking
  const startTimeTracking = useCallback(() => {
    if (isChillMode || isTrackingTime.current) return;
    
    practiceStartTime.current = new Date();
    isTrackingTime.current = true;
  }, [isChillMode]);
  
  // Function to stop time tracking and accumulate the time
  const stopTimeTracking = useCallback(() => {
    if (!isTrackingTime.current || !practiceStartTime.current || isChillMode) return;
    
    const now = new Date();
    const sessionTime = Math.round((now.getTime() - practiceStartTime.current.getTime()) / 1000);
    accumulatedTime.current += sessionTime;
    sessionTotalTime.current += sessionTime;
    isTrackingTime.current = false;
    practiceStartTime.current = null;
  }, [isChillMode]);
  
  // Function to save accumulated progress
  const saveAccumulatedProgress = useCallback((includeBlocks: number = 0) => {
    if (isChillMode) return;
    
    // Stop current tracking and add to accumulated time
    stopTimeTracking();
    
    if (accumulatedTime.current > 0 || includeBlocks > 0) {
      recordPracticeSession(accumulatedTime.current, includeBlocks);
      accumulatedTime.current = 0; // Reset after saving
    }
  }, [isChillMode, stopTimeTracking]);
  
  // Handle page visibility changes
  useEffect(() => {
    if (isChillMode) return;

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

    // Start tracking when component mounts
    if (!isFinished) startTimeTracking();

    // Add event listeners
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('blur', handleBlur);

    return () => {
      // Clean up and save final time
      saveAccumulatedProgress(0);
      
      // Remove event listeners
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('blur', handleBlur);
    };
  }, [isChillMode, startTimeTracking, stopTimeTracking, saveAccumulatedProgress, isFinished]);

  useEffect(() => {
    localStorage.setItem('dictation-isMuted', JSON.stringify(isMuted));
    localStorage.setItem('dictation-volume', volume.toString());
    localStorage.setItem('dictation-volumeBoost', volumeBoost.toString());
    localStorage.setItem('dictation-playbackSpeed', playbackSpeed.toString());
  }, [isMuted, volume, volumeBoost, playbackSpeed]);
  
  // Setup Web Audio API for volume boost
  useEffect(() => {
    const media = mediaRef.current;
    if (!media || !isMediaReady) return;
    
    // Only set up Web Audio if boost > 1 and not already set up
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
    
    // Apply gain if available
    if (gainNodeRef.current) {
      gainNodeRef.current.gain.value = isMuted ? 0 : volumeBoost;
      // When using gain node, set media volume to base level
      media.volume = volume;
    } else {
      // No gain node, use regular volume
      media.volume = isMuted ? 0 : volume;
    }
    
    media.muted = false; // We handle muting through gain/volume
    media.playbackRate = playbackSpeed;
  }, [isMuted, volume, volumeBoost, playbackSpeed, isMediaReady]);
  
  // Cleanup Web Audio on unmount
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
    if (!isFinished && !isChillMode) {
      textareaRef.current?.focus();
    }
  }, [currentIndex, isFinished, isChillMode]);
  
  useEffect(() => {
    // When an answer is marked correct, scroll the feedback into view
    if (diff) {
        // A small delay ensures the element is rendered and animations have started
        const timer = setTimeout(() => {
            feedbackRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 100);
        return () => clearTimeout(timer);
    }
  }, [diff]);

  const segmentDuration = useMemo(() => {
    const media = mediaRef.current;
    if (!currentItem || !isMediaReady || !media) return 0;
    const endTime = currentItem.endTime ?? media.duration;
    return Math.max(0, endTime - currentItem.timestamp);
  }, [currentItem, isMediaReady, mediaRef.current?.duration]);

  const playCurrentSegment = useCallback(() => {
    const media = mediaRef.current;
    if (!media || !currentItem) return;
    media.currentTime = currentItem.timestamp;
    media.play().catch(e => console.error("Media playback failed:", e));
  }, [currentItem]);
  
  // Combines all media event listeners and auto-play logic into one robust effect.
  // This ensures listeners are attached before playing, preventing race conditions.
  // It uses 'timeupdate', which is more reliable than requestAnimationFrame for background tabs.
  useEffect(() => {
    const media = mediaRef.current;
    if (!media) return;

    const handlePlay = () => setIsPlaying(true);
    const handlePause = () => setIsPlaying(false);

    const handleTimeUpdate = () => {
        const { currentTime, duration } = media;
        
        // Skip segment control logic if we're in completion mode (full audio playback)
        if (isFinished) return;
        
        if (isChillMode) {
            // Chill Mode: Sync active subtitle
            const newIndex = practiceSet.items.findIndex(item => currentTime >= item.timestamp && (item.endTime ? currentTime < item.endTime : true));
            if (newIndex !== -1 && newIndex !== activeItemIndex) {
                setActiveItemIndex(newIndex);
            }
        } else {
            // Dictation Mode: Control segment playback
            if (!currentItem || media.paused) return;

            const startTime = currentItem.timestamp;
            const endTime = currentItem.endTime ?? duration;

            // Update progress bar while within the segment
            if (currentTime >= startTime && currentTime <= endTime) {
                setSegmentTime(currentTime - startTime);
            }
            
            // If time has passed the segment's end, pause the media
            if (currentTime >= endTime) {
                if (!media.paused) {
                    media.pause();
                }
                // Ensure progress bar shows as full
                setSegmentTime(endTime - startTime);
            }
        }
    };

    media.addEventListener('play', handlePlay);
    media.addEventListener('pause', handlePause);
    media.addEventListener('timeupdate', handleTimeUpdate);

    // Auto-play the current segment for dictation mode when ready.
    // This runs after attaching listeners and whenever the current item changes.
    if (!isChillMode && isMediaReady && !isFinished) {
      playCurrentSegment();
    }

    return () => {
      media.removeEventListener('play', handlePlay);
      media.removeEventListener('pause', handlePause);
      media.removeEventListener('timeupdate', handleTimeUpdate);
    };
  }, [isChillMode, currentItem, practiceSet.items, activeItemIndex, isMediaReady, playCurrentSegment, setActiveItemIndex, isFinished]);
  
  const togglePlayPause = () => {
    const media = mediaRef.current;
    if (!media) return;
    if (media.paused) {
      if (isChillMode) media.play();
      else playCurrentSegment();
    } else media.pause();
  };

  const seekAudio = useCallback((amount: number) => {
    const media = mediaRef.current;
    if (!media || !isMediaReady) return;
    const newTime = Math.max(0, Math.min(media.currentTime + amount, media.duration));
    media.currentTime = newTime;
    if (media.paused) {
      const startTime = currentItem.timestamp;
      const endTime = currentItem.endTime ?? media.duration;
      if (newTime >= startTime && newTime <= endTime) setSegmentTime(newTime - startTime);
      else if (newTime < startTime) setSegmentTime(0);
      else setSegmentTime(endTime - startTime);
    }
  }, [isMediaReady, currentItem]);

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    const media = mediaRef.current;
    const progressBar = progressBarRef.current;
    if (!media || !progressBar || segmentDuration <= 0) return;
    const rect = progressBar.getBoundingClientRect();
    const offsetX = e.clientX - rect.left;
    const percentage = Math.max(0, Math.min(1, offsetX / rect.width));
    const newTime = currentItem.timestamp + percentage * segmentDuration;
    media.currentTime = newTime;
    setSegmentTime(percentage * segmentDuration);
  };
  
  const handleCheckAnswer = useCallback(() => {
    if (!userInput) return;
    setIsChecking(true);

    const diffResult = generateDiff(currentItem.hanzi, userInput);
    setDiff(diffResult);
    
    const wasCorrect = diffResult.every(segment => segment.status === DiffStatus.Correct);
    setIsCorrect(wasCorrect);
    
    if (wasCorrect) {
      if (!isMuted) playSound('correct', correctSound);
      setInputStatus('correct');
      if (!answeredCorrectly.has(currentIndex)) {
        sessionBlocksSolved.current += 1;
        const newSet = new Set(answeredCorrectly).add(currentIndex);
        setAnsweredCorrectly(newSet);
        setCorrectCount(newSet.size);
        
        // Save accumulated time + the solved block
        saveAccumulatedProgress(1);
      }
      setShowAnswer(true);
    } else {
      if (!isMuted) playSound('incorrect', incorrectSound);
      setInputStatus('incorrect');
    }
    setIsChecking(false);
  }, [userInput, currentItem.hanzi, currentIndex, answeredCorrectly, isMuted, correctSound, incorrectSound]);

  const handleNext = () => {
    if (currentIndex < practiceSet.items.length - 1) {
      setCurrentIndex(prev => prev + 1);
      resetQuestionState();
    } else {
      // Save accumulated time when finishing the practice
      stopTimeTracking();
      const totalTimeSeconds = sessionTotalTime.current;
      saveAccumulatedProgress(0);

      const referenceText = isEnglishMode
        ? practiceSet.items.map(item => item.english || '').join(' ')
        : practiceSet.items.map(item => item.hanzi).join('');
      const answeredText = isEnglishMode
        ? practiceSet.items.map((item, index) => answeredCorrectly.has(index) ? (item.english || '') : '').join(' ')
        : practiceSet.items.map((item, index) => answeredCorrectly.has(index) ? item.hanzi : '').join('');
      const errorRate = isEnglishMode
        ? calculateWER(referenceText, answeredText)
        : calculateCER(referenceText, answeredText);
      const accuracy = practiceSet.items.length > 0 ? (correctCount / practiceSet.items.length) * 100 : 0;

      const recordActivity = async () => {
        await enqueueActivity({
          rawActivityId: practiceSet.name,
          completionId: completionIdRef.current,
          durationSec: totalTimeSeconds,
          blocksSolved: correctCount,
          accuracyPct: accuracy,
          errorRate,
          metricType: isEnglishMode ? 'WER' : 'CER',
          language: isEnglishMode ? 'english' : 'chinese'
        }, session);
        onActivityQueued();
        await flushActivityQueue(session);
        onActivityQueued();
      };
      recordActivity().catch((error) => console.error('Error syncing activity:', error));

      setIsFinished(true);
    }
  };
  
  const resetQuestionState = () => {
    setUserInput('');
    setDiff(null);
    setIsCorrect(false);
    setShowAnswer(false);
    setShowVietnamese(false);
    setInputStatus('default');
    if(mediaRef.current) mediaRef.current.pause();
    setIsPlaying(false);
    setSegmentTime(0);
    // Reset full audio states
    setIsPlayingFullAudio(false);
    setFullAudioCurrentTime(0);
    setHasPlayedFullAudio(false);
  }

  const handleStartOver = () => {
    // Save accumulated time before resetting
    saveAccumulatedProgress(0);
    
    setCurrentIndex(0);
    setCorrectCount(0);
    setAnsweredCorrectly(new Set());
    setIsFinished(false);
    setHintsUsed(0);
    setHintUsedItems(new Set());
    setCorrectionViewedItems(new Set());
    setPracticeItemRevealed(new Set());
    resetQuestionState();
    sessionBlocksSolved.current = 0; // Reset for the new attempt
    accumulatedTime.current = 0;
    sessionTotalTime.current = 0;
    
    // Reset timing for the new attempt
    practiceStartTime.current = new Date();
    completionIdRef.current = newCompletionId();
  };
  
  const handleSelectItem = (index: number) => {
    if (index === currentIndex) {
      playCurrentSegment();
      return;
    }
    setCurrentIndex(index);
    resetQuestionState();
  };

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
    // Cycle through 1x -> 1.5x -> 2x -> 1x (safe amplification range)
    setVolumeBoost(prev => {
      if (prev < 1.25) return 1.5;
      if (prev < 1.75) return 2;
      return 1;
    });
  };

  const handleShowVietnamese = () => {
    if (!showVietnamese && !hintUsedItems.has(currentIndex)) {
      setHintsUsed(prev => prev + 1);
      setHintUsedItems(prev => new Set(prev).add(currentIndex));
    }
    if (!showVietnamese) {
      // Also reveal the current item in the practice panel
      setPracticeItemRevealed(prev => new Set(prev).add(currentIndex));
    }
    setShowVietnamese(prev => !prev);
  };

  // Effect for keyboard shortcuts
  useEffect(() => {
    const handleKeyPress = (event: KeyboardEvent) => {
      if (isChillMode || isChecking) return;
      if (event.altKey) {
        switch (event.key.toLowerCase()) {
          case 'r': event.preventDefault(); playCurrentSegment(); return;
          case 'arrowleft': event.preventDefault(); seekAudio(-1); return;
          case 'arrowright': event.preventDefault(); seekAudio(1); return;
          case '/': event.preventDefault(); handleShowVietnamese(); return;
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
  }, [isCorrect, showAnswer, handleCheckAnswer, handleNext, playCurrentSegment, seekAudio, isChillMode, isChecking]);
  
  useEffect(() => {
      if (isChillMode && activeSubtitleRef.current) {
          activeSubtitleRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
  }, [activeItemIndex, isChillMode]);

  // Effect for full audio playback when practice is finished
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
      // Reset to beginning when audio ends so next play starts from beginning
      media.currentTime = 0;
      setHasPlayedFullAudio(false);
    };

    // Remove existing listeners first to avoid duplicates
    media.removeEventListener('loadedmetadata', handleLoadedMetadata);
    media.removeEventListener('timeupdate', handleTimeUpdate);
    media.removeEventListener('play', handlePlay);
    media.removeEventListener('pause', handlePause);
    media.removeEventListener('ended', handleEnded);

    // Add new listeners
    media.addEventListener('loadedmetadata', handleLoadedMetadata);
    media.addEventListener('timeupdate', handleTimeUpdate);
    media.addEventListener('play', handlePlay);
    media.addEventListener('pause', handlePause);
    media.addEventListener('ended', handleEnded);

    // Set initial duration if already loaded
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

  const handleSubtitleClick = (timestamp: number) => {
    if (mediaRef.current) {
        mediaRef.current.currentTime = timestamp;
        if (mediaRef.current.paused) {
            mediaRef.current.play().catch(e => console.error("Media playback failed on seek:", e));
        }
    }
  };

  // Full audio playback functions
  const playFullAudio = useCallback(() => {
    const media = mediaRef.current;
    if (!media) return;
    
    // On first play, start from beginning. On subsequent plays, resume from current position
    if (!hasPlayedFullAudio) {
      media.currentTime = 0;
      setHasPlayedFullAudio(true);
    }
    
    // Ensure volume, mute, and speed settings are applied
    media.muted = isMuted;
    media.volume = isMuted ? 0 : volume;
    media.playbackRate = playbackSpeed;
    
    media.play().catch(e => {
      console.error("Full audio playback failed:", e);
      setIsPlayingFullAudio(false);
    });
  }, [isMuted, volume, playbackSpeed, hasPlayedFullAudio]);

  const playFullAudioFromBeginning = useCallback(() => {
    const media = mediaRef.current;
    if (!media) return;
    
    media.currentTime = 0;
    // Ensure volume, mute, and speed settings are applied
    media.muted = isMuted;
    media.volume = isMuted ? 0 : volume;
    media.playbackRate = playbackSpeed;
    
    media.play().catch(e => {
      console.error("Full audio playback failed:", e);
      setIsPlayingFullAudio(false);
    });
  }, [isMuted, volume, playbackSpeed]);

  const pauseFullAudio = useCallback(() => {
    const media = mediaRef.current;
    if (!media) return;
    
    media.pause();
    setIsPlayingFullAudio(false);
  }, []);

  const toggleFullAudioPlayback = useCallback(() => {
    if (isPlayingFullAudio) {
      pauseFullAudio();
    } else {
      playFullAudio();
    }
  }, [isPlayingFullAudio, playFullAudio, pauseFullAudio]);

  const seekFullAudio = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const media = mediaRef.current;
    if (!media || fullAudioDuration <= 0) return;
    
    const progressBar = e.currentTarget;
    const rect = progressBar.getBoundingClientRect();
    const offsetX = e.clientX - rect.left;
    const percentage = Math.max(0, Math.min(1, offsetX / rect.width));
    const newTime = percentage * fullAudioDuration;
    
    media.currentTime = newTime;
    setFullAudioCurrentTime(newTime);
    setHasPlayedFullAudio(true); // Mark as played when seeking
  }, [fullAudioDuration]);
  
  // --- Render Logic ---
  
  let textareaBorderClass = 'border-gray-600 focus:ring-2 focus:ring-brand-accent focus:shadow-[0_0_15px_rgba(56,189,248,0.4)]';
  if (inputStatus === 'correct') textareaBorderClass = 'border-brand-success ring-2 ring-brand-success/50';
  else if (inputStatus === 'incorrect') textareaBorderClass = 'border-brand-error ring-2 ring-brand-error/50';

  // Handlers for FullAudioLyricsView
  const handleLyricsSeek = useCallback((time: number) => {
    const media = mediaRef.current;
    if (!media) return;
    media.currentTime = time;
    setFullAudioCurrentTime(time);
    setHasPlayedFullAudio(true);
    if (media.paused) {
      media.play().catch(e => console.error("Playback failed:", e));
    }
  }, []);

  const handleLyricsVolumeChange = useCallback((newVolume: number) => {
    setVolume(newVolume);
    if (newVolume > 0) {
      setIsMuted(false);
    }
  }, []);

  const handleLyricsSpeedChange = useCallback((newSpeed: number) => {
    setPlaybackSpeed(newSpeed);
    if (mediaRef.current) {
      mediaRef.current.playbackRate = newSpeed;
    }
  }, []);

  if (isFinished) {
    const finalAccuracy = (correctCount / practiceSet.items.length) * 100;
    
    return (
        <div className="space-y-6">
            {/* Hidden media elements for full audio playback */}
            {mode === 'audio' ? (
                <audio ref={mediaRef} src={mediaUrl} onLoadedMetadata={() => setIsMediaReady(true)} className="hidden" />
            ) : (
                <video ref={mediaRef} src={mediaUrl} onLoadedMetadata={() => setIsMediaReady(true)} className="hidden" playsInline />
            )}
            
            {/* Compact completion header */}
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
            </div>
            
            {/* Full Audio Lyrics View */}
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
            
            {/* Action buttons */}
            <div className="flex justify-center gap-4 pt-2">
                <button onClick={handleStartOver} className="px-6 py-2 bg-brand-accent text-brand-primary font-bold rounded-md hover:bg-sky-400 transition-all transform hover:scale-105">
                    Practice Again
                </button>
                <button onClick={onReset} className="px-6 py-2 bg-gray-600 hover:bg-gray-500 rounded-md font-semibold transition-colors">
                    New Set
                </button>
            </div>
        </div>
    );
  }
  
  if (isChillMode) {
     return (
        <div>
            <h2 className="text-2xl font-bold text-white truncate pr-4 text-center mb-4" title={practiceSet.name}>{practiceSet.name} - Chill & Learn</h2>
            
            <div className="flex flex-col lg:flex-row gap-6">
                {/* Left side: Video Player */}
                <div className="lg:w-2/3">
                    <div className="relative w-full aspect-video bg-black rounded-lg overflow-hidden shadow-lg sticky top-6">
                        <video 
                            ref={mediaRef} 
                            src={mediaUrl} 
                            onLoadedMetadata={() => setIsMediaReady(true)}
                            playsInline 
                            controls
                            className="w-full h-full" 
                        />
                    </div>
                </div>

                {/* Right side: Subtitle List */}
                <div ref={subtitleListRef} className="lg:w-1/3 bg-brand-secondary p-4 rounded-lg shadow-lg max-h-[50vh] lg:max-h-[calc(100vh-15rem)] overflow-y-auto space-y-3">
                    {practiceSet.items.map((item, index) => {
                        const isActive = activeItemIndex === index;
                        return (
                            <div
                                key={item.id}
                                ref={isActive ? activeSubtitleRef : null}
                                className={`w-full text-left p-3 rounded-md transition-all duration-300 ${isActive ? 'bg-brand-accent/25' : 'bg-brand-primary/50'}`}
                            >
                                <button
                                    onClick={() => handleSubtitleClick(item.timestamp)}
                                    className={`font-mono text-xs mb-2 rounded px-2 py-1 -mx-1 transition-colors ${isActive ? 'text-brand-accent bg-black/20' : 'text-brand-text-dim hover:text-white hover:bg-brand-primary'}`}
                                    aria-label={`Jump to time ${formatTime(item.timestamp)}`}
                                >
                                    ▶ Jump to {formatTime(item.timestamp)}
                                </button>
                                <div className="cursor-text pl-1">
                                    <p className={`text-2xl font-semibold mb-1 ${isActive ? 'text-white' : 'text-brand-text'}`}>
                                        {isEnglishMode ? item.english : item.hanzi}
                                    </p>
                                    {item.vietnamese && <p className="text-brand-text-dim">{item.vietnamese}</p>}
                                </div>
                            </div>
                        )
                    })}
                </div>
            </div>

             <div className="flex justify-between items-center pt-6">
                <button onClick={onReset} className="px-4 py-2 bg-gray-600 hover:bg-gray-500 rounded-md font-semibold transition-colors text-sm">
                    &larr; Back to Setup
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
                <span className="text-xs font-mono text-brand-text-dim tabular-nums">{formatTime(segmentTime)}</span>
                <div ref={progressBarRef} onClick={handleSeek} className="w-full h-2 bg-brand-primary rounded-full cursor-pointer group" role="progressbar" aria-valuemin={0} aria-valuemax={segmentDuration} aria-valuenow={segmentTime}>
                    <div className="h-full bg-brand-accent rounded-full relative" style={{ width: `${segmentDuration > 0 ? (segmentTime / segmentDuration) * 100 : 0}%` }}>
                        <div className="absolute right-0 top-1/2 -translate-y-1/2 w-3 h-3 bg-white rounded-full opacity-0 group-hover:opacity-100 transition-all pointer-events-none -mr-1.5 group-hover:scale-150"></div>
                    </div>
                </div>
                <span className="text-xs font-mono text-brand-text-dim tabular-nums">{formatTime(segmentDuration)}</span>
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
       {mode === 'audio' ? (
          <audio ref={mediaRef} src={mediaUrl} onLoadedMetadata={() => setIsMediaReady(true)} className="hidden" />
       ) : (
          <video ref={mediaRef} src={mediaUrl} onLoadedMetadata={() => setIsMediaReady(true)} className="hidden" playsInline />
       )}
      
       <div className="w-full bg-brand-primary rounded-full h-2.5">
          <div 
            className="bg-brand-accent h-2.5 rounded-full transition-all duration-300 ease-out" 
            style={{width: `${((currentIndex + 1) / practiceSet.items.length) * 100}%`}}>
          </div>
        </div>

      <div className="flex justify-between items-center text-brand-text-dim">
        <h2 className="text-xl font-bold text-white truncate pr-4" title={practiceSet.name}>{practiceSet.name}</h2>
        <div className="flex items-center gap-2 sm:gap-4">
            <div className="flex items-center gap-1 sm:gap-2">
                 <label htmlFor="correct-sound" className="sr-only">Correct Sound</label>
                 <CheckIcon className="w-4 h-4 text-brand-success shrink-0" />
                 <select
                    id="correct-sound"
                    value={correctSound}
                    onChange={(e) => setCorrectSound(e.target.value as CorrectSoundName)}
                    className="bg-brand-secondary text-sm rounded-md p-1 border border-transparent hover:border-gray-600 focus:ring-1 focus:ring-brand-accent focus:outline-none"
                 >
                    {Object.entries(correctSoundOptions).map(([key, {name}]) => (
                        <option key={key} value={key}>{name}</option>
                    ))}
                 </select>
            </div>
            <div className="flex items-center gap-1 sm:gap-2">
                 <label htmlFor="incorrect-sound" className="sr-only">Incorrect Sound</label>
                 <XMarkIcon className="w-4 h-4 text-brand-error shrink-0" />
                 <select
                    id="incorrect-sound"
                    value={incorrectSound}
                    onChange={(e) => setIncorrectSound(e.target.value as IncorrectSoundName)}
                    className="bg-brand-secondary text-sm rounded-md p-1 border border-transparent hover:border-gray-600 focus:ring-1 focus:ring-brand-accent focus:outline-none"
                 >
                    {Object.entries(incorrectSoundOptions).map(([key, {name}]) => (
                        <option key={key} value={key}>{name}</option>
                    ))}
                 </select>
            </div>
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
            <button onClick={() => playSound('correct', correctSound)} title={isMuted ? 'Unmute' : 'Mute'} className="p-1.5 hover:bg-brand-primary rounded-full hidden">
                {isMuted ? <SpeakerXMarkIcon className="w-5 h-5"/> : <SpeakerWaveIcon className="w-5 h-5"/>}
            </button>
            <div className="font-semibold text-lg text-white tabular-nums">{currentIndex + 1} / {practiceSet.items.length}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-4">
            <div className="bg-brand-secondary p-6 rounded-lg shadow-lg">
                <div className="mb-4 space-y-4">
                    <div className="flex items-center justify-between">
                        <p className="text-sm text-brand-text-dim">Listen and type the Hanzi:</p>
                        <button onClick={handleShowVietnamese} className="flex items-center gap-2 text-sm text-brand-text-dim hover:text-brand-accent transition-colors" title="Toggle Vietnamese Hint (Alt + /)">
                            {showVietnamese ? <EyeSlashIcon className="w-5 h-5" /> : <EyeIcon className="w-5 h-5" />}
                            <span>{showVietnamese ? 'Hide' : 'Show'} {isEnglishMode ? 'Translation' : 'Vietnamese'}</span>
                        </button>
                    </div>
                    
                    {mode === 'video' ? (
                       <div className="space-y-3">
                         <div className="relative w-full aspect-video bg-black rounded-lg overflow-hidden shadow-lg">
                            <video 
                                ref={mediaRef} 
                                src={mediaUrl} 
                                onLoadedMetadata={() => setIsMediaReady(true)}
                                playsInline 
                                className="w-full h-full" 
                                onClick={togglePlayPause}
                            />
                            {showAnswer && (
                                <div className="absolute bottom-0 left-0 right-0 p-4 bg-black/70 text-center animate-fade-in pointer-events-none">
                                    <p className="text-xl md:text-2xl lg:text-3xl text-white font-semibold font-mono tracking-wider">{correctAnswer}</p>
                                </div>
                            )}
                         </div>
                         {MediaPlayerControls}
                       </div>
                    ) : (
                       MediaPlayerControls
                    )}

                    {showVietnamese && (
                      <div className="animate-fade-in bg-brand-primary/50 p-4 rounded-md">
                        <p className="text-2xl text-white font-semibold">{currentItem.vietnamese}</p>
                      </div>
                    )}
                </div>
                
                <textarea ref={textareaRef} value={userInput} onChange={(e) => setUserInput(e.target.value)} placeholder="Type Chinese dictation here..." disabled={isCorrect || showAnswer} rows={3}
                    className={`w-full bg-brand-primary border rounded-md p-3 text-lg text-brand-text placeholder-brand-text-dim focus:outline-none resize-y transition-all duration-200 ${textareaBorderClass} disabled:bg-gray-800/50 disabled:text-gray-400 disabled:cursor-not-allowed`}
                />
            </div>

            {/* Feedback and Motivation Area */}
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
                                    <span className="font-semibold text-brand-text-dim">{showAnswer ? 'Hide' : 'Show'} Full Correction & Pinyin</span>
                                    <ChevronDownIcon className={`w-5 h-5 transition-transform ${showAnswer ? 'rotate-180' : ''}`} />
                                </button>
                                <div className={`overflow-hidden transition-all duration-500 ease-in-out ${showAnswer ? 'max-h-96' : 'max-h-0'}`}>
                                    <div className="mt-2 p-4 bg-brand-primary rounded-md space-y-3 border-l-4 border-brand-accent">
                                        {isEnglishMode ? (
                                          <>
                                            <div>
                                              <p className="text-sm font-semibold text-brand-text-dim uppercase tracking-wider">Correct Answer</p>
                                              <p className="text-xl text-white font-semibold">{currentItem.english}</p>
                                            </div>
                                            {currentItem.vietnamese && (
                                              <div>
                                                <p className="text-sm font-semibold text-brand-text-dim uppercase tracking-wider">Vietnamese Translation</p>
                                                <p className="text-lg text-white font-semibold">{currentItem.vietnamese}</p>
                                              </div>
                                            )}
                                          </>
                                        ) : (
                                          <>
                                            <div>
                                              <p className="text-sm font-semibold text-brand-text-dim uppercase tracking-wider">Correct Hanzi</p>
                                              <p className="text-xl text-white font-semibold">{currentItem.hanzi}</p>
                                            </div>
                                            {currentItem.pinyin && (
                                              <div>
                                                <p className="text-sm font-semibold text-brand-text-dim uppercase tracking-wider">Pinyin</p>
                                                <p className="text-md text-brand-text-dim font-mono">{currentItem.pinyin}</p>
                                              </div>
                                            )}
                                            <div>
                                              <p className="text-sm font-semibold text-brand-text-dim uppercase tracking-wider">Vietnamese</p>
                                              <p className="text-lg text-white font-semibold">{currentItem.vietnamese}</p>
                                            </div>
                                          </>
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
                    &larr; Back to Setup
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
                    {practiceSet.items.map((item, index) => {
                        const isCurrent = currentIndex === index;
                        const isCompleted = answeredCorrectly.has(index);
                        const isRevealed = practiceItemRevealed.has(index);
                        return (
                            <div key={item.id} className="relative">
                                <button
                                    onClick={() => handleSelectItem(index)}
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
                                    }`} title={isRevealed || isCompleted ? item.vietnamese : 'Click eye icon to reveal'}>
                                        {item.vietnamese}
                                    </span>
                                    {!isRevealed && !isCompleted && (
                                        <button
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setHintsUsed(prev => prev + 1);
                                                setPracticeItemRevealed(prev => new Set(prev).add(index));
                                            }}
                                            className="shrink-0 p-1 hover:bg-brand-primary rounded-full text-brand-text-dim hover:text-white transition-colors"
                                            title="Reveal hint"
                                        >
                                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                                            </svg>
                                        </button>
                                    )}
                                    {isCompleted && !isCurrent && (
                                        <CheckIcon className="w-5 h-5 text-brand-success shrink-0" />
                                    )}
                                </button>
                            </div>
                        )
                    })}
                </div>
            </div>
        </div>

      </div>
    </div>
  );
};

export default PracticeView;