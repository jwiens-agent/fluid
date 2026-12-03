const L = require('./lib');
const res = []; const rec = (n, ok, d = '') => { res.push(ok); console.log((ok ? 'PASS ' : 'FAIL ') + n + (d ? '  ' + d : '')) };
const setup = async () => {
  const c = await L.open();
  await c.place('Boiler', 150, 300); await c.place('Coil', 600, 200); await c.place('Coil', 600, 330); await c.place('Coil', 600, 460);
  await c.pal('Pipe').click(); await c.p.waitForTimeout(200);
  c.P = {}; for (const i of ['B1','C1','C2','C3']) for (const w of ['in','out']) c.P[i+w] = await c.port(i, w);
  c.pipes = async () => { await c.p.waitForTimeout(700); return (await c.doc()).pipes; };
  return c;
};
(async () => {
  // ---- P2-6 AC5 by clicks
  {
    const c = await setup(); const { p, P, click } = c;
    const seq = [
      [P.B1out, [491,348], [491,248], P.C1in],
      [P.C2in, [411,388], [411,348]],
      [P.C3in, [351,508], [351,348]],
      [P.C1out, [831,248], [831,628], [193,628], [193,348], P.B1in],
      [P.C2out, [831,388]],
      [P.C3out, [831,508]],
    ];
    for (const s of seq) for (const pt of s) await click(...pt);
    await p.screenshot({ path: '/tmp/pw12/ac5.png' });
    const d = await c.doc();
    console.log(JSON.stringify(d.pipes.map(x => [x.id, x.a, x.b])));
    console.log(JSON.stringify(d.nodes));
    rec('P2-6 4 junctions', d.nodes.length === 4, `${d.nodes.length}`);
    rec('P2-6 10 pipes', d.pipes.length === 10, `${d.pipes.length}`);
    const deg = {}; let open = 0;
    for (const x of d.pipes) for (const e of [x.a, x.b]) { if (!e || !e.id) { open++; continue } const k = e.id + (e.port ? '.' + e.port : ''); deg[k] = (deg[k] || 0) + 1 }
    console.log(JSON.stringify(deg));
    rec('P2-6 no open ends', open === 0);
    rec('P2-6 each junction has 3 pipes', d.nodes.every(n => deg[n.id] === 3));
    rec('P2-6 each connector used exactly once', ['B1.out','B1.in','C1.in','C1.out','C2.in','C2.out','C3.in','C3.out'].every(k => deg[k] === 1));
    rec('P2-6 tool still pipe, no draft', await p.locator('[data-testid=draft-preview]').count() === 0 && (await p.locator('nav[aria-label=Palette] button[aria-pressed=true]').innerText()) === 'Pipe');
    // topology: undirected connectivity check each coil reachable B1.out and B1.in via junction graph
    const adj = {}; const add = (a, b) => { (adj[a] ||= new Set()).add(b); (adj[b] ||= new Set()).add(a) };
    const key = (e) => e.id + (e.port ? '.' + e.port : '');
    for (const x of d.pipes) add(key(x.a), key(x.b));
    const reach = (s, t) => { const seen = new Set([s]), q = [s]; while (q.length) { const u = q.shift(); if (u === t) return true; for (const v of adj[u] || []) if (!seen.has(v)) { seen.add(v); q.push(v) } } return false };
    rec('P2-6 B1.out reaches every coil in, every coil out reaches B1.in', ['C1','C2','C3'].every(k => reach('B1.out', k + '.in') && reach(k + '.out', 'B1.in')));
    // Calculate (real engine if running)
    await p.getByRole('button', { name: 'Calculate' }).click(); await p.waitForTimeout(1500);
    console.log('calc notice/body:', (await p.locator('body').innerText()).slice(0, 0));
    await c.b.close();
  }
  // ---- P2-7 crossing and end on pipe
  {
    const c = await setup(); const { p, P, click } = c;
    for (const pt of [P.B1out, [491,348], [491,248], P.C1in]) await click(...pt);
    let pipes = await c.pipes(); const first = JSON.stringify(pipes[0]);
    // second pipe from C3.in up crossing the vertical x=491 segment? route C3.in -> (571,508)... use horizontal crossing of vertical at 491: C2.in -> (331,388) passes... start C2.in (673,388), bend (391? ) cross x=491 at y=388? vertical spans 248..348; use y=300
    await click(...P.C2in); await click(673, 300); await click(411, 300); await click(411, 420);
    await click(...P.C2out) ; // refuse? C2.in has pipe? not yet
    await p.keyboard.press('Escape'); await p.waitForTimeout(100);
    const d = await c.doc();
    console.log('after crossing attempt', JSON.stringify(d.pipes.map(x => [x.id, x.a, x.b])), d.nodes.length);
    await c.b.close();
  }
  console.log(res.every(Boolean) ? 'ALL PASS' : 'SOME FAIL');
})();
