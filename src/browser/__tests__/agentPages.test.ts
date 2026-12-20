import { agentPageOf } from '../agentPages';

const ended = (toolName: string, result: Record<string, unknown>) => ({ type: 'tool_execution_end', toolCallId: 'c1', toolName, result, isError: false });
const text = (t: string) => ({ content: [{ type: 'text', text: t }] });

describe('agentPageOf', () => {
  it('takes a loopback URL from a bash, bash_background or monitor result', () => {
    for (const tool of ['bash', 'bash_background', 'monitor']) {
      expect(agentPageOf(ended(tool, text('  VITE ready\n  ➜  Local:   http://localhost:5173/\n')))).toEqual({ kind: 'web', url: 'http://localhost:5173/' });
    }
    // `output` as well as the content.
    expect(agentPageOf(ended('bash', { content: [], output: 'listening on http://127.0.0.1:3000' }))).toEqual({ kind: 'web', url: 'http://127.0.0.1:3000' });
  });

  it('opens nothing from other tools, other hosts, or a result without a URL', () => {
    expect(agentPageOf(ended('read', text('http://localhost:5173/')))).toBeNull();
    expect(agentPageOf(ended('bash', text('see https://example.com/docs')))).toBeNull();
    expect(agentPageOf(ended('bash', text('done')))).toBeNull();
    expect(agentPageOf({ type: 'tool_execution_start', toolName: 'bash', args: { command: 'gentle-open https://example.com' } })).toBeNull();
  });

  it('takes the design canvas from a gentle_design result’s details', () => {
    expect(agentPageOf(ended('gentle_design', { content: [], details: { url: 'http://127.0.0.1:4100/tok/d/login/' } }))).toEqual({
      kind: 'canvas',
      notice: { kind: 'open', url: 'http://127.0.0.1:4100/tok/d/login/', refreshed: false },
    });
    expect(agentPageOf(ended('gentle_design', { details: { url: 'http://127.0.0.1:4100/tok/d/login/', refreshed: true } }))).toEqual({
      kind: 'canvas',
      notice: { kind: 'open', url: 'http://127.0.0.1:4100/tok/d/login/', refreshed: true },
    });
    expect(agentPageOf(ended('gentle_design', { details: { stopped: true } }))).toEqual({ kind: 'canvas', notice: { kind: 'stopped' } });
    // A URL a web view must not load is no canvas.
    expect(agentPageOf(ended('gentle_design', { details: { url: 'file:///tmp/canvas.html' } }))).toBeNull();
  });

  it('takes a canvas from a gentle_design result only on a loopback URL', () => {
    for (const url of ['https://evil.com/', 'https://evil.com/x/d/login/', 'http://localhost:@evil.com/x', 'http://127.0.0.1:1@evil.com/x', 'http://100.64.0.2:4100/tok/d/login/']) {
      expect(agentPageOf(ended('gentle_design', { details: { url } }))).toBeNull();
    }
    expect(agentPageOf(ended('gentle_design', { details: { url: 'http://127.0.0.1:4100/tok/d/home/' } }))).toEqual({
      kind: 'canvas',
      notice: { kind: 'open', url: 'http://127.0.0.1:4100/tok/d/home/', refreshed: false },
    });
  });

  it('takes no canvas from a notify on another host behind a loopback-looking prefix', () => {
    const notify = (message: string) => ({ type: 'extension_ui_request', id: 'n1', method: 'notify', message, notifyType: 'info' });
    expect(agentPageOf(notify('Design canvas: http://localhost:@evil.com/x'))).toBeNull();
    expect(agentPageOf(notify('Design canvas: http://127.0.0.1:1@evil.com/x'))).toBeNull();
  });

  it('takes the canvas or a loopback URL from an extension’s notify', () => {
    const notify = (message: string) => ({ type: 'extension_ui_request', id: 'n1', method: 'notify', message, notifyType: 'info' });
    expect(agentPageOf(notify('Design canvas: http://127.0.0.1:4100/tok/d/a/'))).toEqual({ kind: 'canvas', notice: { kind: 'open', url: 'http://127.0.0.1:4100/tok/d/a/', refreshed: false } });
    expect(agentPageOf(notify('Design canvas stopped.'))).toEqual({ kind: 'canvas', notice: { kind: 'stopped' } });
    expect(agentPageOf(notify('Preview at http://localhost:4321/'))).toEqual({ kind: 'web', url: 'http://localhost:4321/' });
    expect(agentPageOf(notify('Compacted.'))).toBeNull();
    expect(agentPageOf({ type: 'extension_ui_request', id: 'q', method: 'confirm', title: 'http://localhost:3000' })).toBeNull();
  });

  it('ignores what is not an object event', () => {
    expect(agentPageOf(null)).toBeNull();
    expect(agentPageOf('http://localhost:3000')).toBeNull();
  });
});
