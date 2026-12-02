const L = require('./lib');
const { rec, fs } = L;
const MODE = process.env.MODE || 'v2'; // v2 = this branch, v1 = release/v1
let seed = 12345;
const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const DIRS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const KEYS = Object.keys(DIRS);

function craft() {
  const base = JSON.parse(fs.readFileSync(L.FIX + 'ac5-bent.json', 'utf8'));
  const comp = (id, type, x, y) => { const c = base.components.find((o) => o.type === type); return { ...JSON.parse(JSON.stringify(c)), id, name: id, position: { x, y } }; };
  base.components = [comp('B1', 'boiler', -6, -6), comp('C1', 'coil', 3, 4), comp('C2', 'coil', 12, 4), comp('C3', 'coil', 21, 4)];
  base.nodes = [{ id: 'J1', position: { x: -3, y: -5 } }, { id: 'J2', position: { x: 7, y: -6 } }, { id: 'J3', position: { x: 0, y: 0 } }];
  base.pipes = [];
  return JSON.stringify(base);
}
// screen positions of all nodes keyed by id (top-left of bounding box) for DOM-based delta checks
async function dom(p) {
  return p.evaluate(() => Object.fromEntries([...document.querySelectorAll('.react-flow__node')].map((n) => { const r = n.getBoundingClientRect(); return [n.getAttribute('data-id'), [r.left, r.top]]; })));
}
async function zoomTo(p, target) {
  const r = await L.canvasRect(p);
  const ox = r.x + r.w / 2, oy = r.y + r.h / 2;
  for (let i = 0; i < 40; i++) {
    const k = (await L.vp(p)).k;
    if (Math.abs(k - target) / target < 0.08) break;
    await p.mouse.move(ox, oy);
    await p.mouse.wheel(0, k < target ? -100 : 100);
    await p.waitForTimeout(120);
  }
  return (await L.vp(p)).k;
}
async function centreOrigin(p) {
  // middle-drag so grid origin sits at canvas centre-ish
  const r = await L.canvasRect(p); const o = await L.gridToScreen(p, 0, 0);
  const tx = r.x + r.w / 2 - 100 - o.x, ty = r.y + r.h / 2 - o.y;
  await p.mouse.move(800, 800); await p.mouse.down({ button: 'middle' }); await p.mouse.move(800 + tx, 800 + ty, { steps: 8 }); await p.mouse.up({ button: 'middle' }); await p.waitForTimeout(150);
}
async function nudgeRun(p, ids, k, label, presses = 100) {
  let bad = 0, firstBad = '', prevented = 0, tally = {};
  const sc0 = await p.evaluate(() => [window.scrollX, window.scrollY]);
  await p.evaluate(() => { window.__dp = []; });
  let cur = await dom(p);
  for (let i = 0; i < presses; i++) {
    const key = KEYS[Math.floor(rnd() * 4)];
    await p.keyboard.press(key);
    await p.waitForTimeout(25);
    const nxt = await dom(p);
    const step = 20 * k;
    const [ex, ey] = DIRS[key];
    for (const id of Object.keys(cur)) {
      const moved = ids.includes(id);
      const dx = (nxt[id][0] - cur[id][0]) / step, dy = (nxt[id][1] - cur[id][1]) / step;
      const exX = moved ? ex : 0, exY = moved ? ey : 0;
      const okk = Math.abs(dx - exX) < 0.02 && Math.abs(dy - exY) < 0.02;
      if (moved) { const kk = `${key}:${+dx.toFixed(2)},${+dy.toFixed(2)}`; tally[kk] = (tally[kk] || 0) + 1; }
      if (!okk) { bad++; if (!firstBad) firstBad = `press#${i + 1} ${key} ${id} moved (${dx.toFixed(2)},${dy.toFixed(2)}) expected (${exX},${exY})`; }
    }
    cur = nxt;
  }
  const dp = await p.evaluate(() => window.__dp.filter((x) => x[0].startsWith('Arrow')));
  prevented = dp.filter((x) => x[1]).length;
  const sc1 = await p.evaluate(() => [window.scrollX, window.scrollY]);
  const noScroll = sc0[0] === sc1[0] && sc0[1] === sc1[1] && sc1[0] === 0 && sc1[1] === 0;
  return { label, bad, firstBad, prevented, arrows: dp.length, noScroll, tally };
}

(async () => {
  const b = await L.launch();
  const out = [];
  for (const target of [0.5, 1, 2]) {
    for (const scen of ['junction-alone', 'component-alone', 'junctions-multi', 'mixed']) {
      let p, ctx;
      if (MODE === 'v2') {
        ({ p, ctx } = await L.load(b, craft()));
      } else {
        ctx = await b.newContext({ viewport: { width: 1400, height: 900 } });
        p = await ctx.newPage();
        await p.goto(L.URL); await p.waitForSelector('.palette');
        await p.evaluate(() => { window.__dp = []; window.addEventListener('keydown', (e) => window.__dp.push([e.key, e.defaultPrevented])); });
      }
      if (MODE === 'v1') {
        // build via palette (viewport-centre placement), each add shifts diagonally
        const slots = [[-300, -150], [0, -200], [300, -150], [-300, 150], [300, 150]];
        const names = ['Junction', 'Junction', 'Junction', 'Boiler', 'Coil'];
        for (let i = 0; i < names.length; i++) {
          await p.locator('.palette button', { hasText: names[i] }).click(); await p.waitForTimeout(100);
          const id = await p.evaluate(() => [...document.querySelectorAll('.react-flow__node')].pop().getAttribute('data-id'));
          const c = await L.centre(p, id);
          await p.mouse.move(c.x, c.y); await p.mouse.down(); await p.mouse.move(c.x + slots[i][0], c.y + slots[i][1], { steps: 8 }); await p.mouse.up(); await p.waitForTimeout(100);
        }
        await p.mouse.click(60 + 1300, 880); await p.waitForTimeout(150);
      }
      const k = await zoomTo(p, target);
      if (MODE === 'v2') await centreOrigin(p);
      await p.waitForTimeout(150);
      const ids = await p.evaluate(() => [...document.querySelectorAll('.react-flow__node')].map((n) => [n.getAttribute('data-id'), n.className.includes('junction')]));
      const J = ids.filter((x) => x[1]).map((x) => x[0]), C = ids.filter((x) => !x[1]).map((x) => x[0]);
      let pick;
      if (scen === 'junction-alone') pick = [J[0]];
      else if (scen === 'component-alone') pick = [C[0]];
      else if (scen === 'junctions-multi') pick = J.slice(0, 3);
      else pick = [J[0], J[1], C[0], C[1] || C[0]].filter((v, i, a) => a.indexOf(v) === i);
      // click each (with Ctrl for additions); junction clicks off-centre
      let firstClick = true;
      for (const id of pick) {
        const c = await L.centre(p, id);
        const off = J.includes(id) ? 6 * k : 0;
        if (!firstClick) await p.keyboard.down('Control');
        await p.mouse.click(c.x - off, c.y - off);
        if (!firstClick) await p.keyboard.up('Control');
        firstClick = false; await p.waitForTimeout(80);
      }
      const selNow = MODE === 'v2' ? await L.sel(p) : await p.evaluate(() => [...document.querySelectorAll('.react-flow__node.selected')].map((n) => n.getAttribute('data-id')).sort());
      const sel = selNow;
      const res = await nudgeRun(p, MODE === 'v2' ? sel : sel, k, `${scen} @k=${k.toFixed(2)}`);
      // v2: also verify the stored doc deltas are integers (not only DOM)
      let integerDoc = '';
      if (MODE === 'v2') {
        const d = await L.doc(p); const pp = L.pos(d);
        integerDoc = Object.values(pp).every((v) => v.every(Number.isInteger)) ? 'all-integer' : 'NON-INTEGER';
      }
      const ok = res.bad === 0 && res.noScroll && res.prevented === res.arrows;
      rec(`${MODE} P2-5 100 arrows ${res.label} sel=${sel.join('+')}`, MODE === 'v2' ? ok && integerDoc === 'all-integer' : ok, `bad=${res.bad} prevented=${res.prevented}/${res.arrows} noScroll=${res.noScroll} ${integerDoc} ${res.firstBad} tally=${JSON.stringify(res.tally)}`);
      await ctx.close();
    }
  }
  await b.close();
  fs.writeFileSync(`/tmp/pw10/results3-${MODE}.json`, JSON.stringify(L.results, null, 1));
  console.log(`TOTAL ${L.results.length} FAIL ${L.results.filter((x) => !x[1]).length}`);
})();
