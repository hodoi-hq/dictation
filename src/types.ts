export type DictationLanguage = 'chinese' | 'english';

export interface PracticeItem {
  id: string;
  vietnamese: string;
  hanzi: string;
  pinyin: string;
  timestamp: number; // in seconds
  endTime?: number; // in seconds
  // For English dictation
  english?: string;
}

export interface PracticeSet {
  name: string;
  items: PracticeItem[];
  language?: DictationLanguage; // Language for dictation
}

export const DiffStatus = {
  Correct: 'correct',
  Incorrect: 'incorrect',
  Missing: 'missing',
  Extra: 'extra',
} as const;

export type DiffStatus = (typeof DiffStatus)[keyof typeof DiffStatus];

export interface DiffSegment {
  text: string;
  status: DiffStatus;
}

export type PracticeSubMode = 'dictation' | 'chill';

// Vault system types
export interface VaultProgressMetrics {
  timestamp: string;
  accuracy_pct: number;
  wer: number;
  time_sec: number;
  wpm: number;
  hints_used: number;
}

export interface VaultProgressDelta {
  accuracy_pct: number;
  wer: number;
  time_sec: number;
  wpm: number;
  hints_used: number;
}

export type VaultTrend = 'improving' | 'declining' | 'stable' | 'none';
export type VaultItemStatus = 'pending' | 'practicing' | 'completed';
export type MetricType = 'WER' | 'CER';

export interface VaultProgress {
  metric_type: MetricType;
  latest: VaultProgressMetrics | null;
  previous: VaultProgressMetrics | null;
  delta_vs_previous: VaultProgressDelta | null;
  trend: VaultTrend;
}

export interface VaultItem {
  id: string;
  audio_file: string;
  subtitle_file: string;
  last_practiced: string | null;
  status: VaultItemStatus;
  progress: VaultProgress;
}

export interface VaultCompletionRules {
  accuracy_pct_threshold: number;
}

export interface VaultMetadata {
  version: number;
  folder_path: string;
  folder_display_name: string;
  created_at: string;
  updated_at: string;
  completion_rules: VaultCompletionRules;
  items: VaultItem[];
  motivational_youtube_url?: string; // YouTube URL or playlist for motivation during practice
}

export interface VaultScanResult {
  audioFiles: string[];
  srtFiles: string[];
  pairs: Array<{
    id: string;
    audioFile: string;
    srtFile: string;
  }>;
  hasExistingVault?: boolean;
}
