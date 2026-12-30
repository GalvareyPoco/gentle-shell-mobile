import { RelayRequestError } from '../../relay/client';
import { parseCapabilities } from '../../relay/capabilities';
import type { Folder } from '../../relay/protocol';
import type { ExecRequest, ExecResult } from '../../relay/tools';
import type { MusicHost } from '../../music/ctl';

export const HOME = '/home/me';
export const PLAYER = `${HOME}/.local/share/gentle-shell-gpui/toolchain/music/bin/gentle-stream`;

export const SNAPSHOT = '{"ok": true, "running": true, "playing": true, "volume": 80, "name": "Cafe Rain", "genre": "jazz", "mood": "rainy cafe"}';
export const STOPPED = '{"ok": true, "running": false}';

export type Answer = string | ExecResult | RelayRequestError;

export interface FakeMusicHost extends MusicHost {
  calls: ExecRequest[];
  browsed: string[];
  answer: (argv: string[]) => Answer;
  hold: boolean;
  release(): void;
  waiting(): number;
}

export function fakeMusicHost(options: { exec?: boolean; home?: string } = {}): FakeMusicHost {
  const held: (() => void)[] = [];
  const host: FakeMusicHost = {
    capabilities: parseCapabilities({ exec: options.exec ?? true }),
    calls: [],
    browsed: [],
    hold: false,
    answer: (argv) => (argv[0] === PLAYER ? SNAPSHOT : new RelayRequestError(`program not found: ${argv[0]}`, 'host')),
    browse(path: string): Promise<Folder> {
      host.browsed.push(path);
      return Promise.resolve({ path: options.home ?? HOME, entries: [] });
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
      const next = held.shift();
      next?.();
    },
    waiting: () => held.length,
  };
  return host;
}
