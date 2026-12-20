import { askNoun, askText, subjectText } from '../ask';

const surface = (title: string, id: string) => ({ title, id });

describe('askText, the desktop strings', () => {
  it('a diagram node (tests/diagram.rs ask_about_this_and_expand)', () => {
    expect(askText('diagram', surface('Checkout', 'ui-1'), { type: 'node', id: 'api', label: 'API' })).toBe('About “API” (api) in the “Checkout” diagram (ui-1): ');
  });

  it('a chart point (tests/panels.rs chart_hover_select_and_ask)', () => {
    expect(askText('chart', surface('Test chart', 'ui-chart'), { type: 'point', title: 'b', value: '20 ms' })).toBe('About b (20 ms) in the “Test chart” chart (ui-chart): ');
  });

  it('a table row, a board card, a checklist item', () => {
    expect(askText('table', surface('Options', 'options'), { type: 'row', id: 'a', label: 'Alpha' })).toBe('About the row “Alpha” (a) in the “Options” table (options): ');
    expect(askText('kanban', surface('Sprint', 'k1'), { type: 'card', id: 'c1', title: 'Login' })).toBe('About the card “Login” (c1) in the “Sprint” board (k1): ');
    expect(askText('checklist', surface('Release', 'r'), { type: 'item', id: 'tag', label: 'Tag it' })).toBe('About the item “Tag it” (tag) in the “Release” checklist (r): ');
  });

  it('several diagram nodes, an edge and a group', () => {
    const s = surface('Checkout', 'ui-1');
    expect(
      askText('diagram', s, {
        type: 'nodes',
        nodes: [
          { id: 'api', label: 'API' },
          { id: 'db', label: 'DB' },
        ],
      }),
    ).toBe('About “API” (api), “DB” (db) in the “Checkout” diagram (ui-1): ');
    expect(askText('diagram', s, { type: 'edge', id: 'e1', from: 'API', to: 'DB' })).toBe('About the connection API → DB (e1) in the “Checkout” diagram (ui-1): ');
    expect(askText('diagram', s, { type: 'group', id: 'g', label: 'Backend' })).toBe('About the group “Backend” (g) in the “Checkout” diagram (ui-1): ');
  });

  it('sequence participants and messages', () => {
    const s = surface('Login', 'seq');
    expect(askText('sequence', s, { type: 'participant', label: 'Browser' })).toBe('About participant “Browser” in the “Login” sequence diagram (seq): ');
    expect(askText('sequence', s, { type: 'message', title: 'POST /login' })).toBe('About message “POST /login” in the “Login” sequence diagram (seq): ');
  });

  it('states and transitions, with and without a label', () => {
    const s = surface('Order', 'sm');
    expect(askText('state', s, { type: 'state', label: 'Open' })).toBe('About state “Open” in the “Order” state machine (sm): ');
    expect(askText('state', s, { type: 'transition', label: '', from: 'Open', to: 'Closed' })).toBe('About the transition Open → Closed in the “Order” state machine (sm): ');
    expect(askText('state', s, { type: 'transition', label: 'close', from: 'Open', to: 'Closed' })).toBe('About the transition “close” (Open → Closed) in the “Order” state machine (sm): ');
  });

  it('data model tables, columns and relations', () => {
    const s = surface('Shop', 'db');
    expect(askText('erd', s, { type: 'table', name: 'users' })).toBe('About table “users” in the “Shop” data model (db): ');
    expect(askText('erd', s, { type: 'column', table: 'users', column: 'email' })).toBe('About column users.email in the “Shop” data model (db): ');
    expect(askText('erd', s, { type: 'relation', from: { table: 'orders', column: 'user_id' }, to: { table: 'users', column: 'id' } })).toBe(
      'About the relation orders.user_id → users.id in the “Shop” data model (db): ',
    );
  });

  it('timeline tasks and dependencies (always English)', () => {
    const s = surface('Plan', 'plan');
    expect(askText('timeline', s, { type: 'task', label: 'Build' })).toBe('About task “Build” in the “Plan” timeline (plan): ');
    expect(askText('timeline', s, { type: 'dependency', task: 'Build', on: 'Design' })).toBe('About the dependency “Build waits for Design” in the “Plan” timeline (plan): ');
  });

  it('keeps the raw title, empty included, as the desktop does', () => {
    expect(askText('table', surface('', 't'), { type: 'row', id: 'a', label: 'a' })).toBe('About the row “a” (a) in the “” table (t): ');
  });
});

describe('askNoun', () => {
  it('names each kind as panel.rs does; the rest by their wire kind', () => {
    expect(['kanban', 'sequence', 'erd', 'state', 'diagram', 'table', 'chart', 'timeline', 'checklist', 'form', 'review', 'html'].map(askNoun)).toEqual([
      'board',
      'sequence diagram',
      'data model',
      'state machine',
      'diagram',
      'table',
      'chart',
      'timeline',
      'checklist',
      'form',
      'review',
      'html',
    ]);
  });
});

describe('subjectText', () => {
  it('is the part after "About"', () => {
    expect(subjectText({ type: 'row', id: 'a', label: 'Alpha' })).toBe('the row “Alpha” (a)');
  });
});
