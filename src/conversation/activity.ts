import type { Item, ToolItem } from './types';
import { runningToolLabel } from './tools';

const EXPLICIT = ['authorizing', 'exploring', 'researching', 'deciding', 'planning', 'implementing', 'checking', 'closing'];

const CHECKING = new RegExp(
  [
    String.raw`^(?:(?:pnpm|npm|yarn|bun)\s+(?:run\s+)?(?:test|typecheck|lint|build|check)\b`,
    String.raw`node\b.*\s--test\b`,
    String.raw`(?:(?:npx|pnpx|bunx)\s+|(?:pnpm|yarn)\s+exec\s+)?(?:vitest|jest|mocha|tsc|eslint|pytest)\b`,
    String.raw`python3?\s+-m\s+pytest\b|go\s+(?:test|build|vet)\b|cargo\s+(?:test|build|check|clippy)\b|make\b`,
    String.raw`gh\s+pr\s+checks\b|gh\s+run\s+(?:view|watch|list)\b)`,
  ].join('|'),
);

const EXPLORING = new RegExp(
  [
    String.raw`^(?:git\s+(?:status|log|diff|show|blame|rev-parse|rev-list|merge-base|ls-files|ls-remote|ls-tree|cat-file|describe|shortlog|reflog|grep|check-ignore|for-each-ref|name-rev|count-objects)\b`,
    String.raw`gh\s+(?:pr|issue|repo|release)\s+(?:view|list|diff|status)\b`,
    String.raw`(?:ls|cat|head|tail|grep|egrep|rg|wc|pwd|tree|stat|file|which|type|readlink|realpath|dirname|basename|cut|uniq|tr|nl|column|strings|diff|cmp|od|xxd|hexdump|shasum|sha256sum|md5|md5sum|du|df|date|uname|whoami|ps|pgrep|lsof|jq|awk)\b`,
    String.raw`command\s+-v\b)`,
  ].join('|'),
);

const NEUTRAL = /^(?:(?:cd|pushd|popd|echo|printf|sleep|true|false|export|set)\b|(?:done|fi|esac|\}|\))$)/;

/** Checking when a segment runs a checker, exploring when every one only inspects. */
function shellPhase(command: string): string | null {
  const segments = command
    .split(/&&|\|\||[;|\n]/)
    .map((s) => s.trim().replace(/^(?:\w+=\S*\s+)*/, '').replace(/^(?:sudo|time|env)\s+/, ''))
    .filter((s) => s && !NEUTRAL.test(s));
  if (!segments.length) return null;
  if (segments.some((s) => CHECKING.test(s))) return 'checking';
  return segments.every((s) => EXPLORING.test(s)) ? 'exploring' : null;
}

export function inferPhase(tool: string, args: Record<string, unknown>): string | null {
  const name = tool.split('__').pop() ?? tool;
  const arg = (k: string) => (typeof args[k] === 'string' ? (args[k] as string) : null);
  switch (name) {
    case 'gentle_odd_phase':
      return EXPLICIT.find((p) => p === arg('phase')) ?? null;
    case 'read':
    case 'grep':
    case 'find':
    case 'ls':
    case 'codegraph':
      return 'exploring';
    case 'ask_user_choice':
    case 'ask_user_question':
      return 'deciding';
    case 'todo':
      return 'planning';
    case 'gentle_review':
    case 'gentle_review_scope':
    case 'gentle_review_capture':
    case 'gentle_review_capture_group':
      return 'checking';
    case 'subagent_run':
      return ({ 'gentle-ai-worker': 'implementing', 'gentle-ai-verify': 'checking', 'gentle-ai-explore': 'exploring' } as Record<string, string>)[arg('agent') ?? ''] ?? null;
    case 'edit':
    case 'write': {
      const path = (arg('path') ?? arg('file_path') ?? '').replace(/\\/g, '/');
      return path.startsWith('odd/tasks/') || path.includes('/odd/tasks/') ? 'planning' : 'implementing';
    }
    case 'bash':
    case 'powershell': {
      const command = arg('command');
      return command ? shellPhase(command) : null;
    }
    default:
      return null;
  }
}

function turnItems(items: readonly Item[]): readonly Item[] {
  for (let i = items.length - 1; i >= 0; i--) if (items[i].kind === 'user') return items.slice(i + 1);
  return items;
}

export interface Activity {
  phase: string | null;
  tool: string | null;
}

export function activityOf(items: readonly Item[]): Activity {
  let phase: string | null = null;
  for (const item of turnItems(items)) {
    if (item.kind !== 'tool') continue;
    phase = inferPhase(item.name, item.args) ?? phase;
  }
  const running = [...items].reverse().find((i): i is ToolItem => i.kind === 'tool' && i.status === 'running');
  return { phase, tool: running ? runningToolLabel(running) : null };
}
