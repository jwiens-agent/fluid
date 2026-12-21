// App shell smoke test (T1 acceptance criterion, section 11).
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';

const INSPECTOR_HINT = 'Select a component, junction or pipe to edit it.';

describe('App', () => {
  // V2.1.1-T8 (R25.4, 70.1.4): the fourth tab, "Coils (n)", is always there.
  it('renders the four side-panel tabs with Inspector selected', () => {
    render(<App />);
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['Inspector', 'JSON', 'Issues', 'Coils (0)']);
    expect(screen.getByRole('tab', { name: 'Inspector' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'JSON' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tab', { name: 'Issues' })).toHaveAttribute('aria-selected', 'false');
  });

  it('shows one panel at a time when switching tabs', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('tab', { name: 'JSON' }));
    expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
    expect(screen.queryByText(INSPECTOR_HINT)).not.toBeInTheDocument();
    expect(screen.queryByText('No calculation yet. Press Calculate.')).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'JSON' })).toHaveAttribute('aria-selected', 'true');

    await user.click(screen.getByRole('tab', { name: 'Issues' }));
    expect(screen.getByText('No calculation yet. Press Calculate.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Inspector' }));
    expect(screen.getByText(INSPECTOR_HINT)).toBeInTheDocument();
    expect(screen.queryByText('No calculation yet. Press Calculate.')).not.toBeInTheDocument();
  });

  it('renders the shell with the toolbar, canvas and Inspector panel by default', () => {
    render(<App />);
    expect(screen.getByRole('heading', { name: 'fluid' })).toBeInTheDocument();
    expect(screen.getByTestId('canvas')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Palette' })).toBeInTheDocument();
    expect(screen.getByText(INSPECTOR_HINT)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy' })).not.toBeInTheDocument();
    expect(screen.queryByText('No calculation yet. Press Calculate.')).not.toBeInTheDocument();
  });

  it('has a System / Light / Dark theme switch in the toolbar', () => {
    render(<App />);
    const group = screen.getByRole('group', { name: 'Theme' });
    expect(group.textContent).toBe('SystemLightDark');
  });
});
