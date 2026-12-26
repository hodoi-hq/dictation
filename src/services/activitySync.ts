import { CONSENT_VERSION, type HodoiSession } from './hodoiAuth';

export interface QueuedActivityEvent {
  id: string;
  completion_id: string;
  activity_id: string;
  duration_sec: number;
  blocks_solved: number;
  accuracy_pct?: number;
  error_rate?: number;
  metric_type?: 'WER' | 'CER';
  language?: 'english' | 'chinese';
  completed_at: string;
}

export interface ActivityCompletionInput {
  rawActivityId: string;
  completionId?: string;
  durationSec: number;
  blocksSolved: number;
  accuracyPct?: number;
  errorRate?: number;
  metricType?: 'WER' | 'CER';
  language?: 'english' | 'chinese';
  completedAt?: string;
}

export interface FlushResult {
  sent: number;
  pending: number;
  error?: string;
}

const QUEUE_KEY = 'hodoi-activity-queue-v1';
export const MAX_QUEUE_ITEMS = 500;
const memoryStorage = new Map<string, string>();

const storageGet = (key: string): string | null => {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return memoryStorage.get(key) ?? null;
    }
  }
  return memoryStorage.get(key) ?? null;
};

const storageSet = (key: string, value: string): void => {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(key, value);
      return;
    } catch {
      // fall through to in-memory fallback
    }
  }
  memoryStorage.set(key, value);
};

const readQueue = (): QueuedActivityEvent[] => {
  try {
    const raw = storageGet(QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as QueuedActivityEvent[]) : [];
  } catch {
    return [];
  }
};

const writeQueue = (queue: QueuedActivityEvent[]): void => {
  storageSet(QUEUE_KEY, JSON.stringify(queue));
};

export const getQueuedActivityEvents = (): QueuedActivityEvent[] => readQueue();

export const getPendingActivityCount = (): number => readQueue().length;

export const clearActivityQueue = (): void => {
  writeQueue([]);
};

export const newCompletionId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
};

export const hashActivityId = async (raw: string): Promise<string> => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  return hex.slice(0, 16);
};

const round = (value: number, digits = 2): number => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

export const enqueueActivity = async (
  input: ActivityCompletionInput,
  session: HodoiSession | null | undefined
): Promise<QueuedActivityEvent | null> => {
  if (!session || session.mode !== 'connect' || session.consentVersion !== CONSENT_VERSION) {
    return null;
  }

  const queue = readQueue();
  const completionId = input.completionId || newCompletionId();
  const existing = queue.find((event) => event.completion_id === completionId);
  if (existing) return existing;

  const event: QueuedActivityEvent = {
    id: newCompletionId(),
    completion_id: completionId,
    activity_id: await hashActivityId(input.rawActivityId),
    duration_sec: Math.max(0, Math.round(input.durationSec)),
    blocks_solved: Math.max(0, Math.round(input.blocksSolved)),
    completed_at: input.completedAt || new Date().toISOString(),
  };
  if (input.accuracyPct !== undefined) event.accuracy_pct = round(input.accuracyPct);
  if (input.errorRate !== undefined) event.error_rate = round(input.errorRate, 4);
  if (input.metricType !== undefined) event.metric_type = input.metricType;
  if (input.language !== undefined) event.language = input.language;

  queue.push(event);
  writeQueue(queue.length > MAX_QUEUE_ITEMS ? queue.slice(queue.length - MAX_QUEUE_ITEMS) : queue);
  return event;
};

export const flushActivityQueue = async (
  session: HodoiSession | null | undefined,
  fetchImpl: typeof fetch = fetch
): Promise<FlushResult> => {
  const pendingCount = getPendingActivityCount();
  if (
    !session ||
    session.mode !== 'connect' ||
    session.consentVersion !== CONSENT_VERSION ||
    !session.accessToken ||
    !session.issuer
  ) {
    return { sent: 0, pending: pendingCount };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { sent: 0, pending: pendingCount, error: 'Offline' };
  }

  const queue = readQueue();
  if (queue.length === 0) return { sent: 0, pending: 0 };

  const endpoint = `${session.issuer.replace(/\/+$/, '')}/connect/v1/events`;
  let sent = 0;
  let error: string | undefined;

  for (const event of queue) {
    const cloudEvent = {
      specversion: '1.0',
      id: event.id,
      source: 'urn:hodoi:app:dictation',
      type: 'hodoi.activity.completed.v1',
      time: event.completed_at,
      subject: `learner/${session.subject}`,
      data: {
        activity_id: event.activity_id,
        completion_id: event.completion_id,
        duration_sec: event.duration_sec,
        blocks_solved: event.blocks_solved,
        ...(event.accuracy_pct !== undefined ? { accuracy_pct: event.accuracy_pct } : {}),
        ...(event.error_rate !== undefined ? { error_rate: event.error_rate } : {}),
        ...(event.metric_type !== undefined ? { metric_type: event.metric_type } : {}),
        ...(event.language !== undefined ? { language: event.language } : {}),
      },
    };
    try {
      const response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.accessToken}`,
        },
        body: JSON.stringify(cloudEvent),
      });
      if (!response.ok) {
        error = `HODOI sync failed (${response.status})`;
        break;
      }
      sent++;
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Network error';
      break;
    }
  }

  if (sent > 0) writeQueue(queue.slice(sent));
  return { sent, pending: getPendingActivityCount(), ...(error ? { error } : {}) };
};
