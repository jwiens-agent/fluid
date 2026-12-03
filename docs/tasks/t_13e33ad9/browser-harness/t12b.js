const L = require('./lib');
const res = []; const rec = (n, ok, d = '') => { res.push(ok); console.log((ok ? 'PASS ' : 'FAIL ') + n + (d ? '  ' + d : '')) };
const setup = async () => {
  const c = await L.open();
  await c.place('Boiler', 150, 300); await c.place('Coil', 600, 200); await c.place('Coil', 600, 330); await c.place('Coil', 600, 460);
  await c.pal('Pipe').click(); await c.p.waitForTimeout(200);
  c.P = {}; for (const i of ['B1','C1','C2','C3']) for (const w of ['in','out']) c.P[i+w] = await c.port(i, w);
  return c;
};
(async () => {
  // ---- P2-7
  {
    const c = await setup(); const { p, P, click } = c;
    for (const pt of [P.B1out, [491,348], [491,248], P.C1in]) await click(...pt);
    const d0 = await c.doc(); const first = JSON.stringify(d0.pipes[0]);
    for (const pt of [P.C2in, [571,388], [571,300], [411,300], [411,420], [233,420], P.B1in]) await click(...pt);
    let d = await c.doc();
    console.log(JSON.stringify(d.pipes.map(x => [x.id, x.a, x.b])), JSON.stringify(d.nodes));
    rec('P2-7 crossing without click: 0 junctions', d.nodes.length === 0);
    rec('P2-7 crossing: 2 pipes, first unchanged', d.pipes.length === 2 && JSON.stringify(d.pipes.find(x => x.id === d0.pipes[0].id)) === first);
    await p.screenshot({ path: '/tmp/pw12/cross.png' });
    for (const pt of [P.C3in, [351,508], [351,348]]) await click(...pt);
    d = await c.doc();
    console.log(JSON.stringify(d.pipes.map(x => [x.id, x.a, x.b])), JSON.stringify(d.nodes));
    rec('P2-7 end on pipe: exactly 1 junction', d.nodes.length === 1, JSON.stringify(d.nodes));
    rec('P2-7 end on pipe: split, 4 pipes', d.pipes.length === 4);
    const j = d.nodes[0] && d.nodes[0].id; const touching = d.pipes.filter(x => (x.a && x.a.id === j) || (x.b && x.b.id === j));
    rec('P2-7 junction has exactly 3 pipes', touching.length === 3);
    rec('P2-7 original B1.out..C1.in pipe no longer direct (split)', !d.pipes.some(x => x.a && x.a.id==='B1' && x.a.port==='out' && x.b && x.b.id==='C1'));
    await c.b.close();
  }
  // ---- P2-8
  {
    const c = await setup(); const { p, P, click } = c;
    const toolPressed = async () => (await p.locator('nav[aria-label=Palette] button[aria-pressed=true]').allInnerTexts()).join(',');
    await click(...P.B1out); await click(491, 348); await p.mouse.move(560, 300); await p.waitForTimeout(100);
    rec('P2-8 draft active before Esc', await p.locator('[data-testid=draft-preview]').count() === 1);
    await p.keyboard.press('Escape'); await p.waitForTimeout(150);
    let d = await c.doc();
    console.log(JSON.stringify(d.pipes));
    rec('P2-8 first Esc: one pipe, a=B1.out, b open', d.pipes.length === 1 && d.pipes[0].a.id === 'B1' && !d.pipes[0].b, JSON.stringify(d.pipes[0]));
    rec('P2-8 first Esc: tool still Pipe, no draft', await toolPressed() === 'Pipe' && await p.locator('[data-testid=draft-preview]').count() === 0);
    await p.keyboard.press('Escape'); await p.waitForTimeout(150);
    rec('P2-8 second Esc: tool off', await toolPressed() === '');
    await p.mouse.click(...P.C1in); await p.waitForTimeout(150);
    rec('P2-8 click after tool off starts no draft', await p.locator('[data-testid=draft-preview]').count() === 0);
    await c.pal('Pipe').click(); await click(...P.C1in); await p.keyboard.press('Escape'); await p.waitForTimeout(150);
    d = await c.doc();
    rec('P2-8 Esc with draft of 1 point adds no pipe', d.pipes.length === 1, `pipes=${d.pipes.length}`);
    await c.b.close();
  }
  // ---- occupied connector
  {
    const c = await setup(); const { p, P, click } = c;
    for (const pt of [P.B1out, [491,348], [491,248], P.C1in]) await click(...pt);
    await click(...P.C2in); await click(571, 388);
    await click(...P.B1out);
    const n = p.locator('[data-testid=canvas-notice]');
    const txt = await n.count() ? await n.innerText() : '';
    rec('occupied: notice shown', /already has a pipe/i.test(txt), JSON.stringify(txt));
    rec('occupied: draft kept', await p.locator('[data-testid=draft-preview]').count() === 1);
    let d = await c.doc(); rec('occupied: no new pipe', d.pipes.length === 1);
    await p.screenshot({ path: '/tmp/pw12/occupied.png' });
    await click(...P.C1in);
    d = await c.doc(); rec('occupied(C1.in): still 1 pipe, draft kept', d.pipes.length === 1 && await p.locator('[data-testid=draft-preview]').count() === 1);
    await click(...P.C2out); console.log('notice after C2.out:', (await p.locator('[data-testid=canvas-notice]').allInnerTexts()).join('|')); await click(...P.C3out); d = await c.doc();
    rec('occupied: draft then completes on free connector', d.pipes.length === 2, `pipes=${d.pipes.length}`);
    await c.b.close();
  }
  // ---- L preview follows pointer
  {
    const c = await setup(); const { p, P, click } = c;
    const pv = p.locator('[data-testid=draft-preview]');
    const tg = p.locator('[data-testid=draft-target]');
    await p.mouse.move(...P.B1out); await p.waitForTimeout(100);
    rec('preview: target ring with no draft, no preview', await tg.count() === 1 && await pv.count() === 0);
    await click(...P.B1out);
    const ds = [];
    for (const pt of [[491,248],[611,428],[331,568]]) {
      await p.mouse.move(...pt, { steps: 5 }); await p.waitForTimeout(100);
      const dd = await pv.getAttribute('d'); const bb = await pv.boundingBox(); ds.push(dd);
      const nums = (dd || '').match(/-?\d+(\.\d+)?/g) || [];
      rec('preview at ' + pt, !!dd && dd.startsWith('M') && dd.includes('L') && nums.length >= 6, dd + ' bbox ' + JSON.stringify(bb));
      if (pt[0] === 491) await p.screenshot({ path: '/tmp/pw12/preview.png' });
    }
    rec('preview path changes with pointer', new Set(ds).size === 3);
    await p.mouse.move(...P.C1in); await p.waitForTimeout(100);
    rec('target ring on connector hover', await tg.count() === 1);
    await c.b.close();
  }
  console.log(res.every(Boolean) ? 'ALL PASS' : 'SOME FAIL');
})();
