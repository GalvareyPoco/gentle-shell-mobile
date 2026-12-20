import { fireEvent, render, screen } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';

import { Markdown } from '../Markdown';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

const FLOW = 'graph LR\n  A[Start] --> B{Ready?}\n  B -->|yes| C(Ship)';

describe('mermaid fences', () => {
  it('draws a supported flowchart as a diagram; the source stays a toggle and a copy away', async () => {
    await render(<Markdown text={'Here:\n\n```mermaid\n' + FLOW + '\n```'} />);
    expect(screen.getByText('Mermaid diagram')).toBeTruthy();
    expect(screen.getAllByLabelText('Diagram').length).toBeGreaterThan(0);
    // The node labels are SVG text, outside getByText's reach.
    const drawn = JSON.stringify(screen.toJSON());
    expect(drawn).toContain('"Start"');
    expect(drawn).toContain('"Ready?"');
    expect(drawn).toContain('"yes"');
    expect(screen.queryByText(FLOW)).toBeNull();

    await fireEvent.press(screen.getByLabelText('Show the source'));
    expect(screen.getByText(FLOW)).toBeTruthy();
    expect(screen.queryAllByLabelText('Diagram')).toHaveLength(0);
    await fireEvent.press(screen.getByLabelText('Show the diagram'));
    expect(screen.getAllByLabelText('Diagram').length).toBeGreaterThan(0);

    await fireEvent.press(screen.getByLabelText('Copy code'));
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith(FLOW);
  });

  it('falls back to the code block for a mermaid source the layout does not support', async () => {
    const seq = 'sequenceDiagram\n  Alice->>Bob: Hi';
    await render(<Markdown text={'```mermaid\n' + seq + '\n```'} />);
    expect(screen.getByText(seq)).toBeTruthy();
    expect(screen.getByText('Mermaid')).toBeTruthy();
    expect(screen.queryByText('Mermaid diagram')).toBeNull();
    expect(screen.queryAllByLabelText('Diagram')).toHaveLength(0);
    expect(screen.getByLabelText('Copy code')).toBeTruthy();
  });
});
