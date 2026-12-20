import { t, type TextKey } from '../i18n';

export const KINDS = [
  'diagram',
  'sequence',
  'erd',
  'state',
  'timeline',
  'table',
  'form',
  'checklist',
  'kanban',
  'chart',
  'review',
  'html',
] as const;

export type SurfaceKind = (typeof KINDS)[number];

export const KIND_NAMES: Record<SurfaceKind, TextKey> = {
  diagram: 'genui.panel.title.diagram',
  sequence: 'native.genui.kind.sequence',
  erd: 'genui.panel.title.erd',
  state: 'genui.panel.title.state',
  timeline: 'genui.panel.title.timeline',
  table: 'genui.panel.title.table',
  form: 'genui.panel.title.form',
  checklist: 'genui.panel.title.checklist',
  kanban: 'genui.panel.title.kanban',
  chart: 'genui.panel.title.chart',
  review: 'native.genui.kind.review',
  html: 'native.genui.kind.html',
};

export const kindName = (kind: string): string => {
  const key = (KIND_NAMES as Record<string, TextKey>)[kind];
  return t(key ?? 'native.genui.kind.surface');
};

export const WIDE_KINDS: ReadonlySet<SurfaceKind> = new Set<SurfaceKind>([
  'diagram',
  'sequence',
  'state',
  'timeline',
  'kanban',
  'erd',
  'html',
  'chart',
]);

type Id = string | number;

export type Ref = string | { path: string; line?: number; endLine?: number };

export interface Styled {
  color?: string;
  icon?: string;
}

export interface DiagramNode extends Styled {
  id: Id;
  label?: string;
  kind?: string;
  group?: string;
  description?: string;
  tech?: string;
  status?: string;
  x?: number;
  y?: number;
  ref?: Ref;
}

export interface DiagramEdge {
  id?: string;
  from: Id;
  to: Id;
  label?: string;
  style?: string;
  color?: string;
}

export interface DiagramGroup extends Styled {
  id: string;
  label?: string;
  description?: string;
}

export interface DiagramSpec {
  direction?: 'LR' | 'TB';
  groups?: DiagramGroup[];
  nodes: DiagramNode[];
  edges?: DiagramEdge[];
}

export interface SequenceParticipant extends Styled {
  id: Id;
  label?: string;
  kind?: 'actor' | 'service' | 'db' | 'queue' | 'external';
}

export interface SequenceMessage {
  id?: string;
  from: Id;
  to: Id;
  label?: string;
  kind?: 'sync' | 'async' | 'return' | 'self';
  note?: string;
}

export interface SequenceFragment {
  id?: string;
  kind?: 'alt' | 'opt' | 'loop' | 'par';
  label?: string;
  from: string | number;
  to: string | number;
  else?: { at: string | number; label?: string }[];
}

export interface SequenceSpec {
  participants?: (SequenceParticipant | string)[];
  messages: SequenceMessage[];
  fragments?: SequenceFragment[];
  activations?: { participant: string; from: string | number; to: string | number }[];
}

export interface ErdColumn {
  name: string;
  type?: string;
  pk?: boolean;
  fk?: string | { table: string; column?: string };
  nullable?: boolean;
  unique?: boolean;
  note?: string;
}

export interface ErdTable extends Styled {
  id: string;
  name?: string;
  columns?: (ErdColumn | string)[];
  note?: string;
  ref?: Ref;
  x?: number;
  y?: number;
}

export type Cardinality = '1-1' | '1-n' | 'n-1' | 'n-n';

export interface ErdRelation {
  id?: string;
  from: string;
  to: string;
  cardinality?: Cardinality;
  label?: string;
}

export interface ErdSpec {
  tables: ErdTable[];
  relations?: ErdRelation[];
}

export interface StateNode extends Styled {
  id: Id;
  label?: string;
  kind?: 'initial' | 'normal' | 'final' | 'choice';
  group?: string;
  description?: string;
  x?: number;
  y?: number;
}

export interface StateTransition {
  id?: string;
  from: Id;
  to: Id;
  event?: string;
  guard?: string;
  action?: string;
}

export interface StateSpec {
  direction?: 'LR' | 'TB';
  groups?: DiagramGroup[];
  states: StateNode[];
  transitions?: StateTransition[];
  current?: string;
}

export interface TimelineTask extends Styled {
  id: string;
  label?: string;
  start: string;
  end?: string;
  duration?: number;
  progress?: number;
  group?: string;
  dependsOn?: string[] | string;
  milestone?: boolean;
}

export interface TimelineSpec {
  tasks: TimelineTask[];
}

export type CellValue = string | number | boolean | null | { text?: string; url: string };

export interface TableColumn {
  key: string;
  label?: string;
  type?: 'text' | 'number' | 'date' | 'status' | 'link';
  align?: 'left' | 'center' | 'right';
}

export interface TableRow {
  id?: string;
  cells?: Record<string, CellValue> | CellValue[];
  ref?: Ref;
  [key: string]: unknown;
}

export interface TableSpec {
  columns: (TableColumn | string)[];
  rows?: TableRow[];
  sort?: { column: string; direction?: 'asc' | 'desc' };
  selectable?: boolean;
  editable?: boolean;
  selection?: string[];
}

export type FieldType = 'text' | 'textarea' | 'number' | 'select' | 'multiselect' | 'checkbox' | 'radio' | 'slider' | 'date';

export type FormValue = string | number | boolean | string[] | null;

export interface FormOption {
  value: string | number;
  label?: string;
}

export interface FormField {
  id: string;
  type?: FieldType;
  label?: string;
  help?: string;
  placeholder?: string;
  required?: boolean;
  options?: (string | number | FormOption)[];
  custom?: boolean;
  min?: number | string;
  max?: number | string;
  step?: number;
  default?: FormValue;
}

export interface FormSpec {
  fields: FormField[];
  description?: string;
  submitLabel?: string;
  values?: Record<string, FormValue>;
  submitted?: boolean;
}

export type ItemStatus = 'pending' | 'running' | 'done' | 'failed' | 'skipped';

export interface ChecklistItem extends Styled {
  id: string;
  label: string;
  done?: boolean;
  status?: ItemStatus;
  note?: string;
  items?: ChecklistItem[];
  ref?: Ref;
}

/** `true`/`"idle"`: a run plan, nothing asked; `"all"`/`"step"`: running. */
export type RunMode = boolean | 'idle' | 'all' | 'step';

export interface ChecklistSpec {
  items: ChecklistItem[];
  run?: RunMode;
}

export interface KanbanColumn {
  id: string;
  label?: string;
  limit?: number;
  starts?: boolean;
}

export interface KanbanCard extends Styled {
  id: string;
  title: string;
  column: string;
  description?: string;
  tags?: string[];
  assignee?: string;
  ref?: Ref;
}

export interface KanbanSpec {
  columns: (KanbanColumn | string)[];
  cards?: KanbanCard[];
}

export const CHART_TYPES = ['bar', 'line', 'area', 'pie', 'donut', 'scatter'] as const;
export type ChartType = (typeof CHART_TYPES)[number];

export type ChartPoint = [number, number] | { x: number; y: number };

export interface ChartSeries {
  name: string;
  values?: number[];
  points?: ChartPoint[];
}

export interface ChartSpec {
  type?: ChartType;
  labels?: string[];
  series: ChartSeries[];
  xTitle?: string;
  yTitle?: string;
  unit?: string;
  stacked?: boolean;
}

export type HunkLine = string | { kind: 'context' | 'add' | 'del' | 'ctx'; text: string };
export type Decision = 'accepted' | 'rejected';

export interface ReviewHunk {
  id?: string;
  header?: string;
  oldStart?: number;
  newStart?: number;
  lines?: HunkLine[];
  note?: string;
  decision?: Decision | null;
  comment?: string;
  applied?: boolean;
}

export interface ReviewFile {
  path: string;
  status?: 'added' | 'modified' | 'deleted' | 'renamed';
  oldPath?: string;
  language?: string;
  hunks?: ReviewHunk[];
  before?: string;
  after?: string;
}

export interface ReviewSpec {
  summary?: string;
  files: ReviewFile[];
}

export interface HtmlSpec {
  html: string;
  height?: number;
  data?: unknown;
  csp?: {
    connectDomains?: string[];
    resourceDomains?: string[];
    frameDomains?: string[];
    baseUriDomains?: string[];
  };
}

export interface SpecOf {
  diagram: DiagramSpec;
  sequence: SequenceSpec;
  erd: ErdSpec;
  state: StateSpec;
  timeline: TimelineSpec;
  table: TableSpec;
  form: FormSpec;
  checklist: ChecklistSpec;
  kanban: KanbanSpec;
  chart: ChartSpec;
  review: ReviewSpec;
  html: HtmlSpec;
}

export interface SurfaceOf<K extends SurfaceKind> {
  id: string;
  version: number;
  kind: K;
  title: string;
  spec: SpecOf[K];
  closed: boolean;
}

export type GenUiSurface = { [K in SurfaceKind]: SurfaceOf<K> }[SurfaceKind];

export type ParseResult = { ok: true; surface: GenUiSurface } | { ok: false; error: string };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const SHAPES: Record<SurfaceKind, { list?: string; lists?: string[]; text?: string }> = {
  diagram: { list: 'nodes', lists: ['edges', 'groups'] },
  sequence: { list: 'messages', lists: ['participants', 'fragments', 'activations'] },
  erd: { list: 'tables', lists: ['relations'] },
  state: { list: 'states', lists: ['transitions', 'groups'] },
  timeline: { list: 'tasks' },
  table: { list: 'columns', lists: ['rows', 'selection'] },
  form: { list: 'fields' },
  checklist: { list: 'items' },
  kanban: { list: 'columns', lists: ['cards'] },
  chart: { list: 'series', lists: ['labels'] },
  review: { list: 'files' },
  html: { text: 'html' },
};

function specError(kind: SurfaceKind, spec: Record<string, unknown>): string | null {
  const shape = SHAPES[kind];
  if (shape.list && !Array.isArray(spec[shape.list])) return t('native.genui.spec_needs_list', { kind, key: shape.list });
  for (const key of shape.lists ?? []) {
    if (spec[key] != null && !Array.isArray(spec[key])) return t('native.genui.spec_not_list', { kind, key });
  }
  if (shape.text && typeof spec[shape.text] !== 'string') return t('native.genui.spec_needs_text', { kind, key: shape.text });
  if (kind === 'chart' && spec.type != null && !(CHART_TYPES as readonly unknown[]).includes(spec.type)) {
    return t('native.genui.chart_type', { type: String(spec.type), types: CHART_TYPES.join(', ') });
  }
  return null;
}

function read(raw: unknown): ParseResult {
  if (!isObject(raw)) return { ok: false, error: t('native.genui.not_object') };
  const details = raw.id === undefined && isObject(raw.details) ? raw.details : raw;
  const id = typeof details.id === 'string' ? details.id : '';
  if (!id) return { ok: false, error: t('native.genui.no_id') };
  const kindRaw = details.kind === undefined ? 'diagram' : details.kind;
  if (typeof kindRaw !== 'string' || !(KINDS as readonly string[]).includes(kindRaw)) {
    return { ok: false, error: t('native.genui.unknown_kind', { kind: String(kindRaw) }) };
  }
  const kind = kindRaw as SurfaceKind;
  const closed = details.closed === true;
  let spec: unknown = details.spec;
  if (closed && !isObject(spec)) spec = {};
  if (!isObject(spec)) return { ok: false, error: t('native.genui.spec_not_object', { kind }) };
  if (!closed) {
    const error = specError(kind, spec);
    if (error) return { ok: false, error };
  }
  return {
    ok: true,
    surface: {
      id,
      version: Number(details.version) || 0,
      kind,
      title: typeof details.title === 'string' ? details.title : '',
      spec,
      closed,
    } as unknown as GenUiSurface,
  };
}

export function parseSurface(raw: unknown): ParseResult {
  try {
    return read(raw);
  } catch (err) {
    return { ok: false, error: t('native.genui.unreadable', { error: err instanceof Error ? err.message : String(err) }) };
  }
}
