import type { PracticeItem } from '../types';

interface SrtCue {
  id: number;
  startTime: number;
  endTime: number;
  text: string;
  pinyin?: string;
}

const parseSrtTimestamp = (timestamp: string): number => {
  // SRT time format is HH:MM:SS,ms
  const [h, m, s, ms] = timestamp.replace(',', '.').split(/[:.]/).map(parseFloat);
  if (isNaN(h) || isNaN(m) || isNaN(s) || isNaN(ms)) {
    return 0;
  }
  return h * 3600 + m * 60 + s + ms / 1000;
};

export const parseSrt = (srtText: string): SrtCue[] => {
  const cues: SrtCue[] = [];
  // Normalize line endings and split into blocks
  const blocks = srtText.trim().replace(/\r/g, '').split(/\n\s*\n/);

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i].trim();
    if (!block) continue;

    const lines = block.split('\n');
    if (lines.length === 0) continue;

    let id: number;
    let timeLineIndex: number;
    let textStartIndex: number;

    const timeMatchOnFirstLine = lines[0].match(/(\d{2}:\d{2}:\d{2},\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2},\d{3})/);
    const isFirstLineNumericId = /^\d+$/.test(lines[0].trim());

    if (timeMatchOnFirstLine) {
      // ID is missing, first line is timestamp
      id = i + 1; // Use block index as a fallback ID
      timeLineIndex = 0;
      textStartIndex = 1;
    } else if (isFirstLineNumericId && lines.length > 1) {
      // Standard format: ID, then timestamp
      id = parseInt(lines[0].trim(), 10);
      timeLineIndex = 1;
      textStartIndex = 2;
    } else {
      // Unrecognized format for this block
      console.warn(`Skipping malformed SRT block #${i + 1}:`, block);
      continue;
    }

    const timeLine = lines[timeLineIndex];
    if (!timeLine) continue;

    const timeMatch = timeLine.match(/(\d{2}:\d{2}:\d{2},\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2},\d{3})/);
    if (!timeMatch) {
      console.warn(`Skipping SRT block #${i + 1} due to invalid timestamp:`, timeLine);
      continue;
    }
    
    // Check if there is any text content
    if (lines.length <= textStartIndex) {
      console.warn(`Skipping SRT block #${i + 1} because it has no text content.`);
      continue;
    }

    const startTime = parseSrtTimestamp(timeMatch[1]);
    const endTime = parseSrtTimestamp(timeMatch[2]);
    const textLines = lines.slice(textStartIndex);
    const textContent = textLines.join('\n').trim();

    // Check if text is not empty after trimming
    if (!textContent) {
        console.warn(`Skipping SRT block #${i+1} because text is empty.`);
        continue;
    }

    let text: string;
    let pinyin: string | undefined;

    // Check for Hanzi + Pinyin format by looking at non-empty lines
    const trimmedLines = textLines.map(l => l.trim()).filter(Boolean);
    if (trimmedLines.length > 1) {
        const potentialHanzi = trimmedLines[0];
        const potentialPinyin = trimmedLines[1];
        const hasHanzi = /[\u4e00-\u9fa5]/.test(potentialHanzi);
        const isPinyin = /[a-zA-Z]/.test(potentialPinyin) && !/[\u4e00-\u9fa5]/.test(potentialPinyin);

        if (hasHanzi && isPinyin) {
            text = potentialHanzi;
            pinyin = trimmedLines.slice(1).join(' ');
        } else {
            text = textContent; // Fallback to original content with newlines
        }
    } else {
        text = textContent;
    }

    cues.push({ id, startTime, endTime, text, pinyin });
  }
  return cues;
};

const calculateOverlap = (cue1: SrtCue, cue2: SrtCue): number => {
    const start = Math.max(cue1.startTime, cue2.startTime);
    const end = Math.min(cue1.endTime, cue2.endTime);
    return Math.max(0, end - start);
}

export const parseSrtToPracticeItems = (srtText: string): PracticeItem[] => {
  const practiceItems: PracticeItem[] = [];
  // Normalize line endings and split into blocks
  const blocks = srtText.trim().replace(/\r/g, '').split(/\n\s*\n/);

  if (blocks.length === 0 || (blocks.length === 1 && !blocks[0].trim())) {
    throw new Error("The SRT file is empty. Please provide a valid SRT file.");
  }

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i].trim();
    if (!block) continue;

    const lines = block.split('\n').map(line => line.trim()).filter(Boolean);
    
    if (lines.length !== 4) {
      throw new Error(`Formatting error in SRT block #${i + 1}. Each block must contain exactly 4 lines: timestamp, Chinese (Hanzi), Pinyin, and Vietnamese.`);
    }

    const [timeLine, hanzi, pinyin, vietnamese] = lines;

    // Validate timestamp format
    const timeMatch = timeLine.match(/(\d{2}:\d{2},\d{3})\s*-->\s*(\d{2}:\d{2},\d{3})/);
    if (!timeMatch) {
      throw new Error(`Invalid timestamp format in SRT block #${i + 1}: ${timeLine}. Expected format: MM:SS,mmm --> MM:SS,mmm`);
    }

    // Validate that we have Chinese characters in the second line
    if (!/[\u4e00-\u9fa5]/.test(hanzi)) {
      throw new Error(`Block #${i + 1}: Second line should contain Chinese characters (Hanzi).`);
    }

    // Validate that the third line looks like Pinyin (contains Latin letters)
    if (!/[a-zA-Z]/.test(pinyin)) {
      throw new Error(`Block #${i + 1}: Third line should contain Pinyin (Latin letters).`);
    }

    // Parse timestamps (MM:SS,mmm format)
    const parseSimpleTimestamp = (timestamp: string): number => {
      const [m, s, ms] = timestamp.replace(',', '.').split(/[:.]/).map(parseFloat);
      if (isNaN(m) || isNaN(s) || isNaN(ms)) {
        return 0;
      }
      return m * 60 + s + ms / 1000;
    };

    const startTime = parseSimpleTimestamp(timeMatch[1]);
    const endTime = parseSimpleTimestamp(timeMatch[2]);

    practiceItems.push({
      id: `srt-item-${i + 1}-${Date.now()}`,
      timestamp: startTime,
      endTime: endTime,
      hanzi,
      pinyin,
      vietnamese,
    });
  }

  // Sort by timestamp to ensure correct order
  practiceItems.sort((a, b) => a.timestamp - b.timestamp);

  return practiceItems;
};

export const mergeSrtsToPracticeItems = (
  chineseSrtText: string,
  vietnameseSrtText: string
): PracticeItem[] => {
  const chineseCues = parseSrt(chineseSrtText);
  const vietnameseCues = parseSrt(vietnameseSrtText);

  if (chineseCues.length === 0) {
      throw new Error("The Chinese SRT file appears to be empty or incorrectly formatted.");
  }
   if (vietnameseCues.length === 0) {
      throw new Error("The Vietnamese SRT file appears to be empty or incorrectly formatted.");
  }

  const practiceItems: PracticeItem[] = [];

  for (const chineseCue of chineseCues) {
    let bestMatch: SrtCue | null = null;
    let maxOverlap = 0;

    // Find the Vietnamese cue with the greatest time overlap
    for (const vietnameseCue of vietnameseCues) {
      const overlap = calculateOverlap(chineseCue, vietnameseCue);
      if (overlap > maxOverlap) {
        maxOverlap = overlap;
        bestMatch = vietnameseCue;
      }
    }
    
    // Only create an item if there's a plausible match (e.g., some overlap)
    if (bestMatch && maxOverlap > 0) {
      practiceItems.push({
        id: `srt-item-${chineseCue.id}-${Date.now()}`,
        timestamp: chineseCue.startTime,
        endTime: chineseCue.endTime,
        hanzi: chineseCue.text,
        vietnamese: bestMatch.text,
        pinyin: chineseCue.pinyin || '', // Pinyin is now available from SRT files
      });
    } else {
        console.warn(`No matching Vietnamese cue found for Chinese cue at ${chineseCue.startTime}`);
    }
  }
  
  // Sort by timestamp to ensure correct order
  practiceItems.sort((a, b) => a.timestamp - b.timestamp);
  
  if (practiceItems.length === 0) {
    throw new Error("Could not find any matching subtitles based on timestamps. Please ensure both SRT files correspond to the same video.");
  }

  return practiceItems;
};

/**
 * Parse standard English SRT file to practice items
 * Supports two formats:
 * 
 * Format 1 (English only):
 * 1
 * 00:00:07,867 --> 00:00:11,633
 * Hello, this is 6 Minute English
 * from BBC Learning English.
 * 
 * Format 2 (English + Vietnamese meaning):
 * 1
 * 00:00:00,690 --> 00:00:04,770
 * I've been meaning to ask you for some advice about restaurants.
 * Tôi định hỏi ý kiến cậu về mấy quán ăn.
 */
export const parseEnglishSrtToPracticeItems = (srtText: string): PracticeItem[] => {
  const practiceItems: PracticeItem[] = [];
  // Normalize line endings and split into blocks
  const blocks = srtText.trim().replace(/\r/g, '').split(/\n\s*\n/);

  if (blocks.length === 0 || (blocks.length === 1 && !blocks[0].trim())) {
    throw new Error("The English SRT file appears to be empty or incorrectly formatted.");
  }

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i].trim();
    if (!block) continue;

    const lines = block.split('\n');
    if (lines.length === 0) continue;

    let id: number;
    let timeLineIndex: number;
    let textStartIndex: number;

    const timeMatchOnFirstLine = lines[0].match(/(\d{2}:\d{2}:\d{2},\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2},\d{3})/);
    const isFirstLineNumericId = /^\d+$/.test(lines[0].trim());

    if (timeMatchOnFirstLine) {
      // ID is missing, first line is timestamp
      id = i + 1;
      timeLineIndex = 0;
      textStartIndex = 1;
    } else if (isFirstLineNumericId && lines.length > 1) {
      // Standard format: ID, then timestamp
      id = parseInt(lines[0].trim(), 10);
      timeLineIndex = 1;
      textStartIndex = 2;
    } else {
      console.warn(`Skipping malformed SRT block #${i + 1}:`, block);
      continue;
    }

    const timeLine = lines[timeLineIndex];
    if (!timeLine) continue;

    const timeMatch = timeLine.match(/(\d{2}:\d{2}:\d{2},\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2},\d{3})/);
    if (!timeMatch) {
      console.warn(`Skipping SRT block #${i + 1} due to invalid timestamp:`, timeLine);
      continue;
    }

    // Check if there is any text content
    if (lines.length <= textStartIndex) {
      console.warn(`Skipping SRT block #${i + 1} because it has no text content.`);
      continue;
    }

    const startTime = parseSrtTimestamp(timeMatch[1]);
    const endTime = parseSrtTimestamp(timeMatch[2]);
    
    // Get all text lines after timestamp
    const textLines = lines.slice(textStartIndex).map(l => l.trim()).filter(Boolean);
    
    if (textLines.length === 0) {
      console.warn(`Skipping SRT block #${i + 1} because text is empty.`);
      continue;
    }

    let englishText: string;
    let vietnameseText: string = '';

    // Check if last line contains Vietnamese (has Vietnamese-specific characters or patterns)
    // Vietnamese uses Latin alphabet with diacritics like: ô, ơ, ư, ă, â, ê, đ and tone marks
    const vietnamesePattern = /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/i;
    
    if (textLines.length >= 2) {
      const lastLine = textLines[textLines.length - 1];
      const hasVietnamese = vietnamesePattern.test(lastLine);
      
      if (hasVietnamese) {
        // Last line is Vietnamese translation
        vietnameseText = lastLine;
        englishText = textLines.slice(0, -1).join(' ');
      } else {
        // All lines are English (multi-line subtitle)
        englishText = textLines.join(' ');
      }
    } else {
      // Single line - just English
      englishText = textLines[0];
    }

    practiceItems.push({
      id: `eng-srt-item-${id}-${Date.now()}`,
      timestamp: startTime,
      endTime: endTime,
      english: englishText,
      // Empty values for Chinese fields
      hanzi: '',
      pinyin: '',
      vietnamese: vietnameseText,
    });
  }

  if (practiceItems.length === 0) {
    throw new Error("The English SRT file appears to be empty or incorrectly formatted.");
  }

  // Sort by timestamp to ensure correct order
  practiceItems.sort((a, b) => a.timestamp - b.timestamp);

  return practiceItems;
};