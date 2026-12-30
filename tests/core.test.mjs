import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { registerHooks } from 'node:module';

// Resolve extensionless relative TypeScript imports when loading src directly under Node.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && !/\.[a-z0-9]+$/i.test(specifier)) {
      try {
        return nextResolve(`${specifier}.ts`, context);
      } catch {
        // fall through to Node's resolver
      }
    }
    return nextResolve(specifier, context);
  },
});

const { normalize, generateDiff, isIgnoredChar } = await import('../src/services/diffService.ts');
const { parseSubtitles } = await import('../src/services/srtParserService.ts');
const { calculateWER, calculateCER } = await import('../src/services/metrics.ts');
const { VaultService } = await import('../src/services/vaultService.ts');
const { getYouTubeUrlInfo } = await import('../src/services/youtubeService.ts');
const { CONSENT_VERSION, generatePkce } = await import('../src/services/hodoiAuth.ts');
const {
  hashActivityId,
  enqueueActivity,
  flushActivityQueue,
  getQueuedActivityEvents,
  getPendingActivityCount,
  clearActivityQueue,
  MAX_QUEUE_ITEMS,
} = await import('../src/services/activitySync.ts');

const baseSession = {
  subject: '11111111-1111-4111-8111-111111111111',
  displayName: 'Test User',
  mode: 'connect',
  issuer: 'https://connect.hodoi.example',
  accessToken: 'test-access-token',
  consentVersion: CONSENT_VERSION,
  consentedAt: '2026-12-26T00:00:00.000Z',
};

beforeEach(() => {
  clearActivityQueue();
});

test('diffService normalizes punctuation and whitespace', () => {
  assert.equal(normalize('Hello, World! 你好，世界！'), 'helloworld你好世界');
});

test('diffService ignores smart quotes, dashes, brackets, currency and CJK punctuation consistently', () => {
  const sample = '“Hi”—(it\'s) [ok] £5$ €¥ 你好，世界！《书》「读」';
  const normalized = normalize(sample);
  assert.equal(normalized, 'hiitsok5你好世界书读');
  const filtered = Array.from(sample)
    .filter((char) => !isIgnoredChar(char))
    .join('')
    .toLowerCase();
  assert.equal(normalized, filtered);

  for (const ch of ['’', '‘', '“', '”', '-', '–', '—', '(', ')', '[', ']', '£', '$', '€', '¥', '。', '，', '！', '？', '；', '：', '、', '（', '）', '《', '》', '「', '」', ' ', '\n']) {
    assert.equal(isIgnoredChar(ch), true, `expected ignored: ${ch}`);
  }
  for (const ch of ['a', '你', '5', 'Z']) {
    assert.equal(isIgnoredChar(ch), false, `expected kept: ${ch}`);
  }
});

test('diffService reports correct, extra, and missing segments', () => {
  assert.deepEqual(generateDiff('Hello, world!', 'hello world'), [
    { text: 'helloworld', status: 'correct' },
  ]);
  assert.deepEqual(generateDiff('abx', 'ab'), [
    { text: 'ab', status: 'correct' },
    { text: 'x', status: 'missing' },
  ]);
  assert.deepEqual(generateDiff('ab', 'abx'), [
    { text: 'ab', status: 'correct' },
    { text: 'x', status: 'extra' },
  ]);
  const mixed = generateDiff('abcd', 'axcd');
  assert.equal(mixed.map((segment) => segment.text).join('').includes('x'), true);
  for (let i = 1; i < mixed.length; i++) {
    assert.notEqual(mixed[i].status, mixed[i - 1].status);
  }
});

test('parseSubtitles parses BBC English SRT with and without Vietnamese translation', () => {
  const { items, language } = parseSubtitles(`1
00:00:07,867 --> 00:00:11,633
Hello, this is 6 Minute English
from BBC Learning English.

2
00:00:12,000 --> 00:00:14,000
I've been meaning to ask you for some advice about restaurants.
Tôi định hỏi ý kiến cậu về mấy quán ăn.`);
  assert.equal(language, 'english');
  assert.equal(items.length, 2);
  assert.equal(items[0].id, 'cue-1');
  assert.ok(Math.abs(items[0].startTime - 7.867) < 0.0001);
  assert.ok(Math.abs(items[0].endTime - 11.633) < 0.0001);
  assert.equal(items[0].text, 'Hello, this is 6 Minute English from BBC Learning English.');
  assert.equal(items[0].reading, undefined);
  assert.equal(items[0].translation, undefined);
  assert.equal(items[1].id, 'cue-2');
  assert.equal(items[1].text, "I've been meaning to ask you for some advice about restaurants.");
  assert.equal(items[1].translation, 'Tôi định hỏi ý kiến cậu về mấy quán ăn.');
});

test('parseSubtitles parses legacy 4-line Chinese SRT with MM:SS,mmm timestamps', () => {
  const { items, language } = parseSubtitles(`00:01,577 --> 00:02,277
第一课
Dì yī kè
Bài 1

00:02,887 --> 00:05,407
周末你有什么打算？
Zhōumò nǐ yǒu shénme dǎsuàn?
Cuối tuần bạn có dự định gì?`);
  assert.equal(language, 'chinese');
  assert.equal(items.length, 2);
  assert.equal(items[0].id, 'cue-1');
  assert.equal(items[0].text, '第一课');
  assert.equal(items[0].reading, 'Dì yī kè');
  assert.equal(items[0].translation, 'Bài 1');
  assert.ok(Math.abs(items[0].startTime - 1.577) < 0.0001);
  assert.ok(Math.abs(items[0].endTime - 2.277) < 0.0001);
  assert.equal(items[1].text, '周末你有什么打算？');
  assert.equal(items[1].reading, 'Zhōumò nǐ yǒu shénme dǎsuàn?');
  assert.equal(items[1].translation, 'Cuối tuần bạn có dự định gì?');
});

test('parseSubtitles parses standard Chinese SRT blocks with HH:MM:SS,mmm timestamps', () => {
  const { items, language } = parseSubtitles(`1
00:00:01,000 --> 00:00:02,000
你好

2
00:00:02,000 --> 00:00:03,000
谢谢
Xièxie

3
00:00:03,000 --> 00:00:04,000
我是中国人
Wǒ shì zhōngguó rén

4
00:00:04,000 --> 00:00:05,000
再见
Tạm biệt

5
00:00:05,000 --> 00:00:06,000
你好
Xin chào`);
  assert.equal(language, 'chinese');
  assert.equal(items.length, 5);
  assert.equal(items[0].text, '你好');
  assert.equal(items[0].reading, undefined);
  assert.equal(items[0].translation, undefined);
  assert.equal(items[1].text, '谢谢');
  assert.equal(items[1].reading, 'Xièxie');
  assert.equal(items[1].translation, undefined);
  assert.equal(items[2].text, '我是中国人');
  assert.equal(items[2].reading, 'Wǒ shì zhōngguó rén');
  assert.equal(items[2].translation, undefined);
  assert.equal(items[3].text, '再见');
  assert.equal(items[3].reading, undefined);
  assert.equal(items[3].translation, 'Tạm biệt');
  assert.equal(items[4].text, '你好');
  assert.equal(items[4].reading, undefined);
  assert.equal(items[4].translation, 'Xin chào');
});

test('parseSubtitles parses WebVTT with BOM, header blocks, inline tags, entities and cue settings', () => {
  const { items, language } = parseSubtitles(`\uFEFFWEBVTT
Kind: captions
Language: en

NOTE comment
ignored

STYLE
::cue { color: white }

cue-id
00:00:01.000 --> 00:00:03.500 align:start position:0%
<v Speaker>Hello &amp; welcome</v>
<00:00:02.000>to the show

2
00:00:04.000 --> 00:00:06.000
It&#39;s &lt;great&gt;{\\an8} &quot;today&quot;&nbsp;now`);
  assert.equal(language, 'english');
  assert.equal(items.length, 2);
  assert.equal(items[0].text, 'Hello & welcome to the show');
  assert.ok(Math.abs(items[0].startTime - 1) < 0.0001);
  assert.ok(Math.abs(items[0].endTime - 3.5) < 0.0001);
  assert.equal(items[1].text, 'It\'s <great> "today" now');
  assert.equal(items[1].id, 'cue-2');
});

test('parseSubtitles normalizes bilingual English/Chinese and Chinese/English imports', () => {
  const englishWithChinese = parseSubtitles(`1
00:00:01,000 --> 00:00:02,000
Hello world
你好世界

2
00:00:02,000 --> 00:00:03,000
Goodbye
再见`);
  assert.equal(englishWithChinese.language, 'english');
  assert.equal(englishWithChinese.items[0].text, 'Hello world');
  assert.equal(englishWithChinese.items[0].translation, '你好世界');
  assert.equal(englishWithChinese.items[1].text, 'Goodbye');
  assert.equal(englishWithChinese.items[1].translation, '再见');

  const chineseWithEnglish = parseSubtitles(`1
00:00:01,000 --> 00:00:02,000
你好世界
Hello world

2
00:00:02,000 --> 00:00:03,000
再见
Goodbye`);
  assert.equal(chineseWithEnglish.language, 'chinese');
  assert.equal(chineseWithEnglish.items[0].text, '你好世界');
  assert.equal(chineseWithEnglish.items[0].translation, 'Hello world');
  assert.equal(chineseWithEnglish.items[1].text, '再见');
  assert.equal(chineseWithEnglish.items[1].translation, 'Goodbye');
});

test('parseSubtitles detects Pinyin and Vietnamese second lines on Chinese cues', () => {
  const pinyin = parseSubtitles(`1
00:00:01,000 --> 00:00:02,000
谢谢
Xièxie

2
00:00:02,000 --> 00:00:03,000
我是中国人
Wǒ shì zhōngguó rén`);
  assert.equal(pinyin.language, 'chinese');
  assert.equal(pinyin.items[0].reading, 'Xièxie');
  assert.equal(pinyin.items[0].translation, undefined);
  assert.equal(pinyin.items[1].reading, 'Wǒ shì zhōngguó rén');

  const vietnamese = parseSubtitles(`1
00:00:01,000 --> 00:00:02,000
再见
Tạm biệt

2
00:00:02,000 --> 00:00:03,000
你好
Xin chào`);
  assert.equal(vietnamese.language, 'chinese');
  assert.equal(vietnamese.items[0].translation, 'Tạm biệt');
  assert.equal(vietnamese.items[1].translation, 'Xin chào');
});

test('parseSubtitles rejects files with no valid cues', () => {
  assert.throws(() => parseSubtitles('WEBVTT\n\nNOTE only a note'), /No valid subtitle cues found/);
});

test('WER and CER math is correct and exposed by VaultService', () => {
  assert.equal(calculateWER('the quick brown fox', 'the quick fox'), 0.25);
  assert.equal(calculateWER('the quick brown fox', 'the quick brown fox'), 0);
  assert.equal(calculateCER('你好世界', '你好世'), 0.25);
  assert.equal(calculateCER('你好世界', '你好世界'), 0);
  assert.equal(VaultService.calculateWER('a b c', 'a x c'), calculateWER('a b c', 'a x c'));
  assert.equal(VaultService.calculateCER('你好世界', '你好世'), calculateCER('你好世界', '你好世'));
});

test('VaultService.extractVideoIdFromItemId reads trailing 11-character video IDs', () => {
  assert.equal(
    VaultService.extractVideoIdFromItemId('the-psychology-of-gift-giving-6-minute-english_q_97OvHN0jQ'),
    'q_97OvHN0jQ',
  );
  assert.equal(VaultService.extractVideoIdFromItemId('slug_dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(VaultService.extractVideoIdFromItemId('001'), undefined);
  assert.equal(VaultService.extractVideoIdFromItemId('slug_short'), undefined);
  assert.equal(VaultService.extractVideoIdFromItemId('slug_dQw4w9WgXcQextra'), undefined);
});

test('VaultService.attachYoutubeVideo preserves metadata and attaches or clears the video ID', () => {
  const itemId = 'the-psychology-of-gift-giving-6-minute-english_q_97OvHN0jQ';
  const progress = {
    metric_type: 'WER',
    latest: null,
    previous: null,
    delta_vs_previous: null,
    trend: 'none',
  };
  const metadata = {
    version: 1,
    folder_path: '/vaults/demo',
    folder_display_name: 'Demo Vault',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    completion_rules: { accuracy_pct_threshold: 90 },
    motivational_youtube_url: 'https://www.youtube.com/playlist?list=PL123',
    items: [
      {
        id: itemId,
        audio_file: `${itemId}.webm`,
        subtitle_file: `${itemId}.srt`,
        last_practiced: null,
        status: 'pending',
        progress,
      },
    ],
  };

  const attached = VaultService.attachYoutubeVideo(metadata, itemId, 'dQw4w9WgXcQ');
  assert.equal(attached.items[0].youtube_video_id, 'dQw4w9WgXcQ');
  assert.equal(attached.items[0].id, itemId);
  assert.equal(attached.items[0].audio_file, `${itemId}.webm`);
  assert.deepEqual(attached.items[0].progress, progress);
  assert.equal(attached.motivational_youtube_url, metadata.motivational_youtube_url);
  assert.equal(attached.folder_path, metadata.folder_path);
  assert.equal(attached.folder_display_name, metadata.folder_display_name);
  assert.deepEqual(attached.completion_rules, metadata.completion_rules);
  assert.equal(metadata.items[0].youtube_video_id, undefined);

  const cleared = VaultService.attachYoutubeVideo(attached, itemId, undefined);
  assert.equal(cleared.items[0].youtube_video_id, undefined);
  assert.equal(cleared.items[0].id, itemId);
  assert.equal(cleared.motivational_youtube_url, metadata.motivational_youtube_url);
  assert.equal(attached.items[0].youtube_video_id, 'dQw4w9WgXcQ');
});

test('VaultService.upsertYoutubeItem creates subtitle-only items and updates them without losing progress', () => {
  const itemId = 'lesson_dQw4w9WgXcQ';
  const metadata = {
    version: 1,
    folder_path: '/vaults/demo',
    folder_display_name: 'Demo Vault',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    completion_rules: { accuracy_pct_threshold: 90 },
    items: [],
  };

  const created = VaultService.upsertYoutubeItem(metadata, {
    id: itemId,
    title: 'Original Title',
    subtitle_file: `${itemId}.srt`,
    youtube_video_id: 'dQw4w9WgXcQ',
  });
  assert.equal(created.items.length, 1);
  assert.equal(created.items[0].id, itemId);
  assert.equal(created.items[0].title, 'Original Title');
  assert.equal(created.items[0].audio_file, null);
  assert.equal(created.items[0].subtitle_file, `${itemId}.srt`);
  assert.equal(created.items[0].youtube_video_id, 'dQw4w9WgXcQ');
  assert.equal(created.items[0].url_youtube, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(created.items[0].status, 'pending');
  assert.equal(created.items[0].progress.latest, null);

  const progress = {
    metric_type: 'WER',
    latest: {
      timestamp: '2026-01-02T00:00:00.000Z',
      accuracy_pct: 95,
      wer: 0.05,
      time_sec: 42,
      wpm: 30,
      hints_used: 0,
    },
    previous: null,
    delta_vs_previous: null,
    trend: 'improving',
  };
  const practiced = {
    ...created,
    items: [
      {
        ...created.items[0],
        last_practiced: '2026-01-02T00:00:00.000Z',
        status: 'completed',
        progress,
      },
    ],
  };

  const updated = VaultService.upsertYoutubeItem(practiced, {
    id: itemId,
    title: 'Updated Title',
    subtitle_file: `${itemId}.srt`,
    youtube_video_id: 'q_97OvHN0jQ',
  });
  assert.equal(updated.items.length, 1);
  assert.equal(updated.items[0].title, 'Updated Title');
  assert.equal(updated.items[0].youtube_video_id, 'q_97OvHN0jQ');
  assert.equal(updated.items[0].url_youtube, 'https://www.youtube.com/watch?v=q_97OvHN0jQ');
  assert.equal(updated.items[0].audio_file, null);
  assert.equal(updated.items[0].status, 'completed');
  assert.equal(updated.items[0].last_practiced, '2026-01-02T00:00:00.000Z');
  assert.deepEqual(updated.items[0].progress, progress);
});

test('VaultService.removeVaultItem removes only the target item and preserves the rest', () => {
  const progress = {
    metric_type: 'WER',
    latest: null,
    previous: null,
    delta_vs_previous: null,
    trend: 'none',
  };
  const makeItem = (id) => ({
    id,
    audio_file: `${id}.mp3`,
    subtitle_file: `${id}.srt`,
    last_practiced: null,
    status: 'pending',
    progress,
  });
  const metadata = {
    version: 1,
    folder_path: '/vaults/demo',
    folder_display_name: 'Demo Vault',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    completion_rules: { accuracy_pct_threshold: 90 },
    items: [makeItem('keep-a'), makeItem('remove-me'), makeItem('keep-b')],
  };

  const updated = VaultService.removeVaultItem(metadata, 'remove-me');
  assert.deepEqual(updated.items.map((item) => item.id), ['keep-a', 'keep-b']);
  assert.deepEqual(updated.items[0], metadata.items[0]);
  assert.deepEqual(updated.items[1], metadata.items[2]);
  assert.equal(updated.folder_path, metadata.folder_path);
  assert.equal(metadata.items.length, 3);
  assert.notEqual(updated.updated_at, metadata.updated_at);
});

test('VaultService.updateItemDraft sanitizes draft bounds and preserves completed status', () => {
  const progress = {
    metric_type: 'WER',
    latest: null,
    previous: null,
    delta_vs_previous: null,
    trend: 'none',
  };
  const metadata = {
    version: 1,
    folder_path: '/vaults/demo',
    folder_display_name: 'Demo Vault',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    completion_rules: { accuracy_pct_threshold: 90 },
    items: [
      {
        id: 'pending-item',
        audio_file: 'pending-item.mp3',
        subtitle_file: 'pending-item.srt',
        last_practiced: null,
        status: 'pending',
        progress,
      },
      {
        id: 'completed-item',
        audio_file: 'completed-item.mp3',
        subtitle_file: 'completed-item.srt',
        last_practiced: '2026-01-01T00:00:00.000Z',
        status: 'completed',
        progress,
      },
    ],
  };
  const updatedAt = '2026-01-02T00:00:00.000Z';

  const updated = VaultService.updateItemDraft(metadata, 'pending-item', {
    current_index: 99,
    total_blocks: 5,
    answered_indices: [3, 1, 1, -2, 5, 2.9],
    hints_used: -3,
    accumulated_time_sec: -5,
    updated_at: updatedAt,
  });

  assert.equal(updated.items[0].status, 'practicing');
  assert.deepEqual(updated.items[0].draft, {
    current_index: 4,
    total_blocks: 5,
    answered_indices: [1, 2, 3],
    hints_used: 0,
    accumulated_time_sec: 0,
    updated_at: updatedAt,
  });
  assert.equal(updated.items[1].status, 'completed');
  assert.equal(metadata.items[0].status, 'pending');
  assert.equal(metadata.items[0].draft, undefined);

  const completed = VaultService.updateItemDraft(metadata, 'completed-item', {
    current_index: 3,
    total_blocks: 2,
    answered_indices: [1],
    hints_used: 2,
    accumulated_time_sec: 12.5,
    updated_at: updatedAt,
  });
  assert.equal(completed.items[1].status, 'completed');
  assert.equal(completed.items[1].draft.current_index, 1);
  assert.deepEqual(completed.items[1].draft.answered_indices, [1]);
  assert.equal(completed.items[1].draft.hints_used, 2);
  assert.equal(completed.items[1].draft.accumulated_time_sec, 12.5);

  assert.equal(
    VaultService.updateItemDraft(metadata, 'missing-item', {
      current_index: 0,
      total_blocks: 1,
      answered_indices: [],
      hints_used: 0,
      accumulated_time_sec: 0,
      updated_at: updatedAt,
    }),
    metadata,
  );
});

test('VaultService.clearItemDraft removes draft and restores pending or completed status', () => {
  const makeItem = (id, status, accuracy) => ({
    id,
    audio_file: `${id}.mp3`,
    subtitle_file: `${id}.srt`,
    last_practiced: null,
    status,
    progress: {
      metric_type: 'WER',
      latest: accuracy === null
        ? null
        : {
            timestamp: '2026-01-01T00:00:00.000Z',
            accuracy_pct: accuracy,
            wer: 0,
            time_sec: 10,
            wpm: 20,
            hints_used: 0,
          },
      previous: null,
      delta_vs_previous: null,
      trend: 'none',
    },
    draft: {
      current_index: 1,
      total_blocks: 3,
      answered_indices: [0],
      hints_used: 1,
      accumulated_time_sec: 5,
      updated_at: '2026-01-02T00:00:00.000Z',
    },
  });
  const metadata = {
    version: 1,
    folder_path: '/vaults/demo',
    folder_display_name: 'Demo Vault',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    completion_rules: { accuracy_pct_threshold: 90 },
    items: [
      makeItem('draft-no-latest', 'practicing', null),
      makeItem('draft-low', 'practicing', 50),
      makeItem('draft-high', 'practicing', 95),
    ],
  };

  const noLatest = VaultService.clearItemDraft(metadata, 'draft-no-latest');
  assert.equal(noLatest.items[0].draft, undefined);
  assert.equal(noLatest.items[0].status, 'pending');
  assert.equal(metadata.items[0].draft.total_blocks, 3);

  const low = VaultService.clearItemDraft(metadata, 'draft-low');
  assert.equal(low.items[1].draft, undefined);
  assert.equal(low.items[1].status, 'pending');

  const high = VaultService.clearItemDraft(metadata, 'draft-high');
  assert.equal(high.items[2].draft, undefined);
  assert.equal(high.items[2].status, 'completed');

  assert.equal(VaultService.clearItemDraft(metadata, 'missing-item'), metadata);
});

test('VaultService.updateItemProgress clears any existing draft when finishing a session', () => {
  const metadata = {
    version: 1,
    folder_path: '/vaults/demo',
    folder_display_name: 'Demo Vault',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    completion_rules: { accuracy_pct_threshold: 90 },
    items: [
      {
        id: 'lesson-1',
        audio_file: 'lesson-1.mp3',
        subtitle_file: 'lesson-1.srt',
        last_practiced: null,
        status: 'practicing',
        progress: {
          metric_type: 'WER',
          latest: null,
          previous: null,
          delta_vs_previous: null,
          trend: 'none',
        },
        draft: {
          current_index: 2,
          total_blocks: 4,
          answered_indices: [0, 1],
          hints_used: 1,
          accumulated_time_sec: 30,
          updated_at: '2026-01-02T00:00:00.000Z',
        },
      },
    ],
  };

  const finished = VaultService.updateItemProgress(
    metadata,
    'lesson-1',
    {
      timestamp: '2026-01-03T00:00:00.000Z',
      accuracy_pct: 100,
      wer: 0,
      time_sec: 45,
      wpm: 30,
      hints_used: 1,
    },
    'english',
  );

  assert.equal(finished.items[0].status, 'completed');
  assert.equal(finished.items[0].draft, undefined);
  assert.equal(metadata.items[0].draft.current_index, 2);
});

test('VaultService.renameRecentVault and removeRecentVault update recent vaults and cached metadata', () => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, String(value)); },
    removeItem: (key) => { store.delete(key); },
  };
  try {
    store.set('recent_vaults', JSON.stringify([
      { folderPath: '/vaults/a', displayName: 'A', lastUsed: '2026-01-01T00:00:00.000Z' },
      { folderPath: '/vaults/b', displayName: 'B', lastUsed: '2026-01-02T00:00:00.000Z' },
    ]));
    store.set('vault_metadata_/vaults/a', '{"folder_path":"/vaults/a"}');

    VaultService.renameRecentVault('/vaults/a', 'Renamed A');
    assert.deepEqual(VaultService.getRecentVaults().map((vault) => vault.displayName), ['Renamed A', 'B']);
    assert.equal(VaultService.loadVaultMetadataFromStorage('/vaults/a').folder_path, '/vaults/a');

    const updated = VaultService.removeRecentVault('/vaults/a');
    assert.equal(updated.length, 1);
    assert.equal(updated[0].folderPath, '/vaults/b');
    assert.deepEqual(VaultService.getRecentVaults().map((vault) => vault.folderPath), ['/vaults/b']);
    assert.equal(store.has('vault_metadata_/vaults/a'), false);
    assert.equal(VaultService.loadVaultMetadataFromStorage('/vaults/a'), null);
  } finally {
    delete globalThis.localStorage;
  }
});

test('hashActivityId returns a SHA-256 hex prefix and never the raw path', async () => {
  const raw = 'C:\\Users\\alice\\Vaults\\secret-lesson-42.mp3';
  const hashed = await hashActivityId(raw);
  const expected = createHash('sha256').update(raw).digest('hex').slice(0, 16);
  assert.equal(hashed, expected);
  assert.equal(hashed.length, 16);
  assert.equal(hashed.includes('secret'), false);
  assert.equal(hashed.includes('alice'), false);
});

test('generatePkce creates independent state, nonce and S256 verifier', async () => {
  const first = await generatePkce();
  const second = await generatePkce();
  assert.match(first.codeVerifier, /^[\w-]{43}$/);
  assert.match(first.codeChallenge, /^[\w-]{43}$/);
  assert.match(first.state, /^[\w-]{22}$/);
  assert.match(first.nonce, /^[\w-]{22}$/);
  assert.notEqual(first.state, second.state);
  assert.notEqual(first.nonce, second.nonce);
  const digest = createHash('sha256').update(first.codeVerifier).digest('base64url');
  assert.equal(first.codeChallenge, digest);
});

test('enqueueActivity stores only privacy-preserving fields without path or filename leakage', async () => {
  const rawPath = 'C:\\Users\\alice\\Vaults\\secret-lesson-42.mp3';
  const event = await enqueueActivity(
    {
      rawActivityId: rawPath,
      completionId: 'completion-1',
      durationSec: 123.6,
      blocksSolved: 12,
      accuracyPct: 91.234,
      errorRate: 0.08765,
      metricType: 'WER',
      language: 'english',
      completedAt: '2026-12-26T10:00:00.000Z',
    },
    baseSession,
  );

  assert.ok(event);
  assert.deepEqual(Object.keys(event).sort(), [
    'accuracy_pct',
    'activity_id',
    'blocks_solved',
    'completed_at',
    'completion_id',
    'duration_sec',
    'error_rate',
    'id',
    'language',
    'metric_type',
  ]);
  assert.equal(typeof event.id, 'string');
  assert.equal(event.completion_id, 'completion-1');
  assert.equal(event.activity_id, await hashActivityId(rawPath));
  assert.equal(event.duration_sec, 124);
  assert.equal(event.blocks_solved, 12);
  assert.equal(event.accuracy_pct, 91.23);
  assert.equal(event.error_rate, 0.0877);
  assert.equal(event.completed_at, '2026-12-26T10:00:00.000Z');

  const serialized = JSON.stringify(getQueuedActivityEvents());
  for (const secret of ['alice', 'Vaults', 'secret-lesson', '.mp3', 'Users']) {
    assert.equal(serialized.includes(secret), false, `queue leaked ${secret}`);
  }
});

test('enqueueActivity deduplicates by completion_id', async () => {
  const input = {
    rawActivityId: 'lesson-1',
    completionId: 'same-completion',
    durationSec: 60,
    blocksSolved: 5,
  };
  const first = await enqueueActivity(input, baseSession);
  const second = await enqueueActivity(input, baseSession);
  assert.equal(getPendingActivityCount(), 1);
  assert.equal(second.id, first.id);
  assert.equal(getQueuedActivityEvents().length, 1);
});

test('queue is bounded to 500 items with FIFO eviction', async () => {
  assert.equal(MAX_QUEUE_ITEMS, 500);
  for (let i = 0; i < 505; i++) {
    await enqueueActivity(
      {
        rawActivityId: `raw-${i}`,
        completionId: `completion-${i}`,
        durationSec: i,
        blocksSolved: 1,
      },
      baseSession,
    );
  }
  const queue = getQueuedActivityEvents();
  assert.equal(queue.length, 500);
  assert.equal(queue[0].completion_id, 'completion-5');
  assert.equal(queue[queue.length - 1].completion_id, 'completion-504');
});

test('enqueue and flush enforce the current consent version and connect mode', async () => {
  let fetchCalls = 0;
  const mockFetch = async () => {
    fetchCalls++;
    return { ok: true, status: 200 };
  };

  const staleSession = { ...baseSession, consentVersion: 'old-version' };
  const refused = await enqueueActivity(
    { rawActivityId: 'lesson', completionId: 'c-stale', durationSec: 10, blocksSolved: 1 },
    staleSession,
  );
  assert.equal(refused, null);
  assert.equal(getPendingActivityCount(), 0);

  const localSession = { ...baseSession, mode: 'local_rehearsal', accessToken: undefined };
  const localRefused = await enqueueActivity(
    { rawActivityId: 'lesson', completionId: 'c-local', durationSec: 10, blocksSolved: 1 },
    localSession,
  );
  assert.equal(localRefused, null);
  assert.equal(getPendingActivityCount(), 0);

  const ok = await enqueueActivity(
    { rawActivityId: 'lesson', completionId: 'c-ok', durationSec: 10, blocksSolved: 1 },
    baseSession,
  );
  assert.ok(ok);

  const staleFlush = await flushActivityQueue(staleSession, mockFetch);
  assert.equal(staleFlush.sent, 0);
  assert.equal(staleFlush.pending, 1);
  assert.equal(fetchCalls, 0);

  const localFlush = await flushActivityQueue(localSession, mockFetch);
  assert.equal(localFlush.sent, 0);
  assert.equal(localFlush.pending, 1);
  assert.equal(fetchCalls, 0);
});

test('flushActivityQueue posts CloudEvents to HODOI Connect and empties the queue', async () => {
  const rawPath = '/home/alice/private/vault/secret-audio.mp3';
  const completionId = '22222222-2222-4222-8222-222222222222';
  await enqueueActivity(
    {
      rawActivityId: rawPath,
      completionId,
      durationSec: 45,
      blocksSolved: 3,
      accuracyPct: 100,
      errorRate: 0,
      metricType: 'CER',
      language: 'chinese',
    },
    baseSession,
  );

  const calls = [];
  const mockFetch = async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 200 };
  };

  const result = await flushActivityQueue(baseSession, mockFetch);
  assert.equal(result.sent, 1);
  assert.equal(result.pending, 0);
  assert.equal(getPendingActivityCount(), 0);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://connect.hodoi.example/connect/v1/events');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer test-access-token');
  assert.equal(calls[0].init.headers['Content-Type'], 'application/json');

  const body = JSON.parse(calls[0].init.body);
  assert.deepEqual(Object.keys(body).sort(), [
    'data',
    'id',
    'source',
    'specversion',
    'subject',
    'time',
    'type',
  ]);
  assert.equal(body.specversion, '1.0');
  assert.match(body.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(body.type, 'hodoi.activity.completed.v1');
  assert.equal(body.source, 'urn:hodoi:app:dictation');
  assert.match(body.source, /^urn:hodoi:app:[a-z][a-z0-9-]{0,47}$/);
  assert.equal(body.subject, `learner/${baseSession.subject}`);
  assert.match(body.subject, /^learner\/[a-f0-9-]{36}$/);
  assert.equal(new Date(body.time).toISOString(), body.time);

  assert.deepEqual(Object.keys(body.data).sort(), [
    'accuracy_pct',
    'activity_id',
    'blocks_solved',
    'completion_id',
    'duration_sec',
    'error_rate',
    'language',
    'metric_type',
  ]);
  assert.equal(Object.hasOwn(body.data, 'id'), false);
  assert.equal(Object.hasOwn(body.data, 'completed_at'), false);
  assert.equal(body.data.completion_id, completionId);
  assert.equal(body.data.activity_id, await hashActivityId(rawPath));
  assert.match(body.data.activity_id, /^[A-Za-z0-9_-]{1,80}$/);
  assert.equal(body.data.duration_sec, 45);
  assert.equal(body.data.blocks_solved, 3);
  assert.equal(body.data.accuracy_pct, 100);
  assert.equal(body.data.error_rate, 0);
  assert.equal(body.data.metric_type, 'CER');
  assert.equal(body.data.language, 'chinese');
  assert.equal(JSON.stringify(body).includes('secret-audio'), false);
  assert.equal(JSON.stringify(body).includes('/home/alice'), false);

  const again = await flushActivityQueue(baseSession, mockFetch);
  assert.equal(again.sent, 0);
  assert.equal(calls.length, 1);
});

test('flushActivityQueue keeps events queued when network fails and reports error', async () => {
  await enqueueActivity(
    { rawActivityId: 'lesson', completionId: 'c-offline', durationSec: 30, blocksSolved: 2 },
    baseSession,
  );

  const failingFetch = async () => {
    throw new Error('network down');
  };
  const failed = await flushActivityQueue(baseSession, failingFetch);
  assert.equal(failed.sent, 0);
  assert.equal(failed.pending, 1);
  assert.equal(failed.error, 'network down');
  assert.equal(getPendingActivityCount(), 1);

  const retryFetch = async () => ({ ok: true, status: 200 });
  const retried = await flushActivityQueue(baseSession, retryFetch);
  assert.equal(retried.sent, 1);
  assert.equal(retried.pending, 0);
});

test('flushActivityQueue leaves events queued on a non-2xx response', async () => {
  await enqueueActivity(
    { rawActivityId: 'lesson', completionId: 'c-500', durationSec: 30, blocksSolved: 2 },
    baseSession,
  );
  const result = await flushActivityQueue(baseSession, async () => ({ ok: false, status: 500 }));
  assert.equal(result.sent, 0);
  assert.equal(result.pending, 1);
  assert.match(result.error, /500/);
  assert.equal(getPendingActivityCount(), 1);
});

test('getYouTubeUrlInfo handles standard videos, query order, playlists, and unembeddable mixes', () => {
  assert.deepEqual(
    getYouTubeUrlInfo('https://www.youtube.com/watch?v=dQw4w9WgXcQ'),
    { type: 'video', id: 'dQw4w9WgXcQ' },
  );
  assert.deepEqual(
    getYouTubeUrlInfo('https://www.youtube.com/watch?si=abc123&v=dQw4w9WgXcQ&t=42'),
    { type: 'video', id: 'dQw4w9WgXcQ' },
  );
  assert.deepEqual(
    getYouTubeUrlInfo('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=RDdQw4w9WgXcQ&start_radio=1'),
    { type: 'video', id: 'dQw4w9WgXcQ' },
  );
  assert.deepEqual(
    getYouTubeUrlInfo('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=WL'),
    { type: 'video', id: 'dQw4w9WgXcQ' },
  );
  assert.deepEqual(
    getYouTubeUrlInfo('https://www.youtube.com/playlist?list=PL1234567890'),
    { type: 'playlist', id: 'PL1234567890' },
  );
  assert.deepEqual(
    getYouTubeUrlInfo('https://youtu.be/dQw4w9WgXcQ?si=xyz'),
    { type: 'video', id: 'dQw4w9WgXcQ' },
  );
  assert.deepEqual(
    getYouTubeUrlInfo('https://m.youtube.com/live/dQw4w9WgXcQ'),
    { type: 'video', id: 'dQw4w9WgXcQ' },
  );
  assert.equal(getYouTubeUrlInfo('https://vimeo.com/123456'), null);
});
