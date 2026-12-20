export { Surface, ErrorCard, type SurfaceProps } from './Surface';
export { HtmlRendererProvider, useHtmlRenderer } from './HtmlRenderer';
export { eventPrompt, makeEvent, EVENT_COMMAND, type Change, type GenUiEvent, type OnEvent } from './events';
export { htmlDocument, type HtmlPage, type RenderHtml } from './kinds/HtmlView';
export { DiagramView } from './kinds/DiagramView';
export { mermaidDiagram } from './layout/mermaid';
export { KINDS, KIND_NAMES, WIDE_KINDS, kindName, parseSurface } from './types';
export type { GenUiSurface, ParseResult, SpecOf, SurfaceKind, SurfaceOf } from './types';
export type { SurfaceSendState } from './ui/parts';
