import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { THEME_STORAGE_KEY, initTheme, useTheme } from './theme';
import { ThemeSwitch } from './ThemeSwitch';

type Listener = () => void;
let dark = false;
let listeners: Listener[] = [];
function setOs(next: boolean) {
  dark = next;
  listeners.forEach((l) => l());
}

let cleanup: () => void = () => {};
const realMatchMedia = window.matchMedia;

beforeEach(() => {
  dark = false;
  listeners = [];
  window.localStorage.clear();
  window.matchMedia = ((q: string) => ({
    get matches() {
      return dark;
    },
    media: q,
    addEventListener: (_: string, l: Listener) => listeners.push(l),
    removeEventListener: (_: string, l: Listener) => {
      listeners = listeners.filter((x) => x !== l);
    },
  })) as unknown as typeof window.matchMedia;
});

afterEach(() => {
  cleanup();
  window.matchMedia = realMatchMedia;
  delete document.documentElement.dataset.theme;
});

const theme = () => document.documentElement.dataset.theme;

describe('theme store', () => {
  it('defaults to system and follows a dark OS', () => {
    dark = true;
    cleanup = initTheme();
    expect(useTheme.getState().preference).toBe('system');
    expect(useTheme.getState().resolved).toBe('dark');
    expect(theme()).toBe('dark');
  });

  it('defaults to light when the OS is light', () => {
    cleanup = initTheme();
    expect(useTheme.getState().resolved).toBe('light');
    expect(theme()).toBe('light');
  });

  it('follows live OS changes while on system', () => {
    cleanup = initTheme();
    act(() => setOs(true));
    expect(theme()).toBe('dark');
    expect(useTheme.getState().resolved).toBe('dark');
    act(() => setOs(false));
    expect(theme()).toBe('light');
  });

  it('an explicit override beats the OS and ignores live changes', () => {
    cleanup = initTheme();
    act(() => useTheme.getState().setPreference('dark'));
    expect(theme()).toBe('dark');
    act(() => setOs(true));
    act(() => setOs(false));
    expect(theme()).toBe('dark');
    act(() => useTheme.getState().setPreference('light'));
    act(() => setOs(true));
    expect(theme()).toBe('light');
  });

  it('returning to system re-follows the OS', () => {
    cleanup = initTheme();
    act(() => useTheme.getState().setPreference('light'));
    dark = true;
    act(() => useTheme.getState().setPreference('system'));
    expect(theme()).toBe('dark');
  });

  it('persists the preference and restores it on a fresh init', () => {
    cleanup = initTheme();
    act(() => useTheme.getState().setPreference('dark'));
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    cleanup();
    useTheme.setState({ preference: 'system', resolved: 'light' });
    delete document.documentElement.dataset.theme;
    cleanup = initTheme();
    expect(useTheme.getState().preference).toBe('dark');
    expect(theme()).toBe('dark');
  });

  it('ignores an invalid stored value', () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'purple');
    cleanup = initTheme();
    expect(useTheme.getState().preference).toBe('system');
  });

  it('cleanup removes the OS listener', () => {
    cleanup = initTheme();
    expect(listeners).toHaveLength(1);
    cleanup();
    expect(listeners).toHaveLength(0);
  });
});

describe('ThemeSwitch', () => {
  it('shows System, Light, Dark and switches the theme', async () => {
    cleanup = initTheme();
    const user = userEvent.setup();
    render(createElement(ThemeSwitch));
    const names = screen.getAllByRole('button').map((b) => b.textContent);
    expect(names).toEqual(['System', 'Light', 'Dark']);
    expect(screen.getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Dark' }));
    expect(theme()).toBe('dark');
    expect(screen.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'false');
  });
});
