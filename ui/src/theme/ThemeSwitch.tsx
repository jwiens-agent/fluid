/** Three-way System / Light / Dark control for the toolbar (16.13). */
import { useTheme, type ThemePreference } from './theme';

const OPTIONS: { id: ThemePreference; label: string }[] = [
  { id: 'system', label: 'System' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
];

export function ThemeSwitch() {
  const preference = useTheme((s) => s.preference);
  const setPreference = useTheme((s) => s.setPreference);
  return (
    <div role="group" aria-label="Theme" className="theme-switch">
      {OPTIONS.map(({ id, label }) => (
        <button
          key={id}
          type="button"
          aria-pressed={preference === id}
          className={preference === id ? 'theme-option active' : 'theme-option'}
          onClick={() => setPreference(id)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
