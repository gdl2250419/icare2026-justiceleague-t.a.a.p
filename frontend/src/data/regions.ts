/**
 * Region summaries for the region information card, derived from the provincial data.
 *
 * Honesty notes (shown in the card):
 * - Regional poverty here is a population-weighted average of the provincial PSA 2023 estimates,
 *   using our derived population. It is close to, but not the same as, PSA's official regional figure.
 * - NCR is not in the provincial dataset (its cities are highly urbanised cities), so ranks are
 *   "of the regions in this dataset".
 */
import type { Province } from './model';

export const REGION_NAMES: Record<string, string> = {
  'Region I': 'Ilocos Region', 'Region II': 'Cagayan Valley', 'Region III': 'Central Luzon', 'Region IV-A': 'CALABARZON',
  MIMAROPA: 'MIMAROPA', 'Region V': 'Bicol Region', 'Region VI': 'Western Visayas', 'Region VII': 'Central Visayas',
  NIR: 'Negros Island Region', 'Region VIII': 'Eastern Visayas', 'Region IX': 'Zamboanga Peninsula', 'Region X': 'Northern Mindanao',
  'Region XI': 'Davao Region', 'Region XII': 'SOCCSKSARGEN', 'Region XIII': 'Caraga', CAR: 'Cordillera Administrative Region',
  BARMM: 'Bangsamoro (BARMM)',
};

export const TOP_N = 20;

export interface RegionSummary {
  code: string;
  name: string;
  provinces: Province[]; // poorest first
  poverty: number | null; // population-weighted %, 2023
  povertyRank: number; // 1 = poorest region in this dataset
  regionCount: number;
  fundPerPerson: number | null; // population-weighted ₱ per person, 2023
  inTopN: number; // provinces in the national top-N for overlap priority
  poorest: Province | null;
}

function weighted(ps: Province[], v: (p: Province) => number | null) {
  let num = 0, den = 0, n = 0, plain = 0;
  for (const p of ps) {
    const x = v(p);
    if (x == null) continue;
    n++; plain += x;
    if (p.popEstK) { num += x * p.popEstK; den += p.popEstK; }
  }
  if (den > 0) return num / den;
  return n ? plain / n : null;
}

export function regionSummaries(provinces: Province[]): Map<string, RegionSummary> {
  const by = new Map<string, Province[]>();
  for (const p of provinces) by.set(p.region, [...(by.get(p.region) ?? []), p]);
  const rows: RegionSummary[] = [...by].map(([code, ps]) => {
    const sorted = [...ps].sort((a, b) => (b.poverty2023 ?? -1) - (a.poverty2023 ?? -1));
    return {
      code, name: REGION_NAMES[code] ?? code, provinces: sorted,
      poverty: weighted(ps, (p) => p.poverty2023),
      povertyRank: 0, regionCount: by.size,
      fundPerPerson: weighted(ps, (p) => p.ldrrmfPerCapita2023),
      inTopN: ps.filter((p) => p.priorityRank <= TOP_N).length,
      poorest: sorted.find((p) => p.poverty2023 != null) ?? null,
    };
  });
  [...rows].sort((a, b) => (b.poverty ?? -1) - (a.poverty ?? -1)).forEach((r, i) => { r.povertyRank = i + 1; });
  return new Map(rows.map((r) => [r.code, r]));
}
