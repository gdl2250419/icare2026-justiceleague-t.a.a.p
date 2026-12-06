/** Colour scales. Hex values mirror the CSS tokens so SVG and canvas (three.js) can use them. */
export const RISK = ['#fde9b6', '#f7c274', '#e88a45', '#c2502b', '#7f2418'];
export const BUDGET = ['#dbe8f4', '#a8c6e4', '#6a9ecf', '#3672ae', '#163f73'];

/** Quantize a 0..1 value into one of 5 classes. */
export const classOf = (v: number) => Math.max(0, Math.min(4, Math.floor(v * 5 - 1e-9)));
export const riskColor = (v01: number) => RISK[classOf(v01)];
export const budgetColor = (v01: number) => BUDGET[classOf(v01)];

/** Light text on the two darkest classes keeps labels at AA contrast. */
export const inkOn = (cls: number) => (cls >= 3 ? '#ffffff' : '#0f1b2d');

export const linear = (d0: number, d1: number, r0: number, r1: number) => (v: number) =>
  r0 + ((v - d0) / (d1 - d0 || 1)) * (r1 - r0);
