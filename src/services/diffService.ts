import type { DiffSegment } from '../types';
import { DiffStatus } from '../types';

export const isIgnoredChar = (char: string): boolean => /[\s\p{P}\p{Sc}]/u.test(char);

export const normalize = (str: string): string =>
  Array.from(str)
    .filter((char) => !isIgnoredChar(char))
    .join('')
    .toLowerCase();

// This is a simplified implementation of the Longest Common Subsequence algorithm
// to generate a diff between two strings.
export const generateDiff = (correct: string, userInput: string): DiffSegment[] => {
  const normCorrect = normalize(correct);
  const normUser = normalize(userInput);

  const m = normCorrect.length;
  const n = normUser.length;

  // Guard against accidental huge pastes freezing the UI or allocating large DP matrices.
  const MAX_DIFF_CELLS = 250_000;
  if (m * n > MAX_DIFF_CELLS) {
    if (normCorrect === normUser) {
      return normCorrect ? [{ text: normCorrect, status: DiffStatus.Correct }] : [];
    }
    const fallback: DiffSegment[] = [];
    if (normCorrect) fallback.push({ text: normCorrect, status: DiffStatus.Missing });
    if (normUser) fallback.push({ text: normUser.slice(0, 500), status: DiffStatus.Extra });
    return fallback;
  }
  
  // dp[i][j] will be the length of LCS of normCorrect[0..i-1] and normUser[0..j-1]
  const dp: number[][] = Array(m + 1).fill(0).map(() => Array(n + 1).fill(0));

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (normCorrect[i - 1] === normUser[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }

  // Backtrack from dp[m][n] to reconstruct the diff
  const diff: DiffSegment[] = [];
  let i = m;
  let j = n;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && normCorrect[i - 1] === normUser[j - 1]) {
      diff.unshift({ text: normCorrect[i - 1], status: DiffStatus.Correct });
      i--;
      j--;
    } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
      diff.unshift({ text: normUser[j - 1], status: DiffStatus.Extra });
      j--;
    } else if (i > 0 && (j === 0 || dp[i][j - 1] < dp[i - 1][j])) {
      diff.unshift({ text: normCorrect[i - 1], status: DiffStatus.Missing });
      i--;
    } else {
        // Should not be reached
        break;
    }
  }
  
  // Merge consecutive segments of the same status for better rendering
  if (diff.length === 0) return [];
  
  const mergedDiff: DiffSegment[] = [diff[0]];
  for(let k = 1; k < diff.length; k++) {
    const last = mergedDiff[mergedDiff.length - 1];
    if (diff[k].status === last.status) {
        last.text += diff[k].text;
    } else {
        mergedDiff.push(diff[k]);
    }
  }

  return mergedDiff;
};
