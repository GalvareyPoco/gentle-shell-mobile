import { mermaidDiagram } from '../layout/mermaid';

describe('mermaidDiagram', () => {
  it('reads a flowchart into a diagram spec', () => {
    expect(mermaidDiagram('graph LR\nA[Start] -->|go| B((Mid))\nB -.-> C{Choice}')).toEqual({
      direction: 'LR',
      nodes: [
        { id: 'A', label: 'Start', kind: undefined },
        { id: 'B', label: 'Mid', kind: 'client' },
        { id: 'C', label: 'Choice', kind: 'function' },
      ],
      edges: [
        { from: 'A', to: 'B', label: 'go', style: 'sync' },
        { from: 'B', to: 'C', label: '', style: 'async' },
      ],
    });
    expect(mermaidDiagram('sequenceDiagram\nA->>B: hi')).toBeNull();
  });
});
