/** A run of differences: old items [aStart, aEnd) become new items [bStart, bEnd). */
export interface Hunk {
  aStart: number;
  aEnd: number;
  bStart: number;
  bEnd: number;
}

/** Longest-common-subsequence diff of two sequences, returned as hunks of differences. */
export function diffHunks<T>(a: T[], b: T[], eq: (x: T, y: T) => boolean = (x, y) => x === y): Hunk[] {
  const n = a.length;
  const m = b.length;
  // dp[i][j] = LCS length of a[i..] and b[j..]
  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i]![j] = eq(a[i]!, b[j]!) ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }
  const hunks: Hunk[] = [];
  let i = 0;
  let j = 0;
  let open: Hunk | null = null;
  const flush = () => {
    if (open) hunks.push(open);
    open = null;
  };
  while (i < n || j < m) {
    if (i < n && j < m && eq(a[i]!, b[j]!)) {
      flush();
      i++;
      j++;
    } else {
      open ??= { aStart: i, aEnd: i, bStart: j, bEnd: j };
      if (j < m && (i >= n || dp[i]![j + 1]! >= dp[i + 1]![j]!)) open.bEnd = ++j;
      else open.aEnd = ++i;
    }
  }
  flush();
  return hunks;
}

/** Words and the spaces between them, so a diff can change one word without touching its neighbours. */
export const tokenize = (s: string): string[] => s.match(/\S+|\s+/g) ?? [];
