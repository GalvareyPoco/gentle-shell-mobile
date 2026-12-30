export type Inline =
  | { type: 'text'; text: string }
  | { type: 'code'; text: string }
  | { type: 'strong'; children: Inline[] }
  | { type: 'em'; children: Inline[] }
  | { type: 'del'; children: Inline[] }
  | { type: 'link'; url: string | null; address?: string; image?: true; children: Inline[] }
  | { type: 'break' };

export type Align = 'center' | 'right' | null;

export interface ListItem {
  task: { done: boolean } | null;
  blocks: MdBlock[];
}

export type MdBlock =
  | { type: 'heading'; level: number; children: Inline[] }
  | { type: 'paragraph'; children: Inline[] }
  | { type: 'rule' }
  | { type: 'code'; lang: string; code: string }
  | { type: 'quote'; blocks: MdBlock[] }
  | { type: 'list'; ordered: boolean; start: number; items: ListItem[] }
  | { type: 'table'; head: Inline[][]; rows: Inline[][][]; align: Align[] };

const FENCE = /^\s{0,3}(`{3,}|~{3,})\s*([\w+#.-]*)/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE = /^\s{0,3}>\s?/;
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const TABLE_RULE = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/;

const indentOf = (line: string): number => (line.replace(/\t/g, '    ').match(/^ */)?.[0].length ?? 0);
const blank = (line: string | undefined): boolean => !line?.trim();

export function tableCells(line: string): string[] {
  let row = line.trim();
  if (row.startsWith('|')) row = row.slice(1);
  if (row.endsWith('|') && !row.endsWith('\\|')) row = row.slice(0, -1);
  const cells: string[] = [];
  let cell = '';
  for (let i = 0; i < row.length; i++) {
    if (row[i] === '\\' && row[i + 1] === '|') {
      cell += '|';
      i++;
    } else if (row[i] === '|') {
      cells.push(cell.trim());
      cell = '';
    } else {
      cell += row[i];
    }
  }
  cells.push(cell.trim());
  return cells;
}

function isTableStart(lines: string[], i: number): boolean {
  return lines[i].includes('|') && i + 1 < lines.length && TABLE_RULE.test(lines[i + 1]) && lines[i + 1].includes('-');
}

function startsBlock(lines: string[], i: number): boolean {
  const line = lines[i];
  return FENCE.test(line) || HEADING.test(line) || RULE.test(line) || QUOTE.test(line) || ITEM.test(line) || isTableStart(lines, i);
}

const toLines = (text: string): string[] => String(text ?? '').replace(/\r\n?/g, '\n').split('\n');

const DEEPEST = 12;

export function parseMarkdown(text: string): MdBlock[] {
  return blocks(toLines(text), 0);
}

function blocks(lines: string[], depth: number): MdBlock[] {
  return spans(lines, 0, depth).map((s) => s.block);
}

interface Span {
  block: MdBlock;
  start: number;
  end: number;
}

function spans(lines: string[], from: number, depth: number): Span[] {
  const nests = depth < DEEPEST;
  const out: Span[] = [];
  let i = from;
  while (i < lines.length) {
    const line = lines[i];
    if (blank(line)) {
      i++;
      continue;
    }
    const start = i;
    let block: MdBlock;
    let m = FENCE.exec(line);
    if (m) {
      const fence = m[1];
      const lang = m[2].toLowerCase();
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence)) body.push(lines[i++]);
      i = Math.min(lines.length, i + 1);
      block = { type: 'code', lang, code: body.join('\n') };
    } else if ((m = HEADING.exec(line))) {
      block = { type: 'heading', level: m[1].length, children: parseInline(m[2]) };
      i++;
    } else if (RULE.test(line)) {
      block = { type: 'rule' };
      i++;
    } else if (isTableStart(lines, i)) {
      const head = tableCells(line);
      const align: Align[] = tableCells(lines[i + 1]).map((c) => (c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : null));
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && !blank(lines[i]) && lines[i].includes('|')) rows.push(tableCells(lines[i++]));
      const width = Math.max(head.length, ...rows.map((r) => r.length));
      const cells = (row: string[]) => Array.from({ length: width }, (_, k) => parseInline(row[k] ?? ''));
      block = { type: 'table', head: cells(head), rows: rows.map(cells), align: Array.from({ length: width }, (_, k) => align[k] ?? null) };
    } else if (nests && QUOTE.test(line)) {
      const inner: string[] = [];
      while (i < lines.length && !blank(lines[i]) && (QUOTE.test(lines[i]) || inner.length)) {
        if (!QUOTE.test(lines[i]) && startsBlock(lines, i)) break;
        inner.push(lines[i++].replace(QUOTE, ''));
      }
      block = { type: 'quote', blocks: blocks(inner, depth + 1) };
    } else if (nests && ITEM.test(line)) {
      const [node, next] = list(lines, i, depth + 1);
      block = node;
      i = next;
    } else {
      const para: string[] = [];
      while (i < lines.length && !blank(lines[i]) && !(para.length && startsBlock(lines, i))) para.push(lines[i++].trim());
      block = { type: 'paragraph', children: para.flatMap((l, k) => (k ? [{ type: 'break' } as Inline, ...parseInline(l)] : parseInline(l))) };
    }
    out.push({ block, start, end: i });
  }
  return out;
}

function list(lines: string[], start: number, depth: number): [MdBlock, number] {
  const first = ITEM.exec(lines[start])!;
  const base = indentOf(first[1]);
  const ordered = /\d/.test(first[2]);
  const items: { number: number; lines: string[] }[] = [];
  let i = start;
  while (i < lines.length) {
    const m = ITEM.exec(lines[i]);
    if (!m || indentOf(m[1]) !== base || /\d/.test(m[2]) !== ordered) {
      if (blank(lines[i])) {
        let j = i;
        while (j < lines.length && blank(lines[j])) j++;
        const again = j < lines.length ? ITEM.exec(lines[j]) : null;
        const deeper = j < lines.length && !again && indentOf(lines[j]) > base;
        if (j < lines.length && ((again && indentOf(again[1]) >= base) || deeper)) {
          if (items.length) items[items.length - 1].lines.push('');
          i = j;
          continue;
        }
      }
      break;
    }
    const body = [m[3]];
    const contentIndent = base + m[2].length + 1;
    i++;
    while (i < lines.length && !blank(lines[i])) {
      const next = ITEM.exec(lines[i]);
      if (next && indentOf(next[1]) <= base) break;
      if (!next && indentOf(lines[i]) <= base && startsBlock(lines, i)) break;
      body.push(lines[i].replace(/\t/g, '    ').slice(Math.min(contentIndent, indentOf(lines[i]))));
      i++;
    }
    items.push({ number: parseInt(m[2], 10), lines: body });
  }
  const startAt = ordered && Number.isFinite(items[0]?.number) ? items[0].number : 1;
  return [{ type: 'list', ordered, start: startAt, items: items.map((item) => listItem(item, depth)) }, i];
}

function listItem({ lines }: { lines: string[] }, depth: number): ListItem {
  const task = /^\[([ xX])\]\s+/.exec(lines[0]);
  const text = task ? [lines[0].slice(task[0].length), ...lines.slice(1)] : lines;
  return { task: task ? { done: task[1] !== ' ' } : null, blocks: blocks(text, depth) };
}

const SAFE_URL = /^(https?:\/\/|mailto:)/i;

export function safeUrl(url: string): string | null {
  const trimmed = String(url || '').trim();
  return SAFE_URL.test(trimmed) ? trimmed : null;
}

const INLINE = new RegExp(
  [
    /`([^`\n]+)`/.source,
    /!?\[([^\]\n]+)\]\(([^)\s]+)(?:\s+"[^"\n]*")?\)/.source,
    /<(https?:\/\/[^>\s]+)>/.source,
    /(https?:\/\/[^\s<]*[^\s<.,;:!?)\]'"])/.source,
    /\*\*(?=\S)([^\n]*?\S)\*\*/.source,
    /__(?=\S)([^\n]*?\S)__/.source,
    /~~(?=\S)([^\n]*?\S)~~/.source,
    /\*(?=[^\s*])([^*\n]*?[^\s*])\*/.source,
    /(?<![\w])_(?=[^\s_])([^_\n]*?[^\s_])_(?![\w])/.source,
    /\\([`*_~[\]#])/.source,
    /^\\([-+>])/.source,
    /^(\d{1,9})\\([.)])/.source,
  ].join('|'),
  'g',
);

function link(address: string, children: Inline[], image: boolean): Inline {
  const url = safeUrl(address);
  return { type: 'link', url, ...(url === null && { address }), ...(image && { image }), children };
}

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  const src = String(text ?? '');
  const re = new RegExp(INLINE.source, 'g');
  let last = 0;
  let m: RegExpExecArray | null;
  const words = (s: string) => {
    const before = out.at(-1);
    if (before?.type === 'text') before.text += s;
    else out.push({ type: 'text', text: s });
  };
  while ((m = re.exec(src))) {
    if (m.index > last) words(src.slice(last, m.index));
    if (m[1] != null) out.push({ type: 'code', text: m[1] });
    else if (m[2] != null) out.push(link(m[3], parseInline(m[2]), m[0].startsWith('!')));
    else if (m[4] != null) out.push({ type: 'link', url: safeUrl(m[4]), children: [{ type: 'text', text: m[4] }] });
    else if (m[5] != null) out.push({ type: 'link', url: safeUrl(m[5]), children: [{ type: 'text', text: m[5] }] });
    else if (m[6] != null || m[7] != null) out.push({ type: 'strong', children: parseInline(m[6] ?? m[7]) });
    else if (m[8] != null) out.push({ type: 'del', children: parseInline(m[8]) });
    else if (m[11] != null || m[12] != null) words(m[11] ?? m[12]);
    else if (m[13] != null) words(m[13] + m[14]);
    else out.push({ type: 'em', children: parseInline(m[9] ?? m[10]) });
    last = re.lastIndex;
  }
  if (last < src.length) words(src.slice(last));
  return out;
}

export interface ParsedMarkdown {
  text: string;
  blocks: MdBlock[];
  sources: string[];
  starts: number[];
}

export function incrementalParser(): (text: string) => ParsedMarkdown {
  let last: ParsedMarkdown | undefined;
  return (text) => (last = parseIncremental(text, last));
}

export function parseIncremental(text: string, previous?: ParsedMarkdown): ParsedMarkdown {
  const lines = toLines(text);
  const continues = previous && text.startsWith(previous.text) && previous.blocks.length > 0;
  const kept = continues ? Math.max(0, previous.blocks.length - 2) : 0;
  const from = continues && kept < previous.starts.length ? previous.starts[kept] : 0;
  const blocksOut = continues ? previous.blocks.slice(0, kept) : [];
  const sources = continues ? previous.sources.slice(0, kept) : [];
  const starts = continues ? previous.starts.slice(0, kept) : [];
  for (const span of spans(lines, from, 0)) {
    const source = lines.slice(span.start, span.end).join('\n');
    const at = blocksOut.length;
    const same = previous && continues && previous.starts[at] === span.start && previous.sources[at] === source;
    blocksOut.push(same ? previous.blocks[at] : span.block);
    sources.push(source);
    starts.push(span.start);
  }
  return { text, blocks: blocksOut, sources, starts };
}
