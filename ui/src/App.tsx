/**
 * App shell (section 6 of `docs/PLAN.md`): a toolbar on top (Calculate
 * button + status, drawing menu), a canvas in the centre with a palette,
 * and a right side panel with tabs Inspector | JSON | Issues. T1 mounts a
 * placeholder from every UI module listed in `docs/PLAN.md` section 7;
 * later tasks wire real behaviour into these same files.
 */
import './App.css';
import { Canvas } from './canvas/Canvas';
import { Palette } from './canvas/Palette';
import { DrawingMenu } from './storage/DrawingMenu';
import { usePersistence } from './storage/persistence';
import { Inspector } from './inspector/Inspector';
import { JsonView } from './json/JsonView';
import { CalculateButton } from './results/CalculateButton';
import { IssuesPanel } from './results/IssuesPanel';

function App() {
  usePersistence();

  return (
    <div className="app">
      <header className="toolbar">
        <h1>fluid</h1>
        <CalculateButton />
        <DrawingMenu />
      </header>
      <main className="workspace">
        <Palette />
        <Canvas />
        <aside className="side-panel">
          <Inspector />
          <JsonView />
          <IssuesPanel />
        </aside>
      </main>
    </div>
  );
}

export default App;
