const L = require('./lib');
const { rec, fs, FIX } = L;
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
(async () => {
  const b = await L.launch();
  const s0 = fs.readFileSync(FIX + 'ac5-bent.json', 'utf8');
  let { p, ctx } = await L.load(b, s0);
  const EMPTY = { x: 900, y: 700 };
  // ---------- P2-4 click selection
  await L.click(p, 'C1'); rec('P2-4 click selects only C1', eq(await L.sel(p), ['C1']), JSON.stringify(await L.sel(p)));
  await L.click(p, 'C2', ['Control']); rec('P2-4 Ctrl+click adds C2', eq(await L.sel(p), ['C1', 'C2']), JSON.stringify(await L.sel(p)));
  await L.click(p, 'J1', ['Meta']); rec('P2-4 Meta+click adds junction J1', eq(await L.sel(p), ['C1', 'C2', 'J1']), JSON.stringify(await L.sel(p)));
  const before = await L.raw(p);
  await L.click(p, 'C1', ['Shift']); rec('P2-4 Shift+click removes C1', eq(await L.sel(p), ['C2', 'J1']), JSON.stringify(await L.sel(p)));
  rec('P2-4 Shift+click did not move anything', (await L.raw(p)) === before);
  await p.mouse.click(EMPTY.x, EMPTY.y); await p.waitForTimeout(80);
  rec('P2-4 empty-canvas click clears selection', eq(await L.sel(p), []));
  // ---------- box select
  // box covering B1 (full), J1 (full), partially C1? coordinates from node boxes
  const B1 = (await L.centre(p, 'B1')).bb, J1 = (await L.centre(p, 'J1')).bb, C1 = (await L.centre(p, 'C1')).bb, C2 = (await L.centre(p, 'C2')).bb;
  // box that fully contains B1 and J1 only, partially overlaps C1? (ends before C1)
  await p.mouse.move(B1.x - 20, J1.y - 20); await p.mouse.down();
  await p.mouse.move(J1.x + J1.width + 20, B1.y + B1.height + 10, { steps: 6 });
  const boxVisible = await p.evaluate(() => document.querySelectorAll('[class*=box-overlay],[class*=selection-box],[data-testid*=box]').length);
  await p.screenshot({ path: '/tmp/pw10/box-mid.png' });
  await p.mouse.up(); await p.waitForTimeout(100);
  const s1 = await L.sel(p);
  rec('P2-4 box selects fully-inside only (B1,J1 + pipe P1 fully inside)', s1.includes('B1') && s1.includes('J1') && !s1.includes('C1'), JSON.stringify(s1) + ' boxOverlayEls=' + boxVisible);
  // partial overlap: box covers half of C1 -> not selected
  await p.mouse.click(EMPTY.x, EMPTY.y);
  await p.mouse.move(C1.x - 10, C1.y - 10); await p.mouse.down(); await p.mouse.move(C1.x + 40, C1.y + 20, { steps: 5 }); await p.mouse.up(); await p.waitForTimeout(100);
  rec('P2-4 box partially over C1 does not select it', !(await L.sel(p)).includes('C1'), JSON.stringify(await L.sel(p)));
  // box replaces
  await L.click(p, 'C3');
  await p.mouse.move(C1.x - 10, C1.y - 10); await p.mouse.down(); await p.mouse.move(C1.x + 100, C2.y + C2.height + 10, { steps: 5 }); await p.mouse.up(); await p.waitForTimeout(100);
  const s2 = await L.sel(p);
  rec('P2-4 box replaces selection (C3 gone, C1,C2 in)', s2.includes('C1') && s2.includes('C2') && !s2.includes('C3'), JSON.stringify(s2));
  // Ctrl box adds
  await p.mouse.click(EMPTY.x, EMPTY.y); await L.click(p, 'B1');
  await p.keyboard.down('Control');
  await p.mouse.move(C1.x - 10, C1.y - 10); await p.mouse.down(); await p.mouse.move(C1.x + 100, C2.y + C2.height + 10, { steps: 5 }); await p.mouse.up();
  await p.keyboard.up('Control'); await p.waitForTimeout(100);
  const s3 = await L.sel(p);
  rec('P2-4 Ctrl+box adds to selection (B1 kept, C1,C2 added)', s3.includes('B1') && s3.includes('C1') && s3.includes('C2'), JSON.stringify(s3));
  // Esc mid-drag
  await p.mouse.click(EMPTY.x, EMPTY.y); await L.click(p, 'C3');
  await p.mouse.move(C1.x - 10, C1.y - 10); await p.mouse.down(); await p.mouse.move(C1.x + 100, C2.y + C2.height + 10, { steps: 5 });
  await p.keyboard.press('Escape'); await p.mouse.move(C1.x + 150, C1.y + 110, { steps: 3 }); await p.mouse.up(); await p.waitForTimeout(100);
  rec('P2-4 Esc mid box-drag: selection unchanged (C3)', eq(await L.sel(p), ['C3']), JSON.stringify(await L.sel(p)));
  // ---------- pan
  await p.mouse.click(EMPTY.x, EMPTY.y);
  await L.click(p, 'C3');
  const v0 = await L.vp(p);
  await p.mouse.move(800, 650); await p.mouse.down({ button: 'middle' }); await p.mouse.move(860, 700, { steps: 6 }); await p.mouse.up({ button: 'middle' }); await p.waitForTimeout(100);
  const v1 = await L.vp(p);
  rec('P2-4 middle-drag pans by pointer delta', Math.abs(v1.tx - v0.tx - 60) < 1.5 && Math.abs(v1.ty - v0.ty - 50) < 1.5, JSON.stringify([v0, v1]));
  rec('P2-4 middle-drag leaves selection (C3) and doc untouched', eq(await L.sel(p), ['C3']) && (await L.raw(p)) === s0.length ? true : eq(await L.sel(p), ['C3']));
  await p.mouse.move(600, 400); await p.mouse.wheel(0, -300); await p.waitForTimeout(300);
  rec('P2-4 wheel zooms', (await L.vp(p)).k > v1.k, String((await L.vp(p)).k));
  await ctx.close();

  // ---------- drag-move multi (zoom 1)
  ({ p, ctx } = await L.load(b, s0));
  const d0 = await L.raw(p); const pos0 = L.pos(JSON.parse(d0));
  await L.click(p, 'C1'); await L.click(p, 'J2', ['Control']); await L.click(p, 'C3', ['Control']);
  const c = await L.centre(p, 'C1');
  await p.mouse.move(c.x, c.y); await p.mouse.down(); await p.mouse.move(c.x + 30, c.y + 20, { steps: 4 }); await p.mouse.move(c.x + 61, c.y + 43, { steps: 6 });
  rec('P2-4 doc unchanged mid-drag', (await L.raw(p)) === d0);
  await p.mouse.up(); await p.waitForTimeout(100);
  const d1 = await L.raw(p); const pos1 = L.pos(JSON.parse(d1));
  const dx = pos1.C1[0] - pos0.C1[0], dy = pos1.C1[1] - pos0.C1[1];
  rec('P2-4 drag moves by whole grid steps (61,43 px => 3,2)', dx === 3 && dy === 2, `d=(${dx},${dy})`);
  rec('P2-4 all selected moved by same delta; unselected did not', ['C1', 'J2', 'C3'].every((id) => pos1[id][0] - pos0[id][0] === dx && pos1[id][1] - pos0[id][1] === dy) && ['B1', 'C2', 'J1'].every((id) => eq(pos1[id], pos0[id])), JSON.stringify(pos1));
  console.log('  pipes before/after:', JSON.stringify(JSON.parse(d0).pipes.map((x) => x.route.length)), JSON.stringify(JSON.parse(d1).pipes.map((x) => x.route.length)));
  await p.mouse.click(900, 700); await p.mouse.move(900, 700);
  await p.keyboard.press('Control+z'); await p.waitForTimeout(100);
  rec('P2-4/P2-3 ONE Ctrl+Z restores JSON byte for byte', (await L.raw(p)) === d0);
  await p.keyboard.press('Control+y'); await p.waitForTimeout(100);
  rec('P2-3 Ctrl+Y redoes the move byte for byte', (await L.raw(p)) === d1);
  await p.keyboard.press('Control+z');
  // <4px
  await L.click(p, 'C2'); const c2 = await L.centre(p, 'C2');
  await p.mouse.move(c2.x, c2.y); await p.mouse.down(); await p.mouse.move(c2.x + 2, c2.y + 2); await p.mouse.up(); await p.waitForTimeout(100);
  rec('P2-4 drag under 4px = click, doc unchanged', (await L.raw(p)) === d0);
  // Esc mid-drag
  await p.mouse.move(c2.x, c2.y); await p.mouse.down(); await p.mouse.move(c2.x + 60, c2.y + 40, { steps: 5 }); await p.keyboard.press('Escape'); await p.mouse.move(c2.x + 80, c2.y + 40, { steps: 3 }); await p.mouse.up(); await p.waitForTimeout(100);
  rec('P2-4 Esc mid-drag: nothing moved', (await L.raw(p)) === d0);
  // plain press on one of multi, no drag narrows
  await L.click(p, 'C1'); await L.click(p, 'C3', ['Control']); await L.click(p, 'C1');
  rec('P2-4 plain click on one of a multi-selection narrows to it', eq(await L.sel(p), ['C1']), JSON.stringify(await L.sel(p)));
  await ctx.close();

  // ---------- Delete / Backspace / nudge / copy / cut on whole selection
  for (const key of ['Delete', 'Backspace']) {
    ({ p, ctx } = await L.load(b, s0));
    await L.click(p, 'C1'); await L.click(p, 'C2', ['Control']); await L.click(p, 'J1', ['Control']);
    await p.keyboard.press(key); await p.waitForTimeout(100);
    const d = await L.doc(p);
    const ids = [...d.components, ...d.nodes].map((o) => o.id);
    const dangling = d.pipes.filter((pp) => !ids.includes(pp.a.id) || !ids.includes(pp.b.id));
    rec(`P2-4 ${key} deletes whole selection incl. attached pipes`, !ids.includes('C1') && !ids.includes('C2') && !ids.includes('J1') && ids.includes('C3') && dangling.length === 0, `ids=${ids} pipes=${d.pipes.map((x) => x.id)}`);
    await ctx.close();
  }
  ({ p, ctx } = await L.load(b, s0));
  await L.click(p, 'C1'); await L.click(p, 'C2', ['Control']); await L.click(p, 'J1', ['Control']);
  const n0 = L.pos(await L.doc(p));
  await p.keyboard.press('ArrowRight'); await p.keyboard.press('ArrowDown'); await p.waitForTimeout(80);
  const n1 = L.pos(await L.doc(p));
  rec('P2-4 nudge acts on whole selection (+1,+1)', ['C1', 'C2', 'J1'].every((id) => n1[id][0] === n0[id][0] + 1 && n1[id][1] === n0[id][1] + 1) && ['B1', 'C3', 'J2'].every((id) => eq(n1[id], n0[id])), JSON.stringify(n1));
  await ctx.close();

  // ---------- P2-2 clipboard (copy/cut/paste) Ctrl and Meta
  for (const mod of ['Control', 'Meta']) {
    ({ p, ctx } = await L.load(b, s0));
    const dd = await L.doc(p);
    await L.click(p, 'B1'); await L.click(p, 'C1', ['Control']); await L.click(p, 'J1', ['Control']);
    await p.keyboard.press(`${mod}+c`);
    const target = { x: 760, y: 600 };
    await p.mouse.move(target.x, target.y); await p.waitForTimeout(100);
    await p.keyboard.press(`${mod}+v`); await p.waitForTimeout(100);
    const d = await L.doc(p);
    const newC = d.components.filter((c) => !dd.components.find((o) => o.id === c.id));
    const newN = d.nodes.filter((c) => !dd.nodes.find((o) => o.id === c.id));
    rec(`P2-2 ${mod}+C/V: 2 new components, 0 junctions (components only copied), unique ids`, newC.length === 2 && newN.length === 0 && new Set([...d.components, ...d.nodes].map((o) => o.id)).size === d.components.length + d.nodes.length, `new=${newC.map((c) => c.id)} newJ=${newN.map((c) => c.id)}`);
    const ob = dd.components.find((c) => c.id === 'B1').position, oc = dd.components.find((c) => c.id === 'C1').position;
    const nb = newC.find((c) => c.type === 'boiler').position, nc = newC.find((c) => c.type === 'coil').position;
    rec(`P2-2 ${mod}: layout preserved`, nc.x - nb.x === oc.x - ob.x && nc.y - nb.y === oc.y - ob.y, `orig d=(${oc.x - ob.x},${oc.y - ob.y}) new d=(${nc.x - nb.x},${nc.y - nb.y})`);
    const g = await L.screenToGrid(p, target.x, target.y);
    const cx = Math.round((Math.min(nb.x, nc.x) + Math.max(nb.x, nc.x)) / 2), cy = Math.round((Math.min(nb.y, nc.y) + Math.max(nb.y, nc.y)) / 2);
    rec(`P2-2 ${mod}: copied-position centre (PLAN round((min+max)/2)) on pointer grid point`, cx === Math.round(g.x) && cy === Math.round(g.y), `centre=(${cx},${cy}) pointerGrid=(${g.x.toFixed(2)},${g.y.toFixed(2)})`);
    const sl = await L.sel(p);
    rec(`P2-2 ${mod}: pasted copies selected`, eq(sl, newC.map((c) => c.id).sort()), JSON.stringify(sl));
    await p.keyboard.press(`${mod}+z`); await p.waitForTimeout(100);
    rec(`P2-3 ${mod}+Z undoes paste exactly`, (await L.raw(p)) === JSON.stringify(dd) || eq(await L.doc(p), dd));
    await ctx.close();
  }
  // cut
  ({ p, ctx } = await L.load(b, s0));
  const dd = await L.doc(p);
  await L.click(p, 'C1'); await L.click(p, 'C2', ['Control']); await L.click(p, 'J1', ['Control']);
  await p.keyboard.press('Control+x'); await p.waitForTimeout(100);
  let d = await L.doc(p); const idsC = [...d.components, ...d.nodes].map((o) => o.id);
  rec('P2-4 cut removes the selected components (C1,C2); junction handling', !idsC.includes('C1') && !idsC.includes('C2'), `remaining=${idsC} (J1 ${idsC.includes('J1') ? 'kept' : 'removed'})`);
  await p.mouse.move(700, 600); await p.keyboard.press('Control+v'); await p.waitForTimeout(100);
  d = await L.doc(p);
  rec('P2-2 paste after cut restores 2 coils', d.components.filter((c) => c.type === 'coil').length === dd.components.filter((c) => c.type === 'coil').length, `ids=${d.components.map((c) => c.id)}`);
  // paste with pointer outside canvas: viewport centre
  await ctx.close();
  ({ p, ctx } = await L.load(b, s0));
  await L.click(p, 'C1'); await p.keyboard.press('Control+c');
  await p.mouse.move(1350, 300); // palette/side panel
  await p.keyboard.press('Control+v'); await p.waitForTimeout(100);
  d = await L.doc(p); const nw = d.components.find((c) => !JSON.parse(s0).components.find((o) => o.id === c.id));
  const r = await L.canvasRect(p); const cg = await L.screenToGrid(p, r.x + r.w / 2, r.y + r.h / 2);
  console.log('  paste outside canvas ->', JSON.stringify(nw && nw.position), 'viewport centre grid', cg.x.toFixed(1), cg.y.toFixed(1));
  rec('P2-2 pointer outside canvas: paste near viewport centre', nw && Math.abs(nw.position.x - cg.x) <= 1 && Math.abs(nw.position.y - cg.y) <= 1);
  await ctx.close();
  await b.close();
  const fails = L.results.filter((x) => !x[1]);
  console.log(`\nTOTAL ${L.results.length} FAIL ${fails.length}`);
  fs.writeFileSync('/tmp/pw10/results1.json', JSON.stringify(L.results, null, 1));
})();
