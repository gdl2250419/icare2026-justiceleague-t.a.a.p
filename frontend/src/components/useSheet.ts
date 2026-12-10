/** State for a phone bottom sheet (see Sheet.tsx). */
import { useState } from 'react';

export type SheetState = 'peek' | 'half' | 'full';
export const ORDER: SheetState[] = ['peek', 'half', 'full'];

export function useSheet(initial: SheetState = 'peek') {
  const [state, setState] = useState<SheetState>(initial);
  return { state, setState, className: `sheet sheet--${state}` };
}

