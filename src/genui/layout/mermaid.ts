import type { DiagramSpec } from '../types';

interface MermaidNode {
  id: string;
  label: string;
  kind: string | undefined;
}

export function mermaidDiagram(code: string): (DiagramSpec & { nodes: MermaidNode[] }) | null {
  const lines = String(code)
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('%%'));
  const head = /^(?:graph|flowchart)\s*(TB|TD|BT|LR|RL)?\s*;?$/i.exec(lines[0] || '');
  if (!head) return null;
  const nodes = new Map<string, MermaidNode>();
  const edges: { from: string; to: string; label: string; style: string }[] = [];
  const node = (raw: string): string | null => {
    const m = /^([\w.-]+)\s*(?:\[\[?([^\]]*)\]\]?|\(\(?([^)]*)\)\)?|\{([^}]*)\}|>([^\]]*)\])?$/.exec(raw.trim());
    if (!m) return null;
    const label = (m[2] ?? m[3] ?? m[4] ?? m[5] ?? '').replace(/^"|"$/g, '');
    const kind = m[3] != null ? 'client' : m[4] != null ? 'function' : undefined;
    if (!nodes.has(m[1]) || label) {
      nodes.set(m[1], { id: m[1], label: label || nodes.get(m[1])?.label || m[1], kind: kind ?? nodes.get(m[1])?.kind });
    }
    return m[1];
  };
  const LINK = /\s*(-->|---|-.->|==>|--\s*[^-]+?\s*-->)\s*(?:\|([^|]*)\|)?\s*/;
  for (const line of lines.slice(1)) {
    if (/^(subgraph|end|style|classDef|class|click|linkStyle)\b/.test(line)) continue;
    const parts = line.replace(/;$/, '').split(LINK);
    if (parts.length === 1) {
      node(parts[0]);
      continue;
    }
    let from = node(parts[0]);
    for (let i = 1; i + 2 < parts.length; i += 3) {
      const arrow = parts[i];
      const inlineLabel = /^--\s*(.+?)\s*-->$/.exec(arrow)?.[1];
      const to = node(parts[i + 2]);
      if (from && to) edges.push({ from, to, label: parts[i + 1] || inlineLabel || '', style: arrow.includes('.') ? 'async' : 'sync' });
      from = to;
    }
  }
  if (!nodes.size) return null;
  const dir = (head[1] || 'TB').toUpperCase();
  return { direction: dir === 'LR' || dir === 'RL' ? 'LR' : 'TB', nodes: [...nodes.values()], edges };
}
