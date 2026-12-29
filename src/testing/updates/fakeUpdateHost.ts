import { RelayRequestError } from '../../relay/client';
import { parseCapabilities } from '../../relay/capabilities';
import type { Folder } from '../../relay/protocol';
import type { ExecRequest, ExecResult } from '../../relay/tools';
import type { UpdateHost } from '../../updates/ctl';

export const HOME = '/home/me';

export type Answer = string | ExecResult | RelayRequestError;

export interface FakeUpdateHost extends UpdateHost {
  calls: ExecRequest[];
  browsed: string[];
  answer: (argv: string[]) => Answer;
  hold: boolean;
  release(): void;
}

export function fakeUpdateHost(options: { exec?: boolean } = {}): FakeUpdateHost {
  const held: (() => void)[] = [];
  const host: FakeUpdateHost = {
    capabilities: parseCapabilities({ exec: options.exec ?? true }),
    calls: [],
    browsed: [],
    hold: false,
    answer: () => '',
    browse(path: string): Promise<Folder> {
      host.browsed.push(path);
      return Promise.resolve({ path: HOME, entries: [] });
    },
    exec(request: ExecRequest): Promise<ExecResult> {
      host.calls.push(request);
      const reply = (): Promise<ExecResult> => {
        const answer = host.answer(request.argv);
        if (answer instanceof Error) return Promise.reject(answer);
        if (typeof answer === 'string') return Promise.resolve({ code: 0, stdout: answer, stderr: '', truncated: false });
        return Promise.resolve(answer);
      };
      if (!host.hold) return reply();
      return new Promise((resolve, reject) => held.push(() => reply().then(resolve, reject)));
    },
    release() {
      held.shift()?.();
    },
  };
  return host;
}
