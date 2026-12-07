/** Small shared UI pieces. Similarity: every page uses these, so the same idea always looks the same. */
import type { ReactNode } from 'react';
import type { ApiError } from '../api/client';
import { CLASS_STYLE } from '../api/model';
import type { PriorityClass } from '../api/contract.gen';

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

/* ---------- loading / empty / error / stale ---------- */
export function Loading({ label = 'Loading data from the backend…', height = 260 }: { label?: string; height?: number }) {
  return (
    <div role="status" aria-live="polite" className="skeleton" style={{ height }}>
      <span className="sr-only">{label}</span>
    </div>
  );
}
export function Empty({ children = 'No data returned by the backend.' }: { children?: ReactNode }) {
  return <div className="state" role="status"><p>{children}</p></div>;
}

/**
 * Loading, error and stale states for anything that comes from the backend, in one place
 * (Similarity: every view reports the backend's state the same way). Children render only when
 * the data is there; nothing is ever filled in.
 */
export function BackendState({ status, error, stale, staleError, onRetry, height = 260, children }: {
  status: 'idle' | 'loading' | 'ready' | 'error'; error?: ApiError; stale?: boolean; staleError?: ApiError;
  onRetry?: () => void; height?: number; children: () => ReactNode;
}) {
  if (status === 'error') {
    return (
      <div className="state" role="alert">
        <p><strong>{error?.kind === 'not_built' ? 'The backend has not produced this data yet.' : 'No data: the backend did not answer.'}</strong></p>
        {error && <p style={{ fontSize: '0.8rem', maxWidth: '60ch' }}>{error.message}</p>}
        {onRetry && <button className="btn" onClick={onRetry}>Try again</button>}
      </div>
    );
  }
  if (status !== 'ready') return <Loading height={height} />;
  return (
    <>
      {stale && (
        <p className="note note--warn" role="status" style={{ marginBottom: 'var(--s3)' }}>
          Showing the last data received. Refreshing from the backend failed{staleError ? `: ${staleError.message}` : '.'}
          {onRetry && <> <button className="btn btn--ghost" style={{ minHeight: 32, padding: '2px 10px' }} onClick={onRetry}>Retry</button></>}
        </p>
      )}
      {children()}
    </>
  );
}

/** The backend's priority class, in its own words. */
export function ClassBadge({ value, short = false }: { value: PriorityClass; short?: boolean }) {
  const s = CLASS_STYLE[value];
  return <span className="badge" style={{ background: s.color, color: s.ink }}>{short ? s.short : value}</span>;
}

/** Horizontal 0–100 bar with the backend's class thresholds marked as ticks. */
export function ScoreBar({ score, thresholds, color, label }: { score: number | null; thresholds: number[]; color: string; label: string }) {
  return (
    <span className="scorebar" role="img" aria-label={score == null ? `${label}: no score` : `${label}: ${score.toFixed(1)} of 100`}>
      {score != null && <b style={{ width: `${score}%`, background: color }} />}
      {thresholds.filter((t) => t > 0).map((t) => <i key={t} style={{ left: `${t}%` }} />)}
    </span>
  );
}

export function Kpi({ label, value, note, badge, dots, tone, tier }: {
  label: string; value: ReactNode; note?: ReactNode; badge?: ReactNode;
  /** Dot matrix: `total` dots, the first `filled` in `color` (a part of a whole, counted, not estimated). */
  dots?: { total: number; filled: number; color: string };
  /** Solid fill and text colour (e.g. a priority class); the card is then opaque, not glass. */
  tone?: { bg: string; ink: string };
  /** Size step in a ranked row: xl for the most important, sm for the least. */
  tier?: 'xl' | 'lg' | 'md' | 'sm';
}) {
  const cls = ['card', 'kpi', tone && 'kpi--solid', tier && `kpi--${tier}`].filter(Boolean).join(' ');
  const style = tone ? { ['--tone' as string]: tone.bg, ['--tone-ink' as string]: tone.ink } : undefined;
  return (
    <div className={cls} style={style}>
      <span className="kpi__label">{label}</span>
      <span className="kpi__value">{value}</span>
      {dots && (
        <span className="dots" aria-hidden="true" style={{ ['--cols' as string]: Math.ceil(dots.total / Math.ceil(dots.total / 12)) }}>
          {Array.from({ length: dots.total }, (_, i) => <i key={i} style={i < dots.filled ? { background: dots.color } : undefined} />)}
        </span>
      )}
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
