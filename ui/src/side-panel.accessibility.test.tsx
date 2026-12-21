import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import App from './App';

describe('side-panel tab control', () => {
  it('keeps one labelled panel associated with the selected tab', async () => {
    const user = userEvent.setup();
    render(<App />);

    for (const label of ['Inspector', 'JSON', 'Issues', 'Coils (0)']) {
      await user.click(screen.getByRole('tab', { name: label }));

      const selected = screen.getByRole('tab', { name: label });
      expect(selected).toHaveAttribute('aria-selected', 'true');
      expect(screen.getAllByRole('tabpanel')).toHaveLength(1);
      expect(screen.getByRole('tabpanel', { name: label })).toBeInTheDocument();
      expect(screen.getByRole('tabpanel', { name: label })).toHaveAttribute(
        'aria-labelledby',
        selected.getAttribute('id'),
      );
    }
  });
});
