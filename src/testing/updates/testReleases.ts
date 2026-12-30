import { utf8Encode } from '../../relay/bytes';
import { MemoryStorage, type KeyValueStorage } from '../../machines/store';
import { AppUpdates, type AppUpdatesOptions } from '../../updates/appUpdates';
import { fakeInstaller, type FakeInstaller } from './testInstaller';
import type { StreamFetcher } from '../../updates/latest';

const DIGEST = 'a1'.repeat(32);

type Fields = Record<string, unknown>;

export function releaseAnswer(version: string, fields: Fields = {}): Fields {
  const asset = (abi: string, size: number) => ({ name: `gentle-shell-mobile-${version}-${abi}.apk`, digest: `sha256:${DIGEST}`, size });
  return { tag_name: `v${version}`, assets: [asset('arm64-v8a', 77723605), asset('x86_64', 79397370)], body: 'Faster lists.', draft: false, prerelease: false, ...fields };
}

export interface FakeGithub {
  fetcher: StreamFetcher;
  asked: { url: string; init: Parameters<StreamFetcher>[1] }[];
  answer: Fields | string | Error;
  chunks: number;
  hold: boolean;
  release(): void;
}

export function fakeGithub(answer: FakeGithub['answer'] = releaseAnswer('0.1.6')): FakeGithub {
  const held: (() => void)[] = [];
  const github: FakeGithub = {
    asked: [],
    answer,
    chunks: 0,
    hold: false,
    release: () => held.shift()?.(),
    fetcher: async (url, init) => {
      github.asked.push({ url, init });
      if (github.hold) await new Promise<void>((resolve) => held.push(resolve));
      const { answer: said } = github;
      if (said instanceof Error) throw said;
      const bytes = utf8Encode(typeof said === 'string' ? said : JSON.stringify(said));
      let at = 0;
      return {
        ok: true,
        body: {
          getReader: () => ({
            read: async () => {
              if (at >= bytes.length) return { done: true };
              github.chunks += 1;
              const value = bytes.subarray(at, (at += 1021));
              return { done: false, value };
            },
          }),
        },
      };
    },
  };
  return github;
}

export const RELEASE_BUILD = { version: '0.1.5', abis: ['arm64-v8a', 'armeabi-v7a'], release: true };

export interface FakeUpdates {
  phone: FakeInstaller;
  updates: AppUpdates;
  github: FakeGithub;
  storage: KeyValueStorage;
  clock: { now: number };
  foreground(active: boolean): void;
}

export function fakeUpdates(options: Partial<AppUpdatesOptions> & { github?: FakeGithub; clock?: { now: number } } = {}): FakeUpdates {
  const { github = fakeGithub(), clock = { now: Date.UTC(2026, 11, 28, 9) }, storage = new MemoryStorage(), ...rest } = options;
  const listeners = new Set<(active: boolean) => void>();
  const phone = fakeInstaller({ clock });
  const updates = new AppUpdates({
    build: RELEASE_BUILD,
    storage,
    fetcher: github.fetcher,
    now: () => clock.now,
    onForeground: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    installer: phone.installer,
    ...rest,
  });
  const foreground = (active: boolean) => {
    listeners.forEach((tell) => tell(active));
    phone.foreground(active);
  };
  return { phone, updates, github, storage, clock, foreground };
}
