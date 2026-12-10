/**
 * The simulated storm the whole app is looking at. TAAAP is a pre-emptive decision support tool: the
 * action plan, priorities, region profiles and executive summary all follow ONE simulated storm
 * (Typhoon Amihan, Typhoon Bagwis or the user's custom storm), so every page answers "this storm is
 * coming: where, what and who first?". Picking a storm on the map or in the storm bar sets it; it is
 * kept in this browser so it survives reloads. Disaster funds stays storm-independent.
 */
import { useSyncExternalStore } from 'react';

const KEY = 'taaap.activeStorm';
export const DEFAULT_STORM = 'SIM-AMIHAN';
const listeners = new Set<() => void>();

function read(): string {
  try { return localStorage.getItem(KEY) || DEFAULT_STORM; } catch { return DEFAULT_STORM; }
}
export function setActiveStorm(sid: string) {
  if (!sid.startsWith('SIM-') || sid === read()) return; // past storms are replays, not forecasts: they don't drive the plan
  try { localStorage.setItem(KEY, sid); } catch { /* storage off: still update this tab */ }
  current = sid;
  listeners.forEach((l) => l());
}
let current = read();
const subscribe = (l: () => void) => {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => { if (e.key === KEY) { current = read(); l(); } };
  window.addEventListener('storage', onStorage);
  return () => { listeners.delete(l); window.removeEventListener('storage', onStorage); };
};
export const useActiveStorm = () => useSyncExternalStore(subscribe, () => current, () => current);
