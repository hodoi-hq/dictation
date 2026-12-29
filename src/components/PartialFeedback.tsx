import React from 'react';
import { isIgnoredChar, normalize } from '../services/diffService';

interface PartialFeedbackProps {
  correct: string;
  userInput: string;
  compact?: boolean;
}

const PartialFeedback: React.FC<PartialFeedbackProps> = ({ correct, userInput, compact = false }) => {
  const normCorrect = normalize(correct);
  const normUserInput = normalize(userInput);

  const m = normCorrect.length;
  const n = normUserInput.length;

  // Step 1: Build the DP table for LCS lengths
  const dp: number[][] = Array(m + 1).fill(0).map(() => Array(n + 1).fill(0));
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (normCorrect[i - 1] === normUserInput[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }

  // Step 2: Backtrack to find indices of LCS characters in the correct string
  const correctLcsIndices = new Set<number>();
  let i = m;
  let j = n;
  while (i > 0 && j > 0) {
    if (normCorrect[i - 1] === normUserInput[j - 1]) {
      correctLcsIndices.add(i - 1);
      i--;
      j--;
    } else if (dp[i - 1][j] > dp[i][j - 1]) {
      i--;
    } else {
      j--;
    }
  }

  // Step 3: Build the feedback display based on LCS indices
  const feedback: { text: string; status: 'correct' | 'placeholder' | 'punctuation' }[] = [];
  let normalizedIndex = 0;
  for (const char of correct) {
    if (isIgnoredChar(char)) {
      feedback.push({ text: char, status: 'punctuation' });
    } else {
      if (correctLcsIndices.has(normalizedIndex)) {
        feedback.push({ text: char, status: 'correct' });
      } else {
        feedback.push({ text: '•', status: 'placeholder' });
      }
      normalizedIndex++;
    }
  }

  return (
    <div className={compact
      ? 'text-base sm:text-lg font-mono whitespace-pre-wrap break-words tracking-wider leading-snug'
      : 'p-4 bg-black/40 rounded-xl border border-white/[0.07] text-2xl font-mono whitespace-pre-wrap break-words text-center tracking-widest'
    }>
      {feedback.map((segment, index) => (
        <span
          key={index}
          className={
            segment.status === 'correct'
              ? 'text-brand-success'
              : 'text-brand-text-dim'
          }
        >
          {segment.text}
        </span>
      ))}
    </div>
  );
};

export default PartialFeedback;
