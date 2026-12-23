// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PillTabs, Slider } from '../../src/components/ui';
import { useDesign } from '../../src/state/stores';

describe('components', () => {
  it('slider updates the design store and exposes its unit', () => {
    render(<Slider def={{ k: 'wwr', label: 'Window-to-wall ratio', min: 10, max: 90, step: 1, unit: ' %' }} />);
    const s = screen.getByLabelText('Window-to-wall ratio');
    fireEvent.change(s, { target: { value: '60' } });
    expect(useDesign.getState().params.wwr).toBe(60);
    expect(s).toHaveAttribute('aria-valuetext', '60 %');
  });
  it('pill toggles mark the pressed option', () => {
    let v = 'a';
    const { rerender } = render(
      <PillTabs
        label="Mode"
        items={[
          ['a', 'A'],
          ['b', 'B'],
        ]}
        value={v}
        onChange={(x) => (v = x)}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'B' }));
    rerender(
      <PillTabs
        label="Mode"
        items={[
          ['a', 'A'],
          ['b', 'B'],
        ]}
        value={v}
        onChange={(x) => (v = x)}
      />,
    );
    expect(screen.getByRole('button', { name: 'B' })).toHaveAttribute('aria-pressed', 'true');
  });
});
