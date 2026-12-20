import type { FakeToolsOptions } from './fakeTools';

export const TOOLS_HELLO = {
  type: 'hello',
  version: 1,
  exec: true,
  terminalSessions: true,
  files: true,
  engram: true,
  botDefinitions: true,
  botDelete: true,
  botAssignments: true,
  botAssignmentReplies: true,
  botAssignmentRuns: true,
  botActivations: true,
  host: true,
  login: true,
};

export const SAMPLE_BOT = 'a1b2c3d4e5f60718';
const WRITE_CHANGELOG = '0123456789abcdef';
const TAG_RELEASE = 'fedcba9876543210';

const README = '# Shop\n\nA small store front.\n\n- Checkout\n- Payments\n';

const README_DIFF = `diff --git a/README.md b/README.md
index 3b18e51..a8f2c47 100644
--- a/README.md
+++ b/README.md
@@ -1,3 +1,4 @@
 # Shop
 
 A small store front.
+A new line
`;

const RENAME_DIFF = `diff --git a/src/a file.ts b/src/b file.ts
similarity index 90%
rename from src/a file.ts
rename to src/b file.ts
--- a/src/a file.ts
+++ b/src/b file.ts
@@ -1,2 +1,2 @@
-export const name = 'a';
+export const name = 'b';
 export const size = 1;
`;

const NOTE_DIFF = `diff --git a/notes/ñandú.txt b/notes/ñandú.txt
new file mode 100644
index 0000000..2b1e4f0
--- /dev/null
+++ b/notes/ñandú.txt
@@ -0,0 +1 @@
+remember the milk
`;

function log(now: number): string {
  const commits: [string, string, string, number][] = [
    ['a22fbdf680293fd31a1392768568bf4c724a38e1', 'Zoë', 'Validate the card number', 3 * 3600],
    ['9c1e0b2d3f4a5b6c7d8e9f00112233445566778', 'Zoë', 'Retry payments with backoff', 30 * 3600],
    ['7b3e2d1c0f9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c', 'Ann Lee', 'Add the checkout form', 9 * 86400],
  ];
  return commits.map(([hash, author, subject, ago]) => `${hash}\0${hash.slice(0, 7)}\0${author}\0${Math.floor(now / 1000) - ago}\0${subject}\x1e\n`).join('');
}

const at = (days: number, now: number) => new Date(now - days * 86400_000).toISOString().replace('T', ' ').slice(0, 19);

export function sampleTools(now = Date.now()): FakeToolsOptions {
  return {
    home: '/home/me',
    files: {
      '/home/me/.bashrc': 'export EDITOR=vim\n',
      '/home/me/notes.md': '# Notes\n\nCall the bank.\n',
      '/home/me/shop/README.md': README,
      '/home/me/shop/package.json': '{\n  "name": "shop",\n  "private": true\n}\n',
      '/home/me/shop/src/main.ts': 'export function main() {\n  return 42;\n}\n',
      '/home/me/shop/src/b file.ts': "export const name = 'b';\nexport const size = 1;\n",
      '/home/me/shop/notes/ñandú.txt': 'remember the milk\n',
      '/home/me/shop/logo.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]),
      '/home/me/shop/big.log': { size: 2 * 1024 * 1024, line: 'GET /checkout 200 12ms\n' },
      '/home/me/shop/.env': 'SECRET=fake\n',
    },
    dirs: ['/home/me/blog', '/home/me/fresh'],
    ignored: ['/home/me/shop/.env'],
    repos: {
      '/home/me/shop': {
        status: 'R  src/b file.ts\0src/a file.ts\0 M README.md\0?? notes/ñandú.txt\0',
        branches: ' \0feature/checkout\0c0ffee1\0\n*\0main\0a22fbdf\0origin/main\n',
        log: log(now),
        diffs: { 'unstaged:README.md': README_DIFF, 'staged:src/b file.ts': RENAME_DIFF, 'untracked:notes/ñandú.txt': NOTE_DIFF },
      },
      '/home/me/fresh': { status: '', branches: '', log: null },
    },
    engram: {
      folders: { '/home/me/shop': 'shop' },
      observations: [
        {
          id: 11,
          type: 'decision',
          title: 'Use Expo for the phone app',
          content: '**What**: Expo and React Native for the UI.\n**Why**: one codebase, native feel.',
          project: 'shop',
          scope: 'project',
          topic_key: 'architecture/phone',
          created_at: at(2, now),
          updated_at: at(2, now),
        },
        {
          id: 12,
          type: 'bugfix',
          title: 'Payment client retries',
          content: 'Retries now back off exponentially.',
          project: 'shop',
          scope: 'project',
          topic_key: null,
          created_at: at(1, now),
          updated_at: at(1, now),
        },
        {
          id: 13,
          type: 'pattern',
          title: 'Docs use sentence case',
          content: 'Headings in sentence case.',
          project: 'docs',
          scope: 'project',
          topic_key: null,
          created_at: at(5, now),
          updated_at: at(5, now),
        },
      ],
    },
    bots: {
      bots: [{ id: SAMPLE_BOT, name: 'Changelog keeper', instructions: 'Keep CHANGELOG.md up to date with every merge.', cwd: '/home/me/shop' }],
      assignments: [
        { id: WRITE_CHANGELOG, botId: SAMPLE_BOT, submissionId: 'demo-1', text: 'Write the 1.4 changelog', state: 'queued' },
        { id: TAG_RELEASE, botId: SAMPLE_BOT, submissionId: 'demo-2', text: 'Tag the release', state: 'queued' },
      ],
      runs: {
        [WRITE_CHANGELOG]: { state: 'delivered', sessionId: '00000000000000aa', sessionAvailable: true, activity: 'working' },
        [TAG_RELEASE]: { state: 'queued', sessionId: null, sessionAvailable: false },
      },
      replies: [{ botId: SAMPLE_BOT, assignmentId: WRITE_CHANGELOG, replyId: 'r-1', text: 'Include the migration notes' }],
      daily: { [SAMPLE_BOT]: { workKey: 'daily', text: 'Summarize yesterday’s merges', time: '09:00', days: [1, 2, 3, 4, 5] } },
      clock: { time: '08:12', utcOffsetMinutes: -180 },
    },
    machines: [
      { name: 'Laptop', host: 'laptop', port: 47471, fingerprint: 'tailscale://laptop:47471' },
      { name: 'Build box', host: 'build.tail1.ts.net', port: 47999, fingerprint: 'tailscale://build.tail1.ts.net:47999' },
      { name: 'VPS', host: 'me@vps', port: 22, fingerprint: 'ssh://me@vps' },
      { name: 'Studio', host: '192.168.1.9', port: 47470, fingerprint: 'SHA256:q9Xb1fakefingerprint' },
      { name: 'Workstation', host: 'box', port: 47471, fingerprint: 'tailscale://box:47471' },
    ],
  };
}
