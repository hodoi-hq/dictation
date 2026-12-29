import type { DictationLanguage, PracticeItem } from '../types';

const HANZI_RE = /[\u4e00-\u9fff]/;
const LATIN_RE = /[a-zA-Z]/;
const PINYIN_ONLY_RE = /[āēīōūǖĀĒĪŌŪǕǎěǐǒǔǚǍĚǏǑǓǙǘǜǗǛüÜ]/;
const PINYIN_LATIN_RE = /(?:zh|sh|q(?!u)|[jwzf]|i[èé]|u[òó])/i;
const VIETNAMESE_ONLY_RE = /[ảãạăằắẳẵặâầấẩẫậẻẽẹêềếểễệỉĩịỏõọôồốổỗộơờớởỡợủũụưừứửữựỷỹỵđ]/i;
const VIETNAMESE_RE = /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/i;

const TIMESTAMP_SOURCE = '(?:(\\d{1,2}):)?(\\d{1,2}):(\\d{1,2})[,.](\\d{1,3})';
const TIMESTAMP_LINE_RE = new RegExp(`${TIMESTAMP_SOURCE}\\s*-->\\s*${TIMESTAMP_SOURCE}`);

const MARKUP_IGNORED_BLOCK_RE = /^(?:WEBVTT|NOTE(?:\s|$)|STYLE(?:\s|$)|REGION(?:\s|$)|(?:Kind|Language):)/i;

interface RawCue {
  startTime: number;
  endTime: number;
  lines: string[];
}

const parseTimestamp = (hours: string | undefined, minutes: string, seconds: string, millis: string): number => {
  const h = hours ? parseInt(hours, 10) : 0;
  const m = parseInt(minutes, 10);
  const s = parseInt(seconds, 10);
  const ms = parseInt(millis.padEnd(3, '0').slice(0, 3), 10) / 1000;
  return h * 3600 + m * 60 + s + ms;
};

const cleanCueLine = (line: string): string =>
  line
    .replace(/<\d{2}:\d{2}:\d{2}\.\d{3}>/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\{\\[^}]+\}/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();

const parseRawCue = (block: string): RawCue | null => {
  const lines = block.split('\n').map((line) => line.trim());
  const firstLine = lines.find(Boolean);
  if (!firstLine || MARKUP_IGNORED_BLOCK_RE.test(firstLine)) return null;

  const timeLineIndex = lines.findIndex((line) => TIMESTAMP_LINE_RE.test(line));
  if (timeLineIndex === -1) return null;

  const match = lines[timeLineIndex].match(TIMESTAMP_LINE_RE);
  if (!match) return null;

  const startTime = parseTimestamp(match[1], match[2], match[3], match[4]);
  const endTime = Math.max(startTime, parseTimestamp(match[5], match[6], match[7], match[8]));
  const cleanedLines = lines
    .slice(timeLineIndex + 1)
    .map(cleanCueLine)
    .filter(Boolean);

  if (cleanedLines.length === 0) return null;

  return { startTime, endTime, lines: cleanedLines };
};

const normalizeLines = (
  lines: string[],
  language: DictationLanguage
): Pick<PracticeItem, 'text' | 'reading' | 'translation'> => {
  if (language === 'chinese') {
    if (lines.length === 1) {
      return { text: lines[0] };
    }
    if (lines.length === 2) {
      const [first, second] = lines;
      if (!HANZI_RE.test(second)) {
        if (PINYIN_ONLY_RE.test(second) && !VIETNAMESE_ONLY_RE.test(second)) {
          return { text: first, reading: second };
        }
        if (VIETNAMESE_ONLY_RE.test(second)) {
          return { text: first, translation: second };
        }
        if (PINYIN_LATIN_RE.test(second) && /[áàéèíìóòúù]/i.test(second)) {
          return { text: first, reading: second };
        }
        if (VIETNAMESE_RE.test(second)) {
          return { text: first, translation: second };
        }
        if (LATIN_RE.test(second)) {
          return { text: first, translation: second };
        }
      }
      return { text: `${first}${second}` };
    }
    if (HANZI_RE.test(lines[0]) && LATIN_RE.test(lines[1]) && !HANZI_RE.test(lines[1])) {
      return {
        text: lines[0],
        reading: lines[1],
        translation: lines.slice(2).join(' '),
      };
    }
    return { text: lines.join(' ') };
  }

  if (lines.length === 1) {
    return { text: lines[0] };
  }
  const lastLine = lines[lines.length - 1];
  if (VIETNAMESE_RE.test(lastLine) || HANZI_RE.test(lastLine)) {
    return { text: lines.slice(0, -1).join(' '), translation: lastLine };
  }
  return { text: lines.join(' ') };
};

export function parseSubtitles(
  rawText: string,
  languageHint?: DictationLanguage
): { items: PracticeItem[]; language: DictationLanguage } {
  const normalized = rawText.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  const blocks = normalized ? normalized.split(/\n[ \t]*\n/) : [];
  const rawCues = blocks
    .map((block) => parseRawCue(block))
    .filter((cue): cue is RawCue => cue !== null);

  const language: DictationLanguage =
    languageHint ??
    (rawCues.some((cue) => HANZI_RE.test(cue.lines[0] ?? '')) ? 'chinese' : 'english');

  const items = rawCues
    .map((cue) => ({ ...cue, ...normalizeLines(cue.lines, language) }))
    .filter((cue) => cue.text.trim().length > 0)
    .sort((a, b) => a.startTime - b.startTime)
    .map<PracticeItem>((cue, index) => ({
      id: `cue-${index + 1}`,
      startTime: cue.startTime,
      endTime: cue.endTime,
      text: cue.text,
      ...(cue.reading ? { reading: cue.reading } : {}),
      ...(cue.translation ? { translation: cue.translation } : {}),
    }));

  if (items.length === 0) {
    throw new Error('No valid subtitle cues found in the file.');
  }

  return { items, language };
}
