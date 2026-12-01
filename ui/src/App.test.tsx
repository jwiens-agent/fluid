// App shell smoke test (T1 acceptance criterion, section 11).
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';

describe('App', () => {
  it('renders the three side-panel tabs with Inspector selected', () => {
    render(<App />);
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['Inspector', 'JSON', 'Issues']);
    expect(screen.getByRole('tab', { name: 'Inspector' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'JSON' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tab', { name: 'Issues' })).toHaveAttribute('aria-selected', 'false');
  });

  it('shows one panel at a time when switching tabs', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('tab', { name: 'JSON' }));
    expect(screen.getByText('JSON view placeholder (T10)')).toBeInTheDocument();
    expect(screen.queryByText('Inspector placeholder (T10)')).not.toBeInTheDocument();
    expect(screen.queryByText('Issues panel placeholder (T12)')).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'JSON' })).toHaveAttribute('aria-selected', 'true');

    await user.click(screen.getByRole('tab', { name: 'Issues' }));
    expect(screen.getByText('Issues panel placeholder (T12)')).toBeInTheDocument();
    expect(screen.queryByText('JSON view placeholder (T10)')).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Inspector' }));
    expect(screen.getByText('Inspector placeholder (T10)')).toBeInTheDocument();
    expect(screen.queryByText('Issues panel placeholder (T12)')).not.toBeInTheDocument();
  });

  it('renders the shell with the toolbar, canvas and Inspector panel by default', () => {
    render(<App />);
    expect(screen.getByRole('heading', { name: 'fluid' })).toBeInTheDocument();
    expect(screen.getByText('Canvas placeholder (T9)')).toBeInTheDocument();
    expect(screen.getByText('Palette placeholder (T9)')).toBeInTheDocument();
    expect(screen.getByText('Inspector placeholder (T10)')).toBeInTheDocument();
    expect(screen.queryByText('JSON view placeholder (T10)')).not.toBeInTheDocument();
    expect(screen.queryByText('Issues panel placeholder (T12)')).not.toBeInTheDocument();
  });
});
