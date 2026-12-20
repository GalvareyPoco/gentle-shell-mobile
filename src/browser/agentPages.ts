import { canvasNotice, isCanvasUrl, loopbackUrl, type CanvasNotice } from './url';

export type AgentPage = { kind: 'web'; url: string } | { kind: 'canvas'; notice: CanvasNotice };

type Rec = Record<string, unknown>;

const isRec = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);

const SHELL_TOOLS = new Set(['bash', 'bash_background', 'monitor']);

function toolOutput(record: Rec): string {
  const result = isRec(record.result) ? record.result : {};
  let out = '';
  if (Array.isArray(result.content)) {
    for (const part of result.content) if (isRec(part) && typeof part.text === 'string') out += `${part.text}\n`;
  } else if (typeof result.content === 'string') out += result.content;
  if (typeof result.output === 'string') out += result.output;
  return out;
}

export function agentPageOf(record: unknown): AgentPage | null {
  if (!isRec(record)) return null;
  if (record.type === 'tool_execution_end') {
    const tool = String(record.toolName ?? '');
    if (tool === 'gentle_design') {
      const details = isRec(record.result) && isRec(record.result.details) ? record.result.details : null;
      if (!details) return null;
      if (details.stopped === true) return { kind: 'canvas', notice: { kind: 'stopped' } };
      if (typeof details.url === 'string' && isCanvasUrl(details.url)) return { kind: 'canvas', notice: { kind: 'open', url: details.url, refreshed: details.refreshed === true } };
      return null;
    }
    if (SHELL_TOOLS.has(tool)) {
      const url = loopbackUrl(toolOutput(record));
      return url ? { kind: 'web', url } : null;
    }
    return null;
  }
  if (record.type === 'extension_ui_request' && record.method === 'notify' && typeof record.message === 'string') {
    const notice = canvasNotice(record.message);
    if (notice) return { kind: 'canvas', notice };
    const url = loopbackUrl(record.message);
    return url ? { kind: 'web', url } : null;
  }
  return null;
}
