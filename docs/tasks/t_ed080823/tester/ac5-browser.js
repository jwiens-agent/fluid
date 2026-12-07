// Real-Chromium AC5 checks for P3.2-T6. Run: cd /tmp/pw && UI=http://127.0.0.1:5261/ node <this file>
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const OUT = __dirname;
const FILE = path.resolve(__dirname, '../../../../schema/examples/v2/valid/ac5-bent.json');
const URL = process.env.UI || 'http://127.0.0.1:5261/';
const res = [];
const rec = (n, ok, d = '') => { res.push({ n, ok, d }); console.log(ok ? 'PASS' : 'FAIL', n, d); };

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1400, height: 800 } });
  const p = await ctx.newPage();
  const dialogs = [];
  let dialogAction = 'accept';
  p.on('dialog', async (d) => { dialogs.push({ type: d.type(), msg: d.message() }); dialogAction === 'accept' ? await d.accept() : await d.dismiss(); });
  await p.goto(URL);
  await p.setInputFiles('input[type=file]', FILE);
  await p.waitForTimeout(1500);

  const doc = async () => {
    await p.getByRole('tab', { name: 'JSON' }).click();
    const t = JSON.parse(await p.getByTestId('json-output').textContent());
    await p.getByRole('tab', { name: 'Inspector' }).click();
    await p.locator('.canvas').focus();
    return t;
  };
  const setPref = async (label, value) => {
    await p.getByRole('button', { name: 'Preferences' }).click();
    const d = p.locator('.prefs-dialog');
    await d.getByLabel(label).selectOption(String(value));
    await p.keyboard.press('Escape');
  };
  const setCheck = async (label, on) => {
    await p.getByRole('button', { name: 'Preferences' }).click();
    const c = p.locator('.prefs-dialog').getByLabel(label);
    if ((await c.isChecked()) !== on) await c.click();
    await p.keyboard.press('Escape');
  };
  const nodeBy = (id) => p.locator(`.react-flow__node[data-id="${id}"]`);
  const clickNode = async (id) => {
    await p.mouse.click(0, 0);
    const bb = await nodeBy(id).boundingBox();
    // junctions sit under pipe hit areas: click the corner away from the pipes (upper-left of J2, lower-left of J1)
    if (id === 'J2') await p.mouse.click(bb.x + 2, bb.y + 2);
    else if (id === 'J1') await p.mouse.click(bb.x + 2, bb.y + bb.height - 2);
    else await nodeBy(id).click({ force: true });
  };
  const clickSeg = async (pid, k) => {
    await p.mouse.click(5, 5);
    const h = p.locator(`.pipe-hit[data-pipe-id="${pid}"][data-segment="${k}"]`);
    const bb = await h.boundingBox();
    await p.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
  };
  const pick = (d, what) => {
    if (what.kind === 'comp') return d.components.find((c) => c.id === what.id).position;
    if (what.kind === 'node') return d.nodes.find((c) => c.id === what.id).position;
    return d.pipes.find((c) => c.id === what.id).route[what.k];
  };

  // ---- Shift+arrow: steps 2, 5, 10 on component, junction, segment
  const targets = [
    { name: 'component C2', sel: () => clickNode('C2'), kind: 'comp', id: 'C2' },
    { name: 'junction J2', sel: () => clickNode('J2'), kind: 'node', id: 'J2' },
    { name: 'segment P2[1] (vertical)', sel: () => clickSeg('P2', 1), kind: 'pipe', id: 'P2', k: 1 },
    { name: 'segment P2[2] (horizontal)', sel: () => clickSeg('P2', 2), kind: 'pipe', id: 'P2', k: 2, key: 'Down' },
  ];
  for (const step of [2, 5, 10]) {
    await setPref('Shift+arrow step', step);
    for (const t of targets) {
      const before = await doc();
      await t.sel();
      await p.keyboard.press(`Shift+Arrow${t.key || 'Right'}`);
      await p.waitForTimeout(100);
      const moved = await doc();
      const a = pick(before, t), m = pick(moved, t);
      const dx = t.key === 'Down' ? 0 : step, dy = t.key === 'Down' ? step : 0;
      rec(`step ${step} ${t.name}: Shift+${t.key || 'Right'} moves by ${step}`, m.x - a.x === dx && m.y - a.y === dy, JSON.stringify({ a, m }));
      if (step === 10 && t.kind === 'node') await p.screenshot({ path: `${OUT}/shift-step10-junction.png` });
      if (t.kind === 'pipe') {
        // a segment only moves perpendicular to itself; one Shift press, then ONE Ctrl+Z must restore the document
        await p.keyboard.press('Control+z'); await p.waitForTimeout(100);
        rec(`step ${step} ${t.name}: one Ctrl+Z restores document`, JSON.stringify(await doc()) === JSON.stringify(before));
        continue;
      }
      await p.keyboard.press('Shift+ArrowDown');
      await p.waitForTimeout(100);
      const m2 = pick(await doc(), t);
      rec(`step ${step} ${t.name}: Shift+Down moves y by ${step}`, m2.y - m.y === step && m2.x === m.x, JSON.stringify({ m, m2 }));
      // plain arrow moves 1
      await p.keyboard.press('ArrowRight');
      await p.waitForTimeout(100);
      const m3 = pick(await doc(), t);
      rec(`step ${step} ${t.name}: plain Right moves 1`, m3.x - m2.x === 1, JSON.stringify({ m2, m3 }));
      // Ctrl+Z x1 each: undo plain, then each shift is one undo step
      await p.keyboard.press('Control+z'); await p.waitForTimeout(100);
      const u1 = pick(await doc(), t);
      rec(`step ${step} ${t.name}: one Ctrl+Z undoes plain arrow`, JSON.stringify(u1) === JSON.stringify(m2), JSON.stringify(u1));
      await p.keyboard.press('Control+z'); await p.waitForTimeout(100);
      const u2 = pick(await doc(), t);
      rec(`step ${step} ${t.name}: one Ctrl+Z undoes the whole Shift+Down step`, JSON.stringify(u2) === JSON.stringify(m), JSON.stringify(u2));
      await p.keyboard.press('Control+z'); await p.waitForTimeout(100);
      const u3 = await doc();
      rec(`step ${step} ${t.name}: one Ctrl+Z undoes the whole Shift+Right step (doc == original)`, JSON.stringify(u3) === JSON.stringify(before));
    }
  }

  // ---- Delete confirmation, N = 2
  await setCheck('Confirm large deletes', true);
  await setPref('Ask when deleting more than', 2);
  const N = (d) => d.components.length + d.nodes.length + d.pipes.length;
  const base = await doc();
  const baseN = N(base);

  for (const key of ['Delete', 'Backspace']) {
    for (const action of ['cancel', 'accept']) {
      dialogAction = action === 'accept' ? 'accept' : 'dismiss';
      dialogs.length = 0;
      await clickNode('B1');
      await p.keyboard.press(key);
      await p.waitForTimeout(250);
      const sel = await p.locator('.react-flow__node.selected[data-id="B1"]').count();
      const inspTitle = await p.locator('.inspector-title').allTextContents();
      const d = await doc();
      const msg = dialogs[0]?.msg;
      rec(`keyboard ${key} ${action}: dialog text`, dialogs.length === 1 && dialogs[0].type === 'confirm' && msg === 'Delete 3 objects? You can undo this with Ctrl+Z.', JSON.stringify(dialogs));
      if (action === 'cancel') {
        rec(`keyboard ${key} cancel: nothing changed, selection intact`, JSON.stringify(d) === JSON.stringify(base) && inspTitle.includes('boiler'), `n=${N(d)} inspector=${JSON.stringify(inspTitle)} (B1 still selected)`);
      } else {
        rec(`keyboard ${key} accept: deleted 3 objects`, N(d) === baseN - 3, `n=${N(d)} base=${baseN}`);
        await p.screenshot({ path: `${OUT}/deleted-${key}.png` });
        await p.keyboard.press('Control+z'); await p.waitForTimeout(150);
        rec(`keyboard ${key} accept: one Ctrl+Z restores`, JSON.stringify(await doc()) === JSON.stringify(base));
      }
    }
  }

  // ---- Inspector Delete buttons
  const insp = [
    { name: 'Details (B1)', sel: async () => clickNode('B1'), count: 3 },
    { name: 'MultiView (B1 + J1)', sel: async () => { await clickNode('B1'); await nodeBy('J1').click({ force: true, modifiers: ['Shift'] }); }, count: null },
    { name: 'SameTypeView (C1 + C2)', sel: async () => { await clickNode('C1'); await nodeBy('C2').click({ force: true, modifiers: ['Shift'] }); }, count: null },
  ];
  for (const c of insp) {
    for (const action of ['cancel', 'accept']) {
      dialogAction = action === 'accept' ? 'accept' : 'dismiss';
      dialogs.length = 0;
      await c.sel();
      await p.waitForTimeout(150);
      const btn = p.locator('.inspector-delete');
      const bn = await btn.count();
      if (action === 'cancel') await p.screenshot({ path: `${OUT}/inspector-${c.name.split(' ')[0]}.png` });
      await btn.first().click();
      await p.waitForTimeout(250);
      const d = await doc();
      const msg = dialogs[0]?.msg;
      rec(`Inspector ${c.name} ${action}: confirm shown`, bn === 1 && dialogs.length === 1, `buttons=${bn} msg=${msg}`);
      if (action === 'cancel') {
        rec(`Inspector ${c.name} cancel: nothing changed`, JSON.stringify(d) === JSON.stringify(base), `n=${N(d)}`);
      } else {
        const removed = baseN - N(d);
        const expected = Number((msg || '').match(/Delete (\d+) objects/)?.[1]);
        rec(`Inspector ${c.name} accept: deleted exactly the number in the prompt`, removed > 2 && removed === expected, `removed=${removed} prompt="${msg}"`);
        await p.keyboard.press('Control+z'); await p.waitForTimeout(150);
        rec(`Inspector ${c.name} accept: one Ctrl+Z restores`, JSON.stringify(await doc()) === JSON.stringify(base));
      }
    }
  }
  // Below-threshold single pipe delete: 1 object, no dialog
  dialogs.length = 0; dialogAction = 'dismiss';
  await p.mouse.click(5, 5);
  const bb = await p.locator('.pipe-hit[data-pipe-id="P7"][data-segment="1"]').boundingBox();
  await p.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
  await p.keyboard.press('Delete'); await p.waitForTimeout(200);
  rec('single pipe (1 object, <= N): deleted with no dialog', dialogs.length === 0 && N(await doc()) === baseN - 1, `dialogs=${dialogs.length}`);
  await p.keyboard.press('Control+z'); await p.waitForTimeout(100);

  // ---- Grid on/off persisting across reload
  const gridLines = () => p.locator('.react-flow__background').count();
  rec('grid default: background present', (await gridLines()) === 1);
  await p.screenshot({ path: `${OUT}/grid-on.png` });
  await setCheck('Show grid', false);
  rec('grid off: background removed', (await gridLines()) === 0);
  await p.screenshot({ path: `${OUT}/grid-off.png` });
  await p.reload(); await p.waitForTimeout(700);
  rec('grid off persists across reload (no background)', (await gridLines()) === 0);
  await p.getByRole('button', { name: 'Preferences' }).click();
  rec('grid off persists: checkbox unchecked after reload', !(await p.locator('.prefs-dialog').getByLabel('Show grid').isChecked()));
  await p.keyboard.press('Escape');
  await p.screenshot({ path: `${OUT}/grid-off-after-reload.png` });
  await setCheck('Show grid', true);
  rec('grid on: background back', (await gridLines()) === 1);
  await p.reload(); await p.waitForTimeout(700);
  rec('grid on persists across reload', (await gridLines()) === 1);
  await p.screenshot({ path: `${OUT}/grid-on-after-reload.png` });

  // prefs persisted too
  const stored = await p.evaluate(() => localStorage.getItem('fluid.preferences.v1'));
  rec('stored prefs include nudgeStep 10, confirmDeletes true, N 2, showGrid true', (() => { const s = JSON.parse(stored); return s.nudgeStep === 10 && s.confirmDeletes === true && s.confirmDeleteOver === 2 && s.showGrid === true; })(), stored);

  fs.writeFileSync(`${OUT}/ac5-browser-results.json`, JSON.stringify(res, null, 2));
  const bad = res.filter((r) => !r.ok);
  console.log(`\n${res.length - bad.length}/${res.length} passed`);
  await b.close();
  process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
