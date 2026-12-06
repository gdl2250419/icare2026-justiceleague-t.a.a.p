/** Small, dependency-free statistics helpers. All functions ignore nothing: filter nulls first. */

export const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;

export function median(a: number[]): number {
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function pearson(x: number[], y: number[]): number {
  const mx = mean(x), my = mean(y);
  let c = 0, vx = 0, vy = 0;
  for (let i = 0; i < x.length; i++) {
    c += (x[i] - mx) * (y[i] - my);
    vx += (x[i] - mx) ** 2;
    vy += (y[i] - my) ** 2;
  }
  return c / Math.sqrt(vx * vy);
}

/** Average ranks (ties share the mean rank). */
export function ranks(a: number[]): number[] {
  const idx = a.map((v, i) => [v, i] as const).sort((p, q) => p[0] - q[0]);
  const r = new Array<number>(a.length);
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) r[idx[k][1]] = avg;
    i = j + 1;
  }
  return r;
}

/** Spearman rank correlation: robust to outliers such as tiny, well-funded Batanes. */
export const spearman = (x: number[], y: number[]) => pearson(ranks(x), ranks(y));

/** Percentile rank in [0,1] of each value within its own array. */
export function percentileRanks(a: number[]): number[] {
  const r = ranks(a);
  return r.map((v) => (a.length === 1 ? 0.5 : (v - 1) / (a.length - 1)));
}

/** Ordinary least squares line, for the trend line on scatter plots. */
export function linearFit(x: number[], y: number[]) {
  const mx = mean(x), my = mean(y);
  let num = 0, den = 0;
  for (let i = 0; i < x.length; i++) { num += (x[i] - mx) * (y[i] - my); den += (x[i] - mx) ** 2; }
  const slope = num / den;
  return { slope, intercept: my - slope * mx };
}

/**
 * Plain-language strength label. Thresholds are deliberately conservative, so the UI never
 * calls a weak relationship "strong".
 */
export function strengthLabel(r: number): { word: string; level: 0 | 1 | 2 | 3 } {
  const a = Math.abs(r);
  if (a < 0.1) return { word: 'no meaningful', level: 0 };
  if (a < 0.3) return { word: 'a weak', level: 1 };
  if (a < 0.5) return { word: 'a moderate', level: 2 };
  return { word: 'a strong', level: 3 };
}

/**
 * Approximate two-sided p-value for a correlation coefficient (t-distribution approximated by
 * the normal, which is fine for n ≈ 80). Shown so reviewers can judge whether a pattern
 * could be chance.
 */
export function corrPValue(r: number, n: number): number {
  const t = (r * Math.sqrt(n - 2)) / Math.sqrt(Math.max(1e-12, 1 - r * r));
  const z = Math.abs(t);
  // Abramowitz-Stegun normal CDF approximation
  const p = 0.3275911, a1 = 0.254829592, a2 = -0.284496736, a3 = 1.421413741, a4 = -1.453152027, a5 = 1.061405429;
  const x = z / Math.SQRT2;
  const k = 1 / (1 + p * x);
  const erf = 1 - (((((a5 * k + a4) * k + a3) * k + a2) * k + a1) * k) * Math.exp(-x * x);
  return Math.max(0, Math.min(1, 1 - erf));
}
