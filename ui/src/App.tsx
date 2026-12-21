/**
 * App shell (section 6 of `docs/PLAN.md`): a toolbar on top (Calculate
 * button + status, drawing menu), a canvas in the centre with a palette,
 * and a right side panel with tabs Inspector | JSON | Issues | Coils (n). T1 mounts a
 * placeholder from every UI module listed in `docs/PLAN.md` section 7;
 * later tasks wire real behaviour into these same files.
 */
import { useEffect, useState, type ReactNode } from 'react';
import './App.css';
import { CoilsTab, CoilsTabLabel } from './coils/CoilsTab';
import { Canvas } from './canvas/Canvas';
import { Palette } from './canvas/Palette';
import { DrawingMenu } from './storage/DrawingMenu';
import { usePersistence } from './storage/persistence';
import { Inspector } from './inspector/Inspector';
import { JsonView } from './json/JsonView';
import { ViewSwitch } from './canvas/ViewSwitch';
import { CalculateButton } from './results/CalculateButton';
import { IssuesPanel } from './results/IssuesPanel';
import { ThemeSwitch } from './theme/ThemeSwitch';
import { initTheme } from './theme/theme';
import { bindPrefsCss } from './prefs/prefs';
import { ResultsToggle } from './prefs/ResultsToggle';
import { PrefsButton } from './prefs/PrefsButton';

type SideTab = 'inspector' | 'json' | 'issues' | 'coils';

const SIDE_TABS: { id: SideTab; label: ReactNode }[] = [
  { id: 'inspector', label: 'Inspector' },
  { id: 'json', label: 'JSON' },
  { id: 'issues', label: 'Issues' },
  { id: 'coils', label: <CoilsTabLabel /> },
];

function App() {
  usePersistence();
  useEffect(() => initTheme(), []);
  useEffect(() => bindPrefsCss(document.documentElement), []);
  const [tab, setTab] = useState<SideTab>('inspector');

  return (
    <div className="app">
      <header className="toolbar">
        <h1>fluid</h1>
        <ViewSwitch />
        <CalculateButton />
        <ResultsToggle />
        <DrawingMenu />
        <ThemeSwitch />
        <PrefsButton />
      </header>
      <main className="workspace">
        <Palette />
        <Canvas />
        <aside className="side-panel">
          <div role="tablist" aria-label="Side panel" className="tabs">
            {SIDE_TABS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                role="tab"
                id={`tab-${id}`}
                aria-selected={tab === id}
                aria-controls={`panel-${id}`}
                className={tab === id ? 'tab active' : 'tab'}
                onClick={() => setTab(id)}
              >
                {label}
              </button>
            ))}
          </div>
          <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
            {tab === 'inspector' && <Inspector />}
            {tab === 'json' && <JsonView />}
            {tab === 'issues' && <IssuesPanel />}
            {tab === 'coils' && <CoilsTab />}
          </div>
        </aside>
      </main>
    </div>
  );
}

export default App;
