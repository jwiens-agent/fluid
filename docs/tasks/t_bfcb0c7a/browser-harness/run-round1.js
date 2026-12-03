// Round 1 browser checks: Esc / Ctrl+Z during a segment drag must cancel with nothing committed.
const { chromium } = require('playwright-core');
const fs = require('fs');
const URL = process.env.URL || 'http://127.0.0.1:15131/';
const FIX = process.env.FIX || '/Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_bfcb0c7a/schema/examples/v2/valid/ac5-bent.json';
const res = [];
const rec = (n, ok, d = '') => { res.push([n, ok, d]); console.log((ok ? 'PASS ' : 'FAIL ') + n + (d ? '  ' + d : '')) };
const J = (x) => JSON.stringify(x);
async function open(docStr) {
  const b = await chromium.launch({ executablePath: '/opt/playwright/chromium-1255/chrome-linux-arm64/chrome', args: ['--no-sandbox'] });
  const p = await (await b.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await p.goto(URL);
  await p.evaluate(([k, s]) => localStorage.setItem(k, s), ['fluid.drawing.v2', docStr]);
  await p.reload(); await p.waitForSelector('[data-testid=canvas]'); await p.waitForTimeout(600);
  await p.evaluate(async () => { window.__S = (await import('/src/store.ts')).useFluidStore });
  return { b, p };
}
const doc = (p) => p.evaluate(() => JSON.parse(JSON.stringify(window.__S.getState().doc)));
const routeOf = async (p, id) => (await doc(p)).pipes.find((x) => x.id === id).route.map((q) => [q.x, q.y]);
const pt = (p, id, i) => p.evaluate(([id, i]) => { const e = document.querySelector(`path[data-pipe-id="${id}"][data-segment="${i}"]`); if (!e) return null; const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] }, [id, i]);
const state = (p) => p.evaluate(() => { const s = window.__S.getState(); return { sel: s.selection, act: s.activeSegment, gesture: s.gesture, notice: s.notice, past: s.history.past.length, future: s.history.future.length } });
const ORIG = [[9, 11], [10, 11], [10, 8], [13, 8], [13, 10]];
const MOVED = [[9, 11], [12, 11], [12, 8], [13, 8], [13, 10]];
(async () => {
  const base = fs.readFileSync(FIX, 'utf8');
  const fresh = async () => { const c = await open(base); const z = await c.p.evaluate(() => { const m = /scale\(([\d.]+)\)/.exec(document.querySelector('.react-flow__viewport').style.transform); return m ? +m[1] : 1 }); c.cell = 20 * z; return c };
  const previewD = (p) => p.locator('[data-testid=pipe-P1] path.pipe-path').getAttribute('d');
  async function moveBy(p, c, dx, dy) { for (let k = 1; k <= 6; k++) await p.mouse.move(c[0] + dx * k / 6, c[1] + dy * k / 6); await p.waitForTimeout(80) }
  async function commitFirst(p, cell) { const c = await pt(p, 'P1', 1); await p.mouse.move(c[0], c[1]); await p.mouse.down(); await moveBy(p, c, 2 * cell, 0); await p.mouse.up(); await p.waitForTimeout(200) }
  // R1
  { const { b, p, cell } = await fresh(); const d0 = await previewD(p); const before = await doc(p);
    const c = await pt(p, 'P1', 1); await p.mouse.move(c[0], c[1]); await p.mouse.down(); await moveBy(p, c, 2 * cell, 0);
    rec('R1 precondition: drag active, preview moved', (await state(p)).gesture !== null && (await previewD(p)) !== d0);
    await p.keyboard.press('Escape'); await p.waitForTimeout(100);
    const e = await state(p);
    rec('R1 Esc clears gesture, preview gone', e.gesture === null && (await previewD(p)) === d0, J(e));
    await p.mouse.up(); await p.waitForTimeout(200);
    const st = await state(p);
    rec('R1 release after Esc: route unchanged, no history, no notice', J(await doc(p)) === J(before) && st.past === 0 && st.notice === null && st.gesture === null, J(st));
    await b.close(); }
  // R2
  { const { b, p, cell } = await fresh(); const d0 = await previewD(p); const before = await doc(p);
    const c = await pt(p, 'P1', 1); await p.mouse.move(c[0], c[1]); await p.mouse.down(); await moveBy(p, c, 2 * cell, 0);
    await p.keyboard.press('Escape'); await p.waitForTimeout(100);
    await p.mouse.move(c[0] + 2 * cell + 1, c[1]); await p.waitForTimeout(80);
    rec('R2 move after Esc: preview does not return', (await previewD(p)) === d0 && (await state(p)).gesture === null);
    await p.mouse.move(c[0] + 3 * cell, c[1]); await p.mouse.up(); await p.waitForTimeout(200);
    const st = await state(p);
    rec('R2 release: nothing committed', J(await doc(p)) === J(before) && st.past === 0 && st.notice === null, J(st));
    const c2 = await pt(p, 'P1', 1); await p.mouse.move(c2[0], c2[1]); await p.mouse.down(); await moveBy(p, c2, 2 * cell, 0); await p.mouse.up(); await p.waitForTimeout(200);
    rec('R2b fresh drag after cancel commits exactly once', J(await routeOf(p, 'P1')) === J(MOVED) && (await state(p)).past === 1);
    await b.close(); }
  // R3 undo mid-drag
  { const { b, p, cell } = await fresh();
    await commitFirst(p, cell); const st1 = await state(p);
    const c3 = await pt(p, 'P1', 2); await p.mouse.move(c3[0], c3[1]); await p.mouse.down(); await moveBy(p, c3, 0, -2 * cell);
    const mid = await state(p);
    await p.keyboard.press('Control+z'); await p.waitForTimeout(150);
    const au = await state(p); const docUndo = await doc(p);
    await p.mouse.move(c3[0], c3[1] - 2 * cell - 3); await p.mouse.up(); await p.waitForTimeout(200);
    const fin = await state(p); const docFin = await doc(p);
    rec('R3 precondition: first drag committed, second drag active', st1.past === 1 && mid.gesture !== null, J(mid));
    rec('R3 Ctrl+Z mid-drag undid first drag, gesture cleared', J(docUndo.pipes[0].route.map((q) => [q.x, q.y])) === J(ORIG) && au.gesture === null, J(au));
    rec('R3 release: doc equals undone doc, no other segment moved, history unchanged', J(docFin) === J(docUndo) && fin.past === 0 && fin.future === 1 && fin.notice === null, J(fin));
    await b.close(); }
  // R3b Ctrl+Z before any move
  { const { b, p, cell } = await fresh();
    await commitFirst(p, cell);
    const c3 = await pt(p, 'P1', 2); await p.mouse.move(c3[0], c3[1]); await p.mouse.down(); await p.keyboard.press('Control+z'); await p.waitForTimeout(100);
    const docUndo = await doc(p);
    await moveBy(p, c3, 0, -2 * cell); await p.mouse.up(); await p.waitForTimeout(200);
    const st = await state(p);
    rec('R3b Ctrl+Z after press before move: move+release commits nothing', J(await doc(p)) === J(docUndo) && st.past === 0, J(st));
    await b.close(); }
  // R4 control
  { const { b, p, cell } = await fresh(); await commitFirst(p, cell);
    rec('R4 control: no Esc gives exactly one undo step', (await state(p)).past === 1 && J(await routeOf(p, 'P1')) === J(MOVED));
    await p.keyboard.press('Control+z'); await p.waitForTimeout(100);
    rec('R4 one Ctrl+Z restores original', J(await routeOf(p, 'P1')) === J(ORIG));
    await b.close(); }
  const f = res.filter((r) => !r[1]).length; console.log('TOTAL', res.length, 'FAIL', f); process.exit(f ? 1 : 0);
})();
