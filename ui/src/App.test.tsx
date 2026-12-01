// App shell smoke test (T1 acceptance criterion, section 11).
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import App from './App';

describe('App', () => {
  it('renders the shell with the toolbar and side panel', () => {
    render(<App />);
    expect(screen.getByRole('heading', { name: 'fluid' })).toBeInTheDocument();
    expect(screen.getByText('Canvas placeholder (T9)')).toBeInTheDocument();
    expect(screen.getByText('Palette placeholder (T9)')).toBeInTheDocument();
    expect(screen.getByText('Inspector placeholder (T10)')).toBeInTheDocument();
    expect(screen.getByText('JSON view placeholder (T10)')).toBeInTheDocument();
    expect(screen.getByText('Issues panel placeholder (T12)')).toBeInTheDocument();
  });
});
