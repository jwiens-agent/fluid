/**
 * Theme store (docs/PLAN.md 16.13, E15). The preference (`system` | `light`
 * | `dark`) is persisted in localStorage key `fluid.theme`. `system` follows
 * `matchMedia('(prefers-color-scheme: dark)')`, including live changes. The
 * resolved theme is written to `document.documentElement.dataset.theme`.
 * React Flow `colorMode` wiring is done elsewhere (P2-T9) via `useTheme`.
 */
import { create } from 'zustand';

export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'fluid.theme';
const QUERY = '(prefers-color-scheme: dark)';

export interface ThemeState {
  preference: ThemePreference;
  resolved: ResolvedTheme;
  setPreference: (p: ThemePreference) => void;
}

function systemQuery(): MediaQueryList | null {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(QUERY)
    : null;
}

function systemTheme(): ResolvedTheme {
  return systemQuery()?.matches ? 'dark' : 'light';
}

function readPreference(): ThemePreference {
  try {
    const v = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (v === 'system' || v === 'light' || v === 'dark') return v;
  } catch {
    /* storage unavailable: fall back to system */
  }
  return 'system';
}

function resolve(p: ThemePreference): ResolvedTheme {
  return p === 'system' ? systemTheme() : p;
}

function apply(resolved: ResolvedTheme): void {
  if (typeof document !== 'undefined') document.documentElement.dataset.theme = resolved;
}

export const useTheme = create<ThemeState>((set) => ({
  preference: 'system',
  resolved: 'light',
  setPreference: (preference) => {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, preference);
    } catch {
      /* ignore: preference still applies for this session */
    }
    const resolved = resolve(preference);
    apply(resolved);
    set({ preference, resolved });
  },
}));

/**
 * Read the stored preference, apply it, and subscribe to OS changes.
 * Returns a cleanup function. Safe to call more than once (tests).
 */
export function initTheme(): () => void {
  const preference = readPreference();
  const resolved = resolve(preference);
  apply(resolved);
  useTheme.setState({ preference, resolved });

  const mq = systemQuery();
  if (!mq) return () => {};
  const onChange = () => {
    if (useTheme.getState().preference !== 'system') return;
    const next = systemTheme();
    apply(next);
    useTheme.setState({ resolved: next });
  };
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
}
