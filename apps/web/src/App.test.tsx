// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { toPng, toSvg } from 'html-to-image';
import { App } from './App.js';

vi.mock('html-to-image', () => ({
  toPng: vi.fn(async () => 'data:image/png;base64,fixture'),
  toSvg: vi.fn(async () => 'data:image/svg+xml;base64,fixture'),
}));

vi.mock('@xyflow/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@xyflow/react')>();
  const React = await import('react');
  return {
    ...actual,
    Background: () => null,
    Controls: () => null,
    Handle: () => null,
    MiniMap: () => null,
    ReactFlow: ({
      nodes,
      edges,
      onNodeClick,
    }: {
      nodes: { id: string; hidden?: boolean; data: { label: string; annotation: string } }[];
      edges: { id: string; label?: string; hidden?: boolean }[];
      onNodeClick: (_event: MouseEvent, node: { id: string }) => void;
    }) =>
      React.createElement(
        'div',
        { 'data-testid': 'mock-flow', className: 'react-flow__viewport' },
        ...nodes
          .filter((node) => !node.hidden)
          .map((node) =>
            React.createElement(
              'button',
              {
                key: node.id,
                'aria-label': `mock-node-${node.id}`,
                onClick: () => onNodeClick({} as MouseEvent, node),
              },
              `${node.data.label} ${node.data.annotation}`,
            ),
          ),
        ...edges
          .filter((edge) => !edge.hidden)
          .map((edge) => React.createElement('span', { key: edge.id }, edge.label)),
      ),
  };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('architecture visualization app', () => {
  it('clearly identifies the controlled fixture and renders its components', () => {
    render(<App />);

    expect(screen.getAllByText(/Illustrative data only/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/No repository has been analyzed/)).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /mock-node-/ })).toHaveLength(5);
  });

  it('switches diagram views and marks sequence examples as user-authored', () => {
    render(<App />);

    fireEvent.change(screen.getByRole('combobox', { name: 'Diagram type' }), {
      target: { value: 'sequence' },
    });

    fireEvent.click(screen.getAllByRole('button', { name: /mock-node-/ })[0]!);
    expect(screen.getAllByText(/User-authored example/).length).toBeGreaterThan(0);
  });

  it('filters visible nodes by search text', () => {
    render(<App />);

    fireEvent.change(screen.getByRole('textbox', { name: 'Search diagram' }), {
      target: { value: 'Orders' },
    });

    expect(screen.getAllByRole('button', { name: /mock-node-/ })).toHaveLength(2);
  });

  it('filters by relationship labels and keeps their endpoint nodes visible', () => {
    render(<App />);

    fireEvent.change(screen.getByRole('textbox', { name: 'Search diagram' }), {
      target: { value: 'optionally requests' },
    });

    expect(screen.getAllByRole('button', { name: /mock-node-/ })).toHaveLength(2);
    expect(screen.getByText('optionally requests')).toBeTruthy();
    expect(screen.queryByText('reads and writes')).toBeNull();
  });

  it('allows selecting and annotating an item without changing graph content', () => {
    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: /Orders service/ }));
    expect(screen.getByRole('heading', { name: 'Orders service' })).toBeTruthy();

    fireEvent.change(screen.getByRole('textbox', { name: 'Diagram annotation' }), {
      target: { value: 'Review boundary' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save annotation' }));

    expect(screen.getByText(/Orders service Review boundary/)).toBeTruthy();
    expect(screen.getByText(/The architecture graph is unchanged/)).toBeTruthy();
  });

  it('navigates to a source locator while clearly identifying it as fixture metadata', () => {
    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: /Orders service/ }));
    fireEvent.click(screen.getByRole('button', { name: /examples\/orders\/service.ts/ }));

    expect(screen.getByText(/SOURCE LOCATOR · FIXTURE/)).toBeTruthy();
    expect(screen.getByText(/Source content is not loaded/)).toBeTruthy();
  });

  it('exports the current canvas as SVG', async () => {
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: 'Export SVG' }));

    expect(await screen.findByText('SVG export prepared.')).toBeTruthy();
    expect(toSvg).toHaveBeenCalledOnce();
    expect(clickSpy).toHaveBeenCalledOnce();
    expect(toPng).not.toHaveBeenCalled();
  });
});
