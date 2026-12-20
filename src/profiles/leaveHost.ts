import { createContext } from 'react';

import type { LeaveGuard } from './ProfilesEditor';

export const LeaveHostContext = createContext<((guard: LeaveGuard | null) => void) | null>(null);
