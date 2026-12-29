export type DictationLanguage = 'chinese' | 'english';

export interface PracticeItem {
  id: string;
  startTime: number; // seconds
  endTime: number; // seconds
  text: string; // canonical dictation target (English OR Chinese Hanzi)
  reading?: string; // optional Pinyin (Chinese)
  translation?: string; // optional Vietnamese translation
}

export interface PracticeSet {
  name: string;
  items: PracticeItem[];
  language: DictationLanguage;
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

export interface VaultItemDraft {
  current_index: number;
  total_blocks: number;
  answered_indices: number[];
  hints_used: number;
  accumulated_time_sec: number;
  updated_at: string;
}

export interface VaultItem {
  id: string;
  title?: string;
  audio_file: string | null;
  subtitle_file: string;
  youtube_video_id?: string;
  url_youtube?: string;
  last_practiced: string | null;
  status: VaultItemStatus;
  progress: VaultProgress;
  draft?: VaultItemDraft;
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
    audioFile: string | null;
    srtFile: string;
    youtubeVideoId?: string;
  }>;
  hasExistingVault?: boolean;
}
