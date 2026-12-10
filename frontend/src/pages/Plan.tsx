/**
 * Action plan: the decision this tool exists for, ahead of a storm. "This storm is coming: where do
 * we act first, what must be done by when, and who leads?" Every number follows the simulated storm
 * chosen in the storm bar (sim/activeStorm.ts); see PlanStorm.tsx.
 *
 * Patterns from operational early-action tools (IFRC early action protocols, PDC DisasterAWARE):
 * the decision question leads; triage by risk; deadlines counted back from impact; a role filter so
 * each agency sees its own tasks; hand-off by CSV or print.
 */
import { useEffect } from 'react';
import { useDecision } from '../api/client';
import { BackendState, PageHead } from '../components/ui';
import { setActiveStorm } from '../sim/activeStorm';
import { StormPlan } from './PlanStorm';
import './plan.css';

export default function Plan({ agency, focus, storm }: { agency?: string; focus?: string; storm?: string }) {
  const d = useDecision();
  // old links (#/plan/storm/<id>) still pick the storm
  useEffect(() => { if (storm) setActiveStorm(storm); }, [storm]);
  useEffect(() => {
    if (!focus) return;
    const t = setTimeout(() => document.getElementById(`plan-${focus}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 600);
    return () => clearTimeout(t);
  }, [focus]);
  return (
    <>
      <PageHead eyebrow="Action plan" title="Where to act first for this storm"
        intro={<>For disaster councils, OCD, DSWD, DPWH, DHSUD and local governments. Regions ranked by this simulated storm's risk to them, with what to do by when and who leads. Advisory: follow PAGASA and your local disaster office.</>} />
      <BackendState {...d} onRetry={d.retry} height={520}>
        {() => <StormPlan g={d.data!} agency={agency ?? null} />}
      </BackendState>
    </>
  );
}
