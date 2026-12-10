/**
 * Funding: LGU disaster fund appropriations per family, by region and fiscal year
 * (funding_comparison). The backend keeps this separate from the score, so this page does too:
 * it sets funds beside the priority class, it does not combine them.
 *
 * - The decision-relevant flag the backend computes, relatively_low_funded_high_priority, leads.
 * - Hick's Law: one choice (fiscal year), as a segmented control.
 * - Ordered bars (ranking view), with the backend's "lowest third" flag shown as given.
 * - Where money lags risk, the decision guidance's response (risk/decision.py) is shown before the
 *   table: the early action plan, its lead agencies and legal basis.
 */
import { useMemo, useState } from 'react';
import { CLASS_STYLE, fmtDate, fmtPhp, fmtPhpBig, useModel } from '../api/model';
import type { FundingRow } from '../api/contract.gen';
import { BackendState, ClassBadge, Empty, PageHead, Segmented, SourceBadge, Takeaway } from '../components/ui';
import { href } from '../state/router';
import { useDecision } from '../api/client';
import type { Guide } from '../api/decision';
import { AgencyTags, ConfidenceTag } from '../components/decision';

export default function Funding() {
  const m = useModel();
  const d = useDecision();
  return (
    <>
      <PageHead eyebrow="Disaster funds" title="Local disaster funds beside typhoon priority"
        intro="How much each region's local governments set aside for disasters, per family, next to its typhoon priority." />
      <BackendState {...m} onRetry={m.retry} height={420}>
        {() => <Body m={m} guide={d.data ?? null} />}
      </BackendState>
    </>
  );
}

function Body({ m, guide }: { m: ReturnType<typeof useModel>; guide: Guide | null }) {
  const rows = useMemo(() => m.regions.flatMap((r) => r.funding), [m.regions]);
  const years = useMemo(() => [...new Set(rows.map((r) => r.fiscal_year))].sort((a, b) => a - b), [rows]);
  const [year, setYear] = useState(() => years.at(-1) ?? 0);
  if (!rows.length) return <Empty>The backend returned no funding rows.</Empty>;
  const list = rows.filter((r) => r.fiscal_year === year).sort((a, b) => (b.funding_per_family_php ?? -1) - (a.funding_per_family_php ?? -1));
  const max = Math.max(...list.map((r) => r.funding_per_family_php ?? 0), 1);
  const flagged = list.filter((r) => r.relatively_low_funded_high_priority);
  const gaps = guide?.regions.filter((r) => r.funding.gap_flag) ?? [];
  const modGaps = gaps.filter((r) => r.priority_classification === 'Moderate Priority');
  const anyYearFlagged = [...new Set(rows.filter((r) => r.relatively_low_funded_high_priority).map((r) => r.region_name))];
  return (
    <>
      <Takeaway meta={<SourceBadge>Model {m.header?.model} · computed {fmtDate(m.header?.at)}</SourceBadge>}>
        {flagged.length
          ? <>In FY {year}, {flagged.map((r) => r.region_name).join(', ')} {flagged.length === 1 ? 'is' : 'are'} both <strong>High Priority</strong> and in the lowest third for disaster funds per family.</>
          : <>In FY {year}, no High Priority region is in the lowest third for disaster funds per family.</>}
        {anyYearFlagged.length > 0 && <> Across all years, the backend flags: {anyYearFlagged.join(', ')}.</>}
        {modGaps.length > 0 && year === modGaps[0].funding.fiscal_year && <> {flagged.length ? 'Also' : 'But'} <strong>{modGaps.map((r) => r.region_short).join(', ')}</strong> {modGaps.length === 1 ? 'is' : 'are'} moderate priority with funds in the lowest third: the action plan recommends early action plans there.</>}
      </Takeaway>

      {gaps.length > 0 && guide && (() => {
        // the same response applies to every flagged region: say it once, then list where
        const act = gaps[0].actions.find((x) => x.id === 'fund');
        return (
          <section className="card fund-resp" style={{ marginTop: 'var(--s5)' }} aria-labelledby="gap-h">
            <div className="fund-resp__head">
              <span className="eyebrow">Recommended response</span>
              <h2 id="gap-h">{act?.title ?? 'Draft an early action plan'}</h2>
              {act && <AgencyTags ids={act.agencies} guide={guide} />}
              <p className="card__sub">For regions with moderate or high priority whose local disaster funds per family are in the lowest third (FY {gaps[0].funding.fiscal_year}). Plan what to buy, for whom and on which trigger. {act?.basis}.</p>
            </div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Region</th><th>Priority</th><th className="num">Funds per family</th><th>Lowest of {gaps[0].funding.regions_compared}</th><th>Ranking confidence</th><th /></tr></thead>
                <tbody>
                  {gaps.map((r) => (
                    <tr key={r.region_psgc}>
                      <td><strong>{r.region_short}</strong></td>
                      <td><ClassBadge value={r.priority_classification} short /></td>
                      <td className="num"><strong className="fund-resp__php">₱{r.funding.per_family_php?.toLocaleString('en-PH') ?? '–'}</strong></td>
                      <td>{r.funding.rank_lowest_first ? ordinal(r.funding.rank_lowest_first) : '–'}</td>
                      <td><ConfidenceTag c={r.confidence} /></td>
                      <td><a href={href({ page: 'plan', focus: r.region_psgc })}>See its plan</a></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })()}

      <section className="card" style={{ marginTop: 'var(--s5)' }} aria-labelledby="fy-h">
        <div className="card__head">
          <div>
            <h2 id="fy-h">Approved LGU disaster funds per family, FY {year}</h2>
            <p className="card__sub">Pesos per family, highest first. Bar colour shows the priority class.</p>
          </div>
          {years.length <= 4
            ? <Segmented label="Fiscal year" value={String(year)} onChange={(v) => setYear(+v)} options={years.map((y) => ({ value: String(y), label: String(y) }))} />
            : <label className="field" style={{ minWidth: 140 }}>Fiscal year
              <select value={year} onChange={(e) => setYear(+e.target.value)}>{years.map((y) => <option key={y}>{y}</option>)}</select>
            </label>}
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Region</th><th>Class</th><th style={{ minWidth: 200 }}>Per family</th><th className="num">Per exposed family</th><th className="num">Approved total</th><th className="num">LGUs reporting</th><th>Backend flags</th></tr></thead>
            <tbody>{list.map((r) => <FundingRowView key={r.region_psgc} r={r} max={max} />)}</tbody>
          </table>
        </div>
      </section>
      <p className="note" style={{ marginTop: 'var(--s5)' }}>
        "Lowest third" only compares regions in the same year; it does not measure need. National funds are not included, and zero means not reported. <a href={href({ page: 'method' })}>More on the data</a>
      </p>
    </>
  );
}

function FundingRowView({ r, max }: { r: FundingRow; max: number }) {
  const style = CLASS_STYLE[r.priority_classification];
  return (
    <tr style={r.relatively_low_funded_high_priority ? { background: 'var(--warn-bg)' } : undefined}>
      <td><a href={href({ page: 'area', id: r.region_psgc })}><strong>{r.region_name}</strong></a></td>
      <td><ClassBadge value={r.priority_classification} short /></td>
      <td>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <span className="scorebar" aria-hidden="true">{r.funding_per_family_php != null && <b style={{ width: `${(r.funding_per_family_php / max) * 100}%`, background: style.color }} />}</span>
          <strong style={{ minWidth: 64, textAlign: 'right' }}>{fmtPhp(r.funding_per_family_php)}</strong>
        </div>
      </td>
      <td className="num">{fmtPhp(r.funding_per_exposed_family_php)}</td>
      <td className="num">{fmtPhpBig(r.approved_funding_php)}</td>
      <td className="num">{r.lgus_reporting} / {r.lgus_expected}</td>
      <td className="small">
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {r.relatively_low_funded_high_priority && <span className="flag">Low-funded &amp; High Priority</span>}
          {r.relatively_low_funded && !r.relatively_low_funded_high_priority && <span className="flag">Lowest third</span>}
          {r.relative_funding_status !== 'compared' && <span className="flag">{r.relative_funding_status.replace(/_/g, ' ')}</span>}
        </div>
        {r.warnings.length > 0 && <details><summary>{r.warnings.length} note{r.warnings.length === 1 ? '' : 's'}</summary><ul className="warnings">{r.warnings.map((w) => <li key={w}>{w}</li>)}</ul></details>}
      </td>
    </tr>
  );
}

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'].at(n % 10) ?? 'th'}`;
