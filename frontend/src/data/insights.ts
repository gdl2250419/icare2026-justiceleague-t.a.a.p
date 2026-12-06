/**
 * Data-generated headline findings. The text is built from computed statistics, so the wording
 * automatically softens if the data does not support a strong claim.
 */
import type { Province } from './model';
import { corrPValue, median, pearson, spearman, strengthLabel } from '../lib/stats';

export interface Relationship {
  key: 'budget-poverty' | 'exposure-poverty' | 'exposure-budget';
  n: number; rho: number; r: number; p: number; strength: ReturnType<typeof strengthLabel>;
  sentence: string;
}

function rel(key: Relationship['key'], xs: number[], ys: number[], describe: (rho: number, s: string) => string): Relationship {
  const rho = spearman(xs, ys), r = pearson(xs, ys);
  const strength = strengthLabel(rho);
  return { key, n: xs.length, rho, r, p: corrPValue(rho, xs.length), strength, sentence: describe(rho, strength.word) };
}

export function computeInsights(ps: Province[]) {
  const v = ps.filter((p) => p.poverty2023 != null && p.ldrrmfPerCapita2023 != null);
  const pov = v.map((p) => p.poverty2023!), bud = v.map((p) => p.ldrrmfPerCapita2023!), exp = v.map((p) => p.exposure);
  const mPov = median(pov), mBud = median(bud), mExp = median(exp);

  const budgetPoverty = rel('budget-poverty', bud, pov, (rho, w) =>
    w === 'no meaningful'
      ? 'Disaster funding per person does not rise with poverty: poorer provinces get no more per person than richer ones.'
      : `There is ${w} ${rho < 0 ? 'negative' : 'positive'} relationship: ${rho < 0 ? 'poorer provinces tend to have less' : 'poorer provinces tend to have more'} disaster funding per person.`);
  const exposurePoverty = rel('exposure-poverty', exp, pov, (rho, w) =>
    w === 'no meaningful'
      ? 'Provinces near recent damaging cyclone tracks are not systematically poorer or richer.'
      : `There is ${w} ${rho > 0 ? 'positive' : 'negative'} relationship: provinces near recent damaging cyclone tracks tend to be ${rho > 0 ? 'poorer' : 'less poor'}.`);
  const exposureBudget = rel('exposure-budget', exp, bud, (rho, w) =>
    w === 'no meaningful'
      ? 'Disaster funding per person does not track cyclone exposure.'
      : `There is ${w} ${rho > 0 ? 'positive' : 'negative'} relationship between exposure and disaster funding per person.`);

  const concern = v.filter((p) => p.poverty2023! > mPov && p.ldrrmfPerCapita2023! < mBud);
  const triple = concern.filter((p) => p.exposure > mExp);
  const totalPoorK = v.reduce((s, p) => s + (p.poverty.find((x) => x.year === 2023)?.poorPopK ?? 0), 0);
  const triplePoorK = triple.reduce((s, p) => s + (p.poverty.find((x) => x.year === 2023)?.poorPopK ?? 0), 0);

  return {
    n: v.length, mPov, mBud, mExp,
    budgetPoverty, exposurePoverty, exposureBudget,
    concern, triple, totalPoorK, triplePoorK,
    headline: `${triple.length} of ${v.length} provinces combine above-median poverty, below-median disaster funding per person and above-median cyclone exposure. Together they are home to about ${(triplePoorK / 1000).toFixed(1)} million poor people.`,
  };
}

export const fmtRho = (r: Relationship) => `Spearman ρ = ${r.rho.toFixed(2)} (n = ${r.n}, p ${r.p < 0.001 ? '< 0.001' : `≈ ${r.p.toFixed(2)}`})`;
