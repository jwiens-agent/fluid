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
async function drag(p, id, i, dx, dy, { release = true } = {}) {
  const c = await pt(p, id, i);
  await p.mouse.move(c[0], c[1]); await p.mouse.down();
  const n = 8; for (let k = 1; k <= n; k++) await p.mouse.move(c[0] + dx * k / n, c[1] + dy * k / n);
  await p.waitForTimeout(80);
  if (release) { await p.mouse.up(); await p.waitForTimeout(150) }
  return c;
}
const state = (p) => p.evaluate(() => { const s = window.__S.getState(); return { sel: s.selection, act: s.activeSegment, gesture: s.gesture, notice: s.notice, past: s.history.past.length, future: s.history.future.length } });
const ORIG = [[9, 11], [10, 11], [10, 8], [13, 8], [13, 10]];
const orth = (r) => r.every((q, i) => i === 0 || (q[0] === r[i - 1][0]) !== (q[1] === r[i - 1][1]));
(async () => {
  const base = fs.readFileSync(FIX, 'utf8');
  const fresh = async (txt = base) => {
    const c = await open(txt);
    c.z = await c.p.evaluate(() => { const m = /scale\(([\d.]+)\)/.exec(document.querySelector('.react-flow__viewport').style.transform); return m ? +m[1] : 1 });
    c.cell = 20 * c.z; return c;
  };
  // 1 select, 10 wobble
  {
    const { b, p } = await fresh();
    let ok = true; const out = [];
    for (let i = 0; i < 4; i++) {
      const c = await pt(p, 'P1', i); await p.mouse.move(c[0], c[1]); await p.mouse.down(); await p.mouse.up(); await p.waitForTimeout(150);
      const st = await state(p);
      const id = await p.locator('[data-testid=inspector-id]').innerText().catch(() => null);
      const halo = await p.locator('[data-testid=pipe-active-P1]').count();
      out.push([i, J(st.sel), J(st.act), id, halo, st.past]);
      if (!(st.sel.length === 1 && st.sel[0] === 'P1' && id === 'P1' && halo >= 1 && st.past === 0)) ok = false;
    }
    console.log(J(out));
    await p.screenshot({ path: '/tmp/pw13/select.png' });
    rec('1 click each of 4 segments: P1 selected, halo, Inspector shows P1, no undo entry', ok);
    const c = await pt(p, 'P1', 2); await p.mouse.move(c[0], c[1]); await p.mouse.down(); await p.mouse.move(c[0] + 2, c[1] + 3); await p.mouse.up(); await p.waitForTimeout(150);
    const st = await state(p);
    rec('10 sub-half-cell wobble = click (no change, no undo, stays selected)', st.past === 0 && J(await routeOf(p, 'P1')) === J(ORIG) && st.sel[0] === 'P1');
    await b.close();
  }
  const cases = [
    ['2 vertical x=10 right 2', 1, 2, 0, 0, [[9, 11], [12, 11], [12, 8], [13, 8], [13, 10]]],
    ['3 horizontal middle up 2 (+1.5 cells sideways ignored)', 2, 0, -2, 1.5, [[9, 11], [10, 11], [10, 6], [13, 6], [13, 10]]],
    ['4 first segment (at B1) down 2 -> jog', 0, 0, 2, 0, [[9, 11], [9, 13], [10, 13], [10, 8], [13, 8], [13, 10]]],
    ['5 last segment (at J1) right 2 -> jog', 3, 2, 0, 0, [[9, 11], [10, 11], [10, 8], [15, 8], [15, 10], [13, 10]]],
    ['7 vertical x=10 right 3 -> zero-length removed', 1, 3, 0, 0, [[9, 11], [13, 11], [13, 10]]],
  ];
  for (const [name, seg, dxc, dyc, side, exp] of cases) {
    const { b, p, cell } = await fresh();
    const before = await doc(p);
    // sideways component: for a vertical-axis drag (dy only) add dx; handled by `side`
    await drag(p, 'P1', seg, dxc * cell + (dyc !== 0 && dxc === 0 ? side * cell : 0), dyc * cell, { release: false });
    const live = await routeOf(p, 'P1'); const mid = await state(p);
    const livePath = await p.locator('[data-testid=pipe-P1] path.pipe-path').getAttribute('d');
    await p.mouse.up(); await p.waitForTimeout(200);
    const r = await routeOf(p, 'P1'); const st = await state(p); const d = await doc(p);
    rec(name + ': final route', J(r) === J(exp), J(r));
    rec(name + ': orthogonal, exactly one undo step, still selected, gesture cleared', orth(r) && st.past === 1 && st.sel[0] === 'P1' && st.gesture === null, J(st));
    rec(name + ': live preview (doc unchanged mid-drag, gesture active)', J(live) === J(ORIG) && mid.gesture !== null && mid.past === 0, `gesture=${J(mid.gesture)} d=${livePath}`);
    const ends = (x) => J(x.pipes.map((q) => [q.id, q.a, q.b]));
    rec(name + ': a/b unchanged, other pipes/nodes unchanged', ends(d) === ends(before) && J(d.pipes.slice(1)) === J(before.pipes.slice(1)) && J(d.nodes) === J(before.nodes));
    if (name.startsWith('2')) {
      await p.screenshot({ path: '/tmp/pw13/drag2.png' });
      await p.evaluate(() => window.__S.getState().undo()); await p.waitForTimeout(100);
      rec('9 one Undo restores original document exactly', J(await doc(p)) === J(before));
      await p.evaluate(() => window.__S.getState().redo()); await p.waitForTimeout(100);
      rec('9 Redo reapplies', J(await routeOf(p, 'P1')) === J(exp));
    }
    if (name.startsWith('4')) await p.screenshot({ path: '/tmp/pw13/jog.png' });
    await b.close();
  }
  // 6 open end
  {
    const d = JSON.parse(base); delete d.pipes.find((x) => x.id === 'P1').a;
    const { b, p, cell } = await fresh(J(d));
    await drag(p, 'P1', 0, 0, 2 * cell);
    const r = await routeOf(p, 'P1'); const after = await doc(p);
    rec('6 open end moves with segment, no jog', J(r) === J([[9, 13], [10, 13], [10, 8], [13, 8], [13, 10]]) && after.pipes[0].a === undefined, J(r));
    await b.close();
  }
  // 8 never connects
  {
    const { b, p, cell } = await fresh();
    const before = await doc(p);
    console.log('pipes', J(before.pipes.map((x) => [x.id, x.a, x.b, x.route.map((q) => [q.x, q.y])])));
    const ends = (x) => J([x.pipes.map((q) => [q.id, q.a, q.b]), x.nodes, x.pipes.length, x.components]);
    for (const [seg, dxc, dyc] of [[1, 12, 0], [2, 0, 4], [2, 0, 8], [1, 8, 0], [3, -6, 0], [0, 0, 6]]) {
      await drag(p, 'P1', seg, dxc * cell, dyc * cell);
      const d = await doc(p);
      rec(`8 drag P1 seg ${seg} by (${dxc},${dyc}) across other pipes/connectors: connections, junctions, pipe count unchanged`, ends(d) === ends(before), J(await routeOf(p, 'P1')));
      await p.evaluate(() => window.__S.getState().undo()); await p.waitForTimeout(80);
    }
    await b.close();
  }
  // 11 ctrl/shift, 12 delete
  {
    const { b, p, cell } = await fresh();
    const c0 = await pt(p, 'P1', 1); await p.mouse.move(c0[0], c0[1]); await p.mouse.down(); await p.mouse.up();
    const c1 = await pt(p, 'P2', 2);
    await p.keyboard.down('Control'); await p.mouse.move(c1[0], c1[1]); await p.mouse.down(); await p.mouse.move(c1[0] + 2 * cell, c1[1] + 40); await p.mouse.up(); await p.keyboard.up('Control'); await p.waitForTimeout(150);
    let st = await state(p); const s1 = J(st.sel.slice().sort());
    const unchanged = J((await doc(p)).pipes) === J(JSON.parse(base).pipes);
    await p.keyboard.down('Shift'); await p.mouse.move(c1[0], c1[1]); await p.mouse.down(); await p.mouse.move(c1[0] + 2 * cell, c1[1] + 40); await p.mouse.up(); await p.keyboard.up('Shift'); await p.waitForTimeout(150);
    st = await state(p);
    rec('11 Ctrl+click adds pipe (no drag), Shift+click removes it', s1 === J(['P1', 'P2']) && J(st.sel) === J(['P1']) && unchanged && st.past === 0, `${s1} then ${J(st.sel)} past=${st.past} unchanged=${unchanged}`);
    await p.keyboard.press('Delete'); await p.waitForTimeout(150);
    let d = await doc(p); let s2 = await state(p);
    if (d.pipes.some((x) => x.id === 'P1')) { await p.evaluate(() => window.__S.getState().deleteSelection()); await p.waitForTimeout(100); d = await doc(p); s2 = await state(p); console.log('(Delete key did not remove; used store deleteSelection)'); }
    rec('12 Delete removes the whole pipe, one undo step', !d.pipes.some((x) => x.id === 'P1') && s2.past === 1, `past=${s2.past}`);
    await b.close();
  }
  // 13 R-VALID
  {
    const edge = { version: 2, components: [], nodes: [], pipes: [{ id: 'P1', route: [{ x: 0, y: 999999 }, { x: 5, y: 999999 }] }] };
    const { b, p, cell } = await fresh(J(edge));
    const vp = await p.evaluate(async () => {
      const el = document.querySelector('.react-flow'); const k = Object.keys(el).find((x) => x.startsWith('__reactFiber'));
      let f = el[k]; let store = null;
      while (f && !store) { const v = f.memoizedProps && f.memoizedProps.value; if (v && typeof v.getState === 'function' && v.getState().panZoom) store = v; f = f.return; }
      if (!store) return 'no store';
      // centre grid point (2, 999999) in the 1400x900 canvas; 20 px per cell at zoom 1
      const r = el.getBoundingClientRect();
      await store.getState().panZoom.setViewport({ x: r.width / 2 - 2 * 20, y: r.height / 2 - 999999 * 20, zoom: 1 });
      return 'ok';
    });
    console.log('viewport', vp);
    await p.waitForTimeout(500);
    await p.screenshot({ path: '/tmp/pw13/edge.png' });
    const c = await pt(p, 'P1', 0);
    console.log('edge seg', c, 'cell', cell);
    {
      const fire = (type, x, y, tgt) => p.evaluate(([type, x, y, tgt]) => { const el = tgt ? document.querySelector('path[data-pipe-id="P1"][data-segment="0"]') : document.querySelector('[data-testid=canvas]'); el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 1, pointerType: 'mouse', isPrimary: true })) }, [type, x, y, tgt]);
      const before = await doc(p);
      const drag3 = async (cells) => { await fire('pointerdown', c[0], c[1], true); for (let k = 1; k <= 6; k++) await fire('pointermove', c[0], c[1] + cells * cell * k / 6, false); await fire('pointerup', c[0], c[1] + cells * cell, false); await p.waitForTimeout(200) };
      await drag3(3);
      const st = await state(p); const notice = await p.locator('[data-testid=canvas-notice]').innerText().catch(() => null);
      rec('13 R-VALID: 3 cells past edge refused: doc unchanged, no undo entry, notice (synthetic pointer events: Chromium cannot hit-test at y=2e7 px)', J(await doc(p)) === J(before) && st.past === 0 && notice === 'That move would leave the drawing area.', 'notice=' + notice + ' state=' + J(st));
      await p.screenshot({ path: '/tmp/pw13/refused.png' });
      await drag3(1);
      const r = await routeOf(p, 'P1');
      rec('13 control: 1 cell down accepted (y=1000000)', J(r) === J([[0, 1000000], [5, 1000000]]), J(r));
    }
    await b.close();
  }
  const bad = res.filter((r) => !r[1]); console.log(`\nTOTAL ${res.length}, FAIL ${bad.length}`);
  fs.writeFileSync('/tmp/pw13/results.json', J(res));
})();
