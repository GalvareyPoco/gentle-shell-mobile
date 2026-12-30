import { fireEvent, render, screen, within } from '@testing-library/react-native';

import { eventPrompt } from '../events';
import { diagramCanvas } from '../layout/diagram';
import { parseDiagram } from '../model/diagram';
import { Surface } from '../Surface';
import { diagramDetails } from '../../testing/genui/fixtures';
import { drag, finger, tap } from '../../testing/genui/gesture';
import { clone, drawnScale, lastEvent, onlyPrompt } from '../../testing/genui/surface';
import { CANVAS_BORDER } from '../ui/Canvas';
import { snap } from '../ui/drag';
import { fakeTimeHere } from '../../testing/fakeTimeHere';

const laid = () => diagramCanvas(parseDiagram(diagramDetails.spec));

fakeTimeHere();

describe('the diagram, drawn as the desktop draws it', () => {
  it('draws each node as a card: its title and KIND · tech; groups as tags; edge labels on pills', async () => {
    const details = clone(diagramDetails);
    (details.spec.nodes[1] as Record<string, unknown>).description = 'The public REST API';
    await render(<Surface surface={details} />);
    const api = screen.getByTestId('genui-node-api');
    expect(within(api).getByText('API')).toBeTruthy();
    expect(within(api).getByText('The public REST API')).toBeTruthy();
    expect(within(api).getByText('SERVICE · Rust')).toBeTruthy();
    expect(within(screen.getByTestId('genui-node-db')).getByText('DATABASE')).toBeTruthy();
    expect(screen.getByText('DATA')).toBeTruthy();
    expect(within(screen.getByTestId('genui-edge-web->api')).getByText('HTTPS')).toBeTruthy();
  });

  it('draws the icons it knows and a neutral glyph for the others', async () => {
    await render(<Surface surface={diagramDetails} />);
    expect(screen.getAllByTestId('genui-icon').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByTestId('genui-glyph').length).toBeGreaterThanOrEqual(1);
  });

  it('fits the card: the whole drawing is scaled to the card’s width (below 60 % if it must), never above 2×', async () => {
    await render(<Surface surface={diagramDetails} />);
    const b = laid().bounds;
    await fireEvent.layout(screen.getByTestId('genui-canvas'), { width: b.w / 3, height: 400 });
    expect(drawnScale()).toBeCloseTo((b.w / 3 - 2 * CANVAS_BORDER) / b.w);
    await fireEvent.layout(screen.getByTestId('genui-canvas'), { width: b.w * 0.8, height: 400 });
    expect(drawnScale()).toBeCloseTo(0.8);
    await fireEvent.layout(screen.getByTestId('genui-canvas'), { width: b.w * 1.5, height: 400 });
    expect(drawnScale()).toBeCloseTo(1.5);
    await fireEvent.layout(screen.getByTestId('genui-canvas'), { width: b.w * 3, height: 400 });
    expect(drawnScale()).toBe(2);
  });
});

describe('selecting and asking', () => {
  it('a tap on a node opens its details with Rename, Connect, Ask and Delete; Ask fills the composer and sends nothing', async () => {
    const onAsk = jest.fn();
    const onEvent = jest.fn();
    await render(<Surface surface={diagramDetails} onEvent={onEvent} onAsk={onAsk} />);
    expect(screen.queryByTestId('genui-details')).toBeNull();
    await tap(screen.getByTestId('genui-node-api'));
    const details = screen.getByTestId('genui-details');
    expect(within(details).getByText('API')).toBeTruthy();
    for (const id of ['genui-rename', 'genui-connect', 'genui-ask', 'genui-delete']) expect(within(details).getByTestId(id)).toBeTruthy();
    expect(screen.getByTestId('genui-node-api').props.accessibilityState).toMatchObject({ selected: true });
    await fireEvent.press(screen.getByTestId('genui-ask'));
    expect(onAsk).toHaveBeenCalledWith('About “API” (api) in the “Architecture” diagram (arch): ');
    expect(onEvent).not.toHaveBeenCalled();
  });

  it('asks about an edge by its label and a group by its tag', async () => {
    const onAsk = jest.fn();
    await render(<Surface surface={diagramDetails} onAsk={onAsk} />);
    await fireEvent.press(screen.getByTestId('genui-edge-web->api'));
    await fireEvent.press(screen.getByTestId('genui-ask'));
    expect(onAsk).toHaveBeenLastCalledWith('About the connection Web → API (web->api) in the “Architecture” diagram (arch): ');
    await fireEvent.press(screen.getByTestId('genui-group-data'));
    await fireEvent.press(screen.getByTestId('genui-ask'));
    expect(onAsk).toHaveBeenLastCalledWith('About the group “Data” (data) in the “Architecture” diagram (arch): ');
  });

  it('read-only (no listener): the details show the node, Ask stays, nothing edits', async () => {
    await render(<Surface surface={diagramDetails} onAsk={jest.fn()} />);
    expect(screen.queryByTestId('genui-add-node')).toBeNull();
    await tap(screen.getByTestId('genui-node-api'));
    expect(screen.getByTestId('genui-ask')).toBeTruthy();
    for (const id of ['genui-rename', 'genui-connect', 'genui-delete', 'genui-field-kind']) expect(screen.queryByTestId(id)).toBeNull();
    expect(within(screen.getByTestId('genui-details')).getByText('Rust')).toBeTruthy();
  });
});

describe('editing, sent as the desktop’s change list', () => {
  it('long-press and drag moves a node on the grid: "1 change", then Send gives the move', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={diagramDetails} onEvent={onEvent} />);
    expect(screen.queryByTestId('genui-changes')).toBeNull();
    const area = laid().nodes.get('api')!;
    await drag(screen.getByTestId('genui-node-api'), 55, 27);
    expect(screen.getByTestId('genui-changes')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('genui-send'));
    const prompt = onlyPrompt(onEvent);
    expect(prompt).toMatchObject({ id: 'arch', version: 2, changes: [{ op: 'move', node: 'api', x: snap(area.x + 55), y: snap(area.y + 27) }] });
    expect(prompt.summary).toEqual([expect.stringMatching(/^moved API next to (Web|Postgres|Redis)$/)]);
    expect(prompt.spec.nodes.find((n: { id: string }) => n.id === 'api')).toMatchObject({ x: snap(area.x + 55), y: snap(area.y + 27) });
    expect(lastEvent(onEvent).kind).toBe('diagram');
    expect(eventPrompt(lastEvent(onEvent)).startsWith('/gentle-ui:event {"id":"arch","version":2,"changes":[{"op":"move","node":"api"')).toBe(true);
  });

  it('a move before the long press is a scroll: nothing moves', async () => {
    await render(<Surface surface={diagramDetails} onEvent={jest.fn()} />);
    await finger(screen.getByTestId('genui-node-api')).swipe(0, 40);
    expect(screen.queryByTestId('genui-changes')).toBeNull();
    expect(screen.queryByTestId('genui-details')).toBeNull();
  });

  it('dragging a node out of its group takes it out (changes.rs `group_on_drop`)', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={diagramDetails} onEvent={onEvent} />);
    await drag(screen.getByTestId('genui-node-cache'), 900, 0);
    await fireEvent.press(screen.getByTestId('genui-send'));
    const prompt = onlyPrompt(onEvent);
    expect(prompt.changes.map((c) => c.op)).toEqual(['update_node', 'move']);
    expect(prompt.changes[0]).toEqual({ op: 'update_node', node: 'cache', group: null });
    expect(prompt.summary[0]).toBe('took Redis out of Data');
  });

  it('Delete removes a node and its connections', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={diagramDetails} onEvent={onEvent} />);
    await tap(screen.getByTestId('genui-node-db'));
    await fireEvent.press(screen.getByTestId('genui-delete'));
    expect(screen.queryByTestId('genui-node-db')).toBeNull();
    expect(screen.queryByTestId('genui-details')).toBeNull();
    await fireEvent.press(screen.getByTestId('genui-send'));
    expect(onlyPrompt(onEvent)).toMatchObject({ changes: [{ op: 'remove_node', node: 'db' }], summary: ['removed Postgres (and its 1 connection)'] });
  });

  it('Add node adds a service on the grid and names it', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={diagramDetails} onEvent={onEvent} />);
    await fireEvent.press(screen.getByTestId('genui-add-node'));
    const field = screen.getByTestId('genui-rename-field');
    await fireEvent.changeText(field, 'Worker');
    await fireEvent(field, 'submitEditing');
    await fireEvent.press(screen.getByTestId('genui-send'));
    const prompt = onlyPrompt(onEvent);
    expect(prompt.changes).toHaveLength(1);
    expect(prompt.changes[0]).toMatchObject({ op: 'add_node', node: { id: 'new-node', label: 'Worker', kind: 'service' } });
    const node = prompt.changes[0].node as { x: number; y: number };
    expect(node.x % 20).toBe(0);
    expect(node.y % 20).toBe(0);
    expect(prompt.summary).toEqual(['added Worker (service)']);
  });

  it('Connect, then a tap on another node, adds the edge', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={diagramDetails} onEvent={onEvent} />);
    await tap(screen.getByTestId('genui-node-web'));
    await fireEvent.press(screen.getByTestId('genui-connect'));
    expect(screen.getByTestId('genui-connect-hint')).toBeTruthy();
    await tap(screen.getByTestId('genui-node-db'));
    expect(screen.queryByTestId('genui-connect-hint')).toBeNull();
    await fireEvent.press(screen.getByTestId('genui-send'));
    expect(onlyPrompt(onEvent)).toMatchObject({
      changes: [{ op: 'add_edge', edge: { id: 'web->db', from: 'web', to: 'db', style: 'sync' } }],
      summary: ['connected Web → Postgres'],
    });
  });

  it('the details change a node’s kind and rename it; an edge’s style', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={diagramDetails} onEvent={onEvent} />);
    await tap(screen.getByTestId('genui-node-api'));
    await fireEvent.press(screen.getByTestId('genui-field-kind-function'));
    await fireEvent.press(screen.getByTestId('genui-rename'));
    const field = screen.getByTestId('genui-rename-field');
    await fireEvent.changeText(field, 'Gateway');
    await fireEvent(field, 'submitEditing');
    await fireEvent.press(screen.getByTestId('genui-edge-api->cache'));
    await fireEvent.press(screen.getByTestId('genui-style-data'));
    await fireEvent.press(screen.getByTestId('genui-send'));
    expect(onlyPrompt(onEvent)).toMatchObject({
      changes: [
        { op: 'update_node', node: 'api', label: 'Gateway', kind: 'function' },
        { op: 'update_edge', edge: 'api->cache', style: 'data' },
      ],
      summary: ["renamed API to Gateway, changed Gateway's kind to function", 'made Gateway → Redis data'],
    });
  });

  it('Discard drops the edits; a closed surface takes none', async () => {
    await render(<Surface surface={diagramDetails} onEvent={jest.fn()} />);
    await tap(screen.getByTestId('genui-node-db'));
    await fireEvent.press(screen.getByTestId('genui-delete'));
    await fireEvent.press(screen.getByTestId('genui-discard'));
    expect(screen.getByTestId('genui-node-db')).toBeTruthy();
    expect(screen.queryByTestId('genui-changes')).toBeNull();
    await render(<Surface surface={{ ...diagramDetails, closed: true }} onEvent={jest.fn()} />);
    expect(screen.queryByTestId('genui-add-node')).toBeNull();
  });
});

describe('the canvas’s zoom', () => {
  it('inline, a drag follows the card’s scale', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={diagramDetails} onEvent={onEvent} />);
    const { bounds, nodes } = laid();
    await fireEvent.layout(screen.getByTestId('genui-canvas'), { width: bounds.w * 0.75, height: 400 });
    await drag(screen.getByTestId('genui-node-api'), 30, 0);
    await fireEvent.press(screen.getByTestId('genui-send'));
    expect(onlyPrompt(onEvent).changes[0]).toMatchObject({ op: 'move', node: 'api', x: snap(nodes.get('api')!.x + 40) });
  });

  it('full screen keeps zoom and fit; a drag divides by the zoom; the card keeps the edits', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={diagramDetails} onEvent={onEvent} />);
    await fireEvent.press(screen.getByLabelText('Open Architecture full screen'));
    for (const label of ['Zoom in', 'Zoom out', 'Fit to screen']) expect(screen.getByLabelText(label)).toBeTruthy();
    const { bounds, nodes } = laid();
    await fireEvent.layout(screen.getByTestId('genui-zoom'), { width: bounds.w / 2, height: 5000 });
    const cards = screen.getAllByTestId('genui-node-api');
    await drag(cards[cards.length - 1], 20, 0);
    await fireEvent.press(screen.getByLabelText('Close full screen'));
    expect(screen.getByTestId('genui-changes')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('genui-send'));
    expect(onlyPrompt(onEvent).changes[0]).toMatchObject({ op: 'move', node: 'api', x: snap(nodes.get('api')!.x + 40) });
  });
});
