/** Small shared UI pieces. Similarity: every page uses these, so the same idea always looks the same. */
import type { ReactNode } from 'react';
import { RISK, BUDGET } from '../lib/scales';

/** Marks anything synthetic, external, or approximated. Required wherever such data is shown. */
export function IllustrativeBadge({ label = 'Illustrative data', title }: { label?: string; title?: string }) {
  return (
    <span className="badge badge--illus" title={title ?? 'Synthetic, external or approximated data. Not from the official ICARE datasets.'}>
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 1 11 10H1z" fill="none" stroke="currentColor" strokeWidth="1.4" /><path d="M6 5v2.2M6 8.4v.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>
      {label}
    </span>
  );
}

export function SourceBadge({ children }: { children: ReactNode }) {
  return <span className="badge badge--data">{children}</span>;
}

/** Plain-language headline that leads every screen. */
export function Takeaway({ children, meta }: { children: ReactNode; meta?: ReactNode }) {
  return (
    <section className="takeaway" aria-label="Key takeaway">
      <span className="eyebrow">Key takeaway</span>
      <p className="takeaway__text">{children}</p>
      {meta && <div className="takeaway__meta">{meta}</div>}
    </section>
  );
}

export function PageHead({ eyebrow, title, intro }: { eyebrow: string; title: string; intro?: ReactNode }) {
  return (
    <header className="page-head">
      <span className="eyebrow">{eyebrow}</span>
      <h1>{title}</h1>
      {intro && <p style={{ color: 'var(--ink-2)', maxWidth: '75ch' }}>{intro}</p>}
    </header>
  );
}

/* ---------- loading / empty / error states ---------- */
export function Loading({ label = 'Loading data…', height = 260 }: { label?: string; height?: number }) {
  return (
    <div role="status" aria-live="polite" className="skeleton" style={{ height }}>
      <span className="sr-only">{label}</span>
    </div>
  );
}
export function Empty({ children = 'No areas match the current filters.' }: { children?: ReactNode }) {
  return <div className="state" role="status"><p>{children}</p></div>;
}
export function ErrorState({ message, onRetry }: { message?: string; onRetry?: () => void }) {
  return (
    <div className="state" role="alert">
      <p><strong>Something went wrong loading this view.</strong></p>
      {message && <p style={{ fontSize: '0.8rem' }}>{message}</p>}
      {onRetry && <button className="btn" onClick={onRetry}>Try again</button>}
    </div>
  );
}

/* ---------- legends ---------- */
export function RampLegend({ kind, low, high, title }: { kind: 'risk' | 'budget'; low: string; high: string; title: string }) {
  const ramp = kind === 'risk' ? RISK : BUDGET;
  return (
    <div className="legend" aria-label={`${title} legend: ${low} to ${high}`}>
      <strong style={{ color: 'var(--ink)' }}>{title}</strong>
      <span>{low}</span>
      <span className="legend__ramp" aria-hidden="true">{ramp.map((c) => <span key={c} style={{ background: c }} />)}</span>
      <span>{high}</span>
    </div>
  );
}

export function Kpi({ label, value, note, badge }: { label: string; value: ReactNode; note?: ReactNode; badge?: ReactNode }) {
  return (
    <div className="card kpi">
      <span className="kpi__label">{label}</span>
      <span className="kpi__value">{value}</span>
      {note && <span className="kpi__note">{note}</span>}
      {badge}
    </div>
  );
}

/** Segmented control. Hick's Law: 2 to 4 visible choices, never a long dropdown for key toggles. */
export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}
