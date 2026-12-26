const editDistance = (a: string[], b: string[]): number => {
  const dp: number[][] = Array(a.length + 1).fill(null).map(() => Array(b.length + 1).fill(0));

  for (let i = 0; i <= a.length; i++) dp[i][0] = i;
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;

  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      if (a[i - 1] === b[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1];
      } else {
        dp[i][j] = Math.min(
          dp[i - 1][j] + 1,     // deletion
          dp[i][j - 1] + 1,     // insertion
          dp[i - 1][j - 1] + 1  // substitution
        );
      }
    }
  }

  return dp[a.length][b.length];
};

export const calculateWER = (reference: string, hypothesis: string): number => {
  const refWords = reference.trim().split(/\s+/);
  const hypWords = hypothesis.trim().split(/\s+/);
  const distance = editDistance(refWords, hypWords);
  return refWords.length > 0 ? distance / refWords.length : 0;
};

export const calculateCER = (reference: string, hypothesis: string): number => {
  const refChars = reference.replace(/\s/g, '').split('');
  const hypChars = hypothesis.replace(/\s/g, '').split('');
  const distance = editDistance(refChars, hypChars);
  return refChars.length > 0 ? distance / refChars.length : 0;
};
