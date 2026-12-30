export const diagramDetails = {
  id: 'arch',
  version: 2,
  kind: 'diagram',
  title: 'Architecture',
  spec: {
    direction: 'TB',
    groups: [{ id: 'data', label: 'Data', color: 'teal' }],
    nodes: [
      { id: 'web', label: 'Web', kind: 'client', icon: 'globe' },
      { id: 'api', label: 'API', kind: 'service', tech: 'Rust', color: 'blue', icon: 'server' },
      { id: 'db', label: 'Postgres', kind: 'database', group: 'data' },
      { id: 'cache', label: 'Redis', kind: 'cache', group: 'data', icon: 'no-such-icon' },
    ],
    edges: [
      { from: 'web', to: 'api', label: 'HTTPS' },
      { from: 'api', to: 'db', style: 'sync' },
      { from: 'api', to: 'cache', style: 'async' },
    ],
  },
};

export const sequenceDetails = {
  id: 'login',
  version: 1,
  kind: 'sequence',
  title: 'Login',
  spec: {
    participants: [
      { id: 'user', label: 'User' },
      { id: 'app', label: 'App' },
      { id: 'auth', label: 'Auth' },
    ],
    messages: [
      { id: 'm1', from: 'user', to: 'app', label: 'sign in' },
      { id: 'm2', from: 'app', to: 'auth', label: 'verify', kind: 'async' },
      { id: 'm3', from: 'auth', to: 'app', label: 'token', kind: 'return' },
      { id: 'm4', from: 'app', to: 'app', label: 'store' },
    ],
    fragments: [{ kind: 'alt', label: 'valid', from: 'm2', to: 'm3', else: [{ at: 'm3', label: 'invalid' }] }],
  },
};

export const erdDetails = {
  id: 'schema',
  version: 1,
  kind: 'erd',
  title: 'Schema',
  spec: {
    tables: [
      { id: 'users', columns: [{ name: 'id', type: 'uuid', pk: true }, { name: 'email', type: 'text', unique: true }] },
      {
        id: 'posts',
        color: 'gold',
        columns: [
          { name: 'id', type: 'uuid', pk: true },
          { name: 'author_id', type: 'uuid', fk: 'users.id' },
          { name: 'title', type: 'text' },
        ],
      },
      { id: 'tags', columns: [{ name: 'id', pk: true }, 'name'] },
    ],
    relations: [{ from: 'posts.id', to: 'tags.id', cardinality: 'n-n', label: 'tagged' }],
  },
};

export const stateDetails = {
  id: 'door',
  version: 1,
  kind: 'state',
  title: 'Door',
  spec: {
    states: [
      { id: 'start', kind: 'initial' },
      { id: 'closed', label: 'Closed' },
      { id: 'open', label: 'Open', color: 'green' },
      { id: 'end', kind: 'final' },
    ],
    transitions: [
      { from: 'start', to: 'closed' },
      { from: 'closed', to: 'open', event: 'push' },
      { from: 'open', to: 'closed', event: 'pull', guard: 'free', action: 'lock' },
      { from: 'open', to: 'open', event: 'wait' },
      { from: 'closed', to: 'end', event: 'remove' },
    ],
    current: 'closed',
  },
};

export const timelineDetails = {
  id: 'plan',
  version: 1,
  kind: 'timeline',
  title: 'Plan',
  spec: {
    tasks: [
      { id: 'design', label: 'Design', start: '2026-01-05', end: '2026-01-09', progress: 100, group: 'Phase 1' },
      { id: 'build', label: 'Build', start: '2026-01-12', duration: 10, progress: 0.4, dependsOn: ['design'], group: 'Phase 1' },
      { id: 'ship', label: 'Ship', start: '2026-01-23', milestone: true, dependsOn: 'build', group: 'Phase 2' },
    ],
  },
};

export const tableDetails = {
  id: 'options',
  version: 3,
  kind: 'table',
  title: 'Options',
  spec: {
    columns: [
      { key: 'name', label: 'Name' },
      { key: 'cost', label: 'Cost', type: 'number' },
      { key: 'state', label: 'State', type: 'status' },
    ],
    rows: [
      { id: 'b', cells: { name: 'Beta', cost: 20, state: 'running' } },
      { id: 'a', cells: { name: 'Alpha', cost: 5, state: 'done' } },
      { id: 'c', cells: { name: 'Gamma', cost: 100, state: 'failed' } },
    ],
    selectable: true,
  },
};

export const formDetails = {
  id: 'setup',
  version: 1,
  kind: 'form',
  title: 'Setup',
  spec: {
    description: 'Pick the basics.',
    fields: [
      { id: 'name', type: 'text', label: 'Project name', required: true },
      { id: 'notes', type: 'textarea', label: 'Notes' },
      { id: 'workers', type: 'number', label: 'Workers', default: 2 },
      { id: 'db', type: 'select', label: 'Database', options: ['postgres', { value: 'sqlite', label: 'SQLite' }] },
      { id: 'features', type: 'multiselect', label: 'Features', options: ['auth', 'billing'] },
      { id: 'ci', type: 'checkbox', label: 'CI', help: 'Run on every push' },
      { id: 'tier', type: 'radio', label: 'Tier', options: ['free', 'pro'], default: 'free' },
      { id: 'load', type: 'slider', label: 'Load', min: 0, max: 10, step: 1, default: 5 },
      { id: 'due', type: 'date', label: 'Due date' },
    ],
    submitLabel: 'Create',
  },
};

export const checklistDetails = {
  id: 'steps',
  version: 4,
  kind: 'checklist',
  title: 'Steps',
  spec: {
    items: [
      { id: 'a', label: 'Read the code', done: true },
      { id: 'b', label: 'Write tests', items: [{ id: 'b1', label: 'Unit' }, { id: 'b2', label: 'UI', status: 'failed' }] },
      { id: 'c', label: 'Ship it', note: 'Friday' },
    ],
  },
};

export const runPlanDetails = {
  id: 'run',
  version: 2,
  kind: 'checklist',
  title: 'Run plan',
  spec: {
    run: true,
    items: [
      { id: 's1', label: 'Install', done: true },
      { id: 's2', label: 'Migrate' },
      { id: 's3', label: 'Deploy' },
    ],
  },
};

export const kanbanDetails = {
  id: 'board',
  version: 5,
  kind: 'kanban',
  title: 'Sprint',
  spec: {
    columns: [
      { id: 'todo', label: 'To do' },
      { id: 'doing', label: 'Doing', limit: 1 },
      { id: 'done', label: 'Done' },
    ],
    cards: [
      { id: 'k1', title: 'Login page', column: 'todo', tags: ['ui', 'auth'], assignee: 'ana' },
      { id: 'k2', title: 'API', column: 'doing', description: 'REST endpoints' },
      { id: 'k3', title: 'Docs', column: 'done' },
    ],
  },
};

export const chartDetails = {
  id: 'sales',
  version: 1,
  kind: 'chart',
  title: 'Sales',
  spec: {
    type: 'bar',
    labels: ['Q1', 'Q2', 'Q3'],
    series: [
      { name: 'North', values: [10, 20, 30] },
      { name: 'South', values: [5, 15, 40] },
    ],
    unit: 'k',
    xTitle: 'Quarter',
    yTitle: 'Revenue',
  },
};

export const reviewDetails = {
  id: 'rv',
  version: 2,
  kind: 'review',
  title: 'Review',
  spec: {
    summary: 'Two files.',
    files: [
      {
        path: 'src/lib.rs',
        status: 'modified',
        hunks: [
          { id: 'h1', header: 'fn main', oldStart: 1, newStart: 1, lines: [' keep', '-old', '+new'] },
          {
            id: 'h2',
            oldStart: 10,
            newStart: 10,
            lines: [{ kind: 'context', text: 'a' }, { kind: 'add', text: 'b' }],
            applied: true,
            decision: 'accepted',
          },
          { id: 'h3', oldStart: 20, newStart: 21, lines: ['-gone'] },
        ],
      },
      { path: 'README.md', status: 'added', hunks: [{ id: 'h4', oldStart: 0, newStart: 1, lines: ['+# Hi'] }] },
    ],
  },
};

export const htmlDetails = {
  id: 'page',
  version: 1,
  kind: 'html',
  title: 'Calculator',
  spec: { html: '<p>Hi</p>', height: 300, data: { a: 1 } },
};

export const ALL_DETAILS = [
  diagramDetails,
  sequenceDetails,
  erdDetails,
  stateDetails,
  timelineDetails,
  tableDetails,
  formDetails,
  checklistDetails,
  kanbanDetails,
  chartDetails,
  reviewDetails,
  htmlDetails,
];
