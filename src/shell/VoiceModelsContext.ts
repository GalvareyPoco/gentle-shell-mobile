import { createContext } from 'react';
export const OpenVoiceModelsContext = createContext<(() => void) | null>(null);
