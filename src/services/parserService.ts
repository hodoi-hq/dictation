import type { PracticeItem } from '../types';

const parseTimestamp = (timestampStr: string): number => {
  const match = timestampStr.match(/\[(\d{2}):(\d{2})\]/);
  if (!match) {
    throw new Error(`Invalid timestamp format: "${timestampStr}". Expected [mm:ss].`);
  }
  const minutes = parseInt(match[1], 10);
  const seconds = parseInt(match[2], 10);
  return minutes * 60 + seconds;
};

export const parseInput = (scriptText: string): PracticeItem[] => {
  const blocks = scriptText.trim().split(/\n\s*\n/);
  const practiceItems: PracticeItem[] = [];

  if (blocks.length === 0 || (blocks.length === 1 && !blocks[0])) {
      throw new Error("The script is empty. Please provide text in the specified format.");
  }

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    const lines = block.split('\n').map(line => line.trim()).filter(Boolean);

    if (lines.length !== 4) {
      throw new Error(`Formatting error in block #${i + 1}. Each block must contain exactly 4 lines: timestamp, Hanzi, Pinyin, and Vietnamese.`);
    }

    const [timestampLine, hanzi, pinyin, vietnamese] = lines;

    const timestamp = parseTimestamp(timestampLine);

    practiceItems.push({
      id: `item-${i}-${Date.now()}`,
      timestamp,
      hanzi,
      pinyin,
      vietnamese,
    });
  }
  
  // Sort by timestamp to ensure correct order and calculate end times
  practiceItems.sort((a, b) => a.timestamp - b.timestamp);

  // Calculate endTime for each item
  for (let i = 0; i < practiceItems.length; i++) {
    if (i < practiceItems.length - 1) {
      practiceItems[i].endTime = practiceItems[i + 1].timestamp;
    }
  }


  return practiceItems;
};