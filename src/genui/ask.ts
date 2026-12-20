// "Ask about this": the reference a surface puts in the composer (the
// desktop's `DiagramEvent::Ask`). Nothing is sent; the person finishes the
// question and sends it. The words are the desktop's, always English (the
// interface language never reaches what the agent is asked):
//
// - the frame, panel.rs `ask` and diagram.rs `ask`:
//   `About {subject} in the “{title}” {noun} ({id}): `, the title as the
//   agent gave it (empty included);
// - the subjects: diagram.rs (nodes, an edge, a group), table.rs
//   (row), kanban.rs (card), checklist.rs (item), chart.rs
//   (a mark: core chart.rs `mark_text`), sequence.rs, states.rs,
//   erd.rs, timeline.rs and core timeline.rs
//   `dependency_subject`.

import type { SurfaceKind } from './types';

export type AskSubject =
  | { type: 'node'; id: string; label: string }
  | { type: 'nodes'; nodes: readonly { id: string; label: string }[] }
  | { type: 'edge'; id: string; from: string; to: string }
  | { type: 'group'; id: string; label: string }
  | { type: 'row'; id: string; label: string }
  | { type: 'card'; id: string; title: string }
  | { type: 'item'; id: string; label: string }
  /** A chart mark: its title and value text (core chart.rs `mark_text`), e.g. `b`, `20 ms`. */
  | { type: 'point'; title: string; value: string }
  | { type: 'participant'; label: string }
  | { type: 'message'; title: string }
  | { type: 'state'; label: string }
  | { type: 'transition'; label: string; from: string; to: string }
  | { type: 'table'; name: string }
  | { type: 'column'; table: string; column: string }
  | { type: 'relation'; from: { table: string; column: string }; to: { table: string; column: string } }
  | { type: 'task'; label: string }
  | { type: 'dependency'; task: string; on: string };

export function askNoun(kind: SurfaceKind | string): string {
  switch (kind) {
    case 'kanban':
      return 'board';
    case 'sequence':
      return 'sequence diagram';
    case 'erd':
      return 'data model';
    case 'state':
      return 'state machine';
    default:
      return kind;
  }
}

const quoted = (label: string, id: string) => `“${label}” (${id})`;

export function subjectText(subject: AskSubject): string {
  switch (subject.type) {
    case 'node':
      return quoted(subject.label, subject.id);
    case 'nodes':
      return subject.nodes.map((n) => quoted(n.label, n.id)).join(', ');
    case 'edge':
      return `the connection ${subject.from} → ${subject.to} (${subject.id})`;
    case 'group':
      return `the group ${quoted(subject.label, subject.id)}`;
    case 'row':
      return `the row ${quoted(subject.label, subject.id)}`;
    case 'card':
      return `the card ${quoted(subject.title, subject.id)}`;
    case 'item':
      return `the item ${quoted(subject.label, subject.id)}`;
    case 'point':
      return `${subject.title} (${subject.value})`;
    case 'participant':
      return `participant “${subject.label}”`;
    case 'message':
      return `message “${subject.title}”`;
    case 'state':
      return `state “${subject.label}”`;
    case 'transition': {
      const ends = `${subject.from} → ${subject.to}`;
      return subject.label ? `the transition “${subject.label}” (${ends})` : `the transition ${ends}`;
    }
    case 'table':
      return `table “${subject.name}”`;
    case 'column':
      return `column ${subject.table}.${subject.column}`;
    case 'relation':
      return `the relation ${subject.from.table}.${subject.from.column} → ${subject.to.table}.${subject.to.column}`;
    case 'task':
      return `task “${subject.label}”`;
    case 'dependency':
      return `the dependency “${subject.task} waits for ${subject.on}”`;
  }
}

export function askText(kind: SurfaceKind | string, surface: { title: string; id: string }, subject: AskSubject): string {
  return `About ${subjectText(subject)} in the “${surface.title}” ${askNoun(kind)} (${surface.id}): `;
}
