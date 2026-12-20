export type TokenKind = 'plain' | 'comment' | 'keyword' | 'string' | 'number' | 'function' | 'type' | 'operator' | 'punctuation';

export interface Token {
  kind: TokenKind;
  text: string;
}

const words = (s: string) => new Set(s.split(' '));

const JS = words(
  'abstract as async await break case catch class const continue debugger declare default delete do else enum export extends false finally for from function get if implements import in instanceof interface keyof let new null of private protected public readonly return satisfies set static super switch this throw true try type typeof undefined var void while with yield',
);
const RUST = words(
  'as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while',
);
const GO = words('break case chan const continue default defer else fallthrough false for func go goto if import interface map nil package range return select struct switch true type var');
const PY = words('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield self');
const SH = words('if then else elif fi for while until do done case esac in function return local export set unset echo exit source alias sudo cd');
const C = words(
  'auto break case char const continue default do double else enum extern float for goto if inline int long register return short signed sizeof static struct switch typedef union unsigned void volatile while class namespace public private protected template typename virtual override final new delete true false nullptr this using bool',
);
const SQL = words(
  'select from where and or not insert into values update set delete create table index view drop alter add join left right inner outer on group by order having limit offset as distinct null is in like between case when then else end primary key foreign references default union all',
);
const CSS = words('important media import keyframes from to');

interface Lang {
  keywords: Set<string>;
  line: string[];
  block: boolean;
  caseless?: boolean;
}

const LANGS: Record<string, Lang> = {
  js: { keywords: JS, line: ['//'], block: true },
  rust: { keywords: RUST, line: ['//'], block: true },
  go: { keywords: GO, line: ['//'], block: true },
  python: { keywords: PY, line: ['#'], block: false },
  shell: { keywords: SH, line: ['#'], block: false },
  c: { keywords: C, line: ['//'], block: true },
  json: { keywords: words('true false null'), line: [], block: false },
  yaml: { keywords: words('true false null yes no'), line: ['#'], block: false },
  toml: { keywords: words('true false'), line: ['#'], block: false },
  sql: { keywords: SQL, line: ['--'], block: true, caseless: true },
  css: { keywords: CSS, line: [], block: true },
};

const ALIASES: Record<string, string> = {
  js: 'js',
  jsx: 'js',
  javascript: 'js',
  ts: 'js',
  tsx: 'js',
  typescript: 'js',
  mjs: 'js',
  cjs: 'js',
  rs: 'rust',
  rust: 'rust',
  go: 'go',
  golang: 'go',
  py: 'python',
  python: 'python',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  shell: 'shell',
  console: 'shell',
  c: 'c',
  h: 'c',
  cpp: 'c',
  'c++': 'c',
  cc: 'c',
  java: 'c',
  kotlin: 'c',
  kt: 'c',
  swift: 'c',
  cs: 'c',
  csharp: 'c',
  json: 'json',
  jsonc: 'json',
  yaml: 'yaml',
  yml: 'yaml',
  toml: 'toml',
  sql: 'sql',
  css: 'css',
  scss: 'css',
};

export function languageOf(lang: string): Lang | null {
  const name = ALIASES[lang.trim().toLowerCase()];
  return name ? LANGS[name] : null;
}

const NUMBER = /^(?:0[xob][\da-f_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:e[+-]?\d+)?)[a-z]*\b/i;
const IDENT = /^[A-Za-z_$][\w$]*/;
const OPERATOR = /^(?:=>|->|::|[-+*/%=!<>&|^~?:]+)/;
const PUNCT = /^[()[\]{},.;@]/;

export function highlight(code: string, lang: string): Token[][] | null {
  const spec = languageOf(lang);
  if (!spec) return null;
  const out: Token[][] = [];
  let inBlock = false;
  let inString: string | null = null;
  for (const line of code.split('\n')) {
    const tokens: Token[] = [];
    const push = (kind: TokenKind, text: string) => {
      const last = tokens[tokens.length - 1];
      if (last && last.kind === kind) last.text += text;
      else tokens.push({ kind, text });
    };
    let i = 0;
    while (i < line.length) {
      const rest = line.slice(i);
      if (inBlock) {
        const end = rest.indexOf('*/');
        const take = end < 0 ? rest.length : end + 2;
        push('comment', rest.slice(0, take));
        i += take;
        if (end >= 0) inBlock = false;
        continue;
      }
      if (inString) {
        let j = 0;
        while (j < rest.length && !(rest[j] === inString && rest[j - 1] !== '\\')) j++;
        const take = j < rest.length ? j + 1 : rest.length;
        push('string', rest.slice(0, take));
        i += take;
        if (j < rest.length) inString = null;
        continue;
      }
      const lineComment = spec.line.find((start) => rest.startsWith(start));
      if (lineComment) {
        push('comment', rest);
        break;
      }
      if (spec.block && rest.startsWith('/*')) {
        inBlock = true;
        continue;
      }
      const quote = rest[0];
      if (quote === '"' || quote === "'" || quote === '`') {
        if (quote === "'" && spec === LANGS.rust && /^'[a-z_]\w*(?!')/.test(rest) && rest[2] !== "'") {
          push('type', rest.match(/^'[a-z_]\w*/)![0]);
          i += rest.match(/^'[a-z_]\w*/)![0].length;
          continue;
        }
        inString = quote;
        push('string', quote);
        i += 1;
        continue;
      }
      if (/\s/.test(rest[0])) {
        const ws = rest.match(/^\s+/)![0];
        push('plain', ws);
        i += ws.length;
        continue;
      }
      const number = rest.match(NUMBER);
      if (number && !/[\w$]/.test(line[i - 1] ?? '')) {
        push('number', number[0]);
        i += number[0].length;
        continue;
      }
      const ident = rest.match(IDENT);
      if (ident) {
        const word = ident[0];
        const after = line.slice(i + word.length);
        const keyword = spec.keywords.has(spec.caseless ? word.toLowerCase() : word);
        if (keyword) push('keyword', word);
        else if (/^\s*\(/.test(after) || (spec === LANGS.rust && after.startsWith('!'))) push('function', word);
        else if (/^[A-Z]/.test(word) && spec !== LANGS.sql) push('type', word);
        else if (spec === LANGS.json || spec === LANGS.yaml || spec === LANGS.toml) push(/^\s*[:=]/.test(after) ? 'function' : 'plain', word);
        else push('plain', word);
        i += word.length;
        continue;
      }
      const op = rest.match(OPERATOR);
      if (op) {
        push('operator', op[0]);
        i += op[0].length;
        continue;
      }
      push(PUNCT.test(rest) ? 'punctuation' : 'plain', rest[0]);
      i += 1;
    }
    // A string that is not a template literal or a Python triple quote ends with its line.
    if (inString && inString !== '`') inString = null;
    out.push(tokens);
  }
  return out;
}
