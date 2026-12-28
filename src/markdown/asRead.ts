import { parseMarkdown, type Inline, type ListItem, type MdBlock } from './parse';

const RULE = '———';
const CELL_GAP = '   ';

export const asRead = (text: string): string => blocksText(parseMarkdown(text), '');

function blocksText(blocks: MdBlock[], indent: string): string {
  return blocks
    .map((block) => blockText(block, indent))
    .filter(Boolean)
    .join('\n\n');
}

function blockText(block: MdBlock, indent: string): string {
  switch (block.type) {
    case 'heading':
    case 'paragraph':
      return indented(inlineText(block.children), indent);
    case 'rule':
      return indent + RULE;
    case 'code':
      return block.code;
    case 'quote':
      return blocksText(block.blocks, indent);
    case 'list':
      return block.items.map((item, i) => itemText(item, block.ordered ? `${block.start + i}.` : null, indent)).join('\n');
    case 'table':
      return [block.head, ...block.rows].map((row) => indent + row.map(inlineText).join(CELL_GAP).trimEnd()).join('\n');
  }
}

function itemText({ task, blocks }: ListItem, number: string | null, indent: string): string {
  const box = task && (task.done ? '☑' : '☐');
  const marker = [number, box].filter(Boolean).join(' ') || '•';
  const inner = indent + ' '.repeat(marker.length + 1);
  let out = indent + marker;
  blocks.forEach((block, i) => {
    const text = blockText(block, inner);
    if (!text) return;
    if (i === 0 && block.type !== 'code') out += ` ${text.slice(inner.length)}`;
    else out += (i === 0 || block.type === 'list' ? '\n' : '\n\n') + text;
  });
  return out;
}

const indented = (text: string, indent: string): string => (text ? indent + text.replaceAll('\n', `\n${indent}`) : '');

const inlineText = (nodes: Inline[]): string => nodes.map(nodeText).join('');

function nodeText(node: Inline): string {
  switch (node.type) {
    case 'text':
    case 'code':
      return node.text;
    case 'break':
      return '\n';
    case 'link':
      return linkText(inlineText(node.children), node.url ?? node.address, node.image);
    default:
      return inlineText(node.children);
  }
}

function linkText(said: string, address: string | undefined, image: boolean | undefined): string {
  return image || !address || bare(said) === bare(address) ? said : `${said} (${address})`;
}

const bare = (address: string): string => address.trim().replace(/^(https?:\/\/|mailto:)/i, '').replace(/\/$/, '');
