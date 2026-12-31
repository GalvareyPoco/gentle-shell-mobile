import { createContext } from 'react';
export const SignInContext = createContext<((machineId: string, provider: string) => void) | null>(null);
