import { createContext, type ReactNode, useContext } from 'react';

import type { RenderHtml } from './kinds/HtmlView';

const HtmlRendererContext = createContext<RenderHtml | undefined>(undefined);

export function HtmlRendererProvider({ value, children }: { value: RenderHtml | undefined; children: ReactNode }) {
  return <HtmlRendererContext.Provider value={value}>{children}</HtmlRendererContext.Provider>;
}

export function useHtmlRenderer(): RenderHtml | undefined {
  return useContext(HtmlRendererContext);
}
