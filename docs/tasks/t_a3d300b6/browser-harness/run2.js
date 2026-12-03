const L = require('./lib');
const { rec, fs, FIX } = L;
(async () => {
  const b = await L.launch();
  const s0 = fs.readFileSync(FIX + 'ac5-bent.json', 'utf8');
  let { p, ctx } = await L.load(b, s0);
  const EMPTY = { x: 900, y: 700 };
  const states = [{ name: 'initial', s: await L.raw(p) }];
  const snap = async (name) => { await p.waitForTimeout(100); const s = await L.raw(p); const last = states[states.length - 1].s; if (s === last) { console.log('  (no change after', name, ')'); } states.push({ name, s }); };
  // 1 add
  await p.locator('.palette button', { hasText: 'Junction' }).click(); await snap('add junction');
  await p.locator('.palette button', { hasText: 'Boiler' }).click(); await snap('add boiler');
  // 2 move (drag)
  await p.mouse.click(EMPTY.x, EMPTY.y);
  let c = await L.centre(p, 'C3'); await p.mouse.move(c.x, c.y); await p.mouse.down(); await p.mouse.move(c.x + 41, c.y + 22, { steps: 6 }); await p.mouse.up(); await snap('drag-move C3');
  // 3 nudge
  await L.click(p, 'C2'); await p.keyboard.press('ArrowLeft'); await snap('nudge C2 left');
  // 4 delete
  await L.click(p, 'C1'); await p.keyboard.press('Delete'); await snap('delete C1');
  // 5 paste
  await L.click(p, 'B1'); await p.keyboard.press('Control+c'); await p.mouse.move(800, 620); await p.keyboard.press('Control+v'); await snap('paste B1 copy');
  // 6 cut
  await L.click(p, 'C2'); await p.keyboard.press('Control+x'); await snap('cut C2');
  // 7 inspector edit
  await L.click(p, 'C3');
  const inp = p.locator('[role=tabpanel] input').first();
  const before = await inp.inputValue(); await inp.fill(before + 'Z'); await inp.press('Tab'); await snap('inspector edit (' + before + ' -> +Z)');
  console.log('states', states.map((x) => x.name).join(' | '));
  await p.mouse.click(EMPTY.x, EMPTY.y); // focus canvas
  for (let i = states.length - 1; i >= 1; i--) {
    await p.keyboard.press(i % 2 ? 'Control+z' : 'Meta+z'); await p.waitForTimeout(120);
    const s = await L.raw(p);
    rec(`P2-3 undo ${states[i].name} restores previous JSON exactly (${i % 2 ? 'Ctrl' : 'Meta'}+Z)`, s === states[i - 1].s);
  }
  for (let i = 1; i < states.length; i++) {
    await p.keyboard.press(['Control+y', 'Control+Shift+z', 'Meta+y', 'Meta+Shift+z'][i % 4]); await p.waitForTimeout(120);
    const s = await L.raw(p);
    rec(`P2-3 redo ${states[i].name} restores JSON exactly (${['Ctrl+Y', 'Ctrl+Shift+Z', 'Meta+Y', 'Meta+Shift+Z'][i % 4]})`, s === states[i].s);
  }
  await ctx.close();

  // ---------- text fields keep native behaviour
  ({ p, ctx } = await L.load(b, s0));
  await L.click(p, 'C1');
  const d0 = await L.raw(p);
  const inp2 = p.locator('[role=tabpanel] input').first();
  await inp2.click();
  await p.evaluate(() => { window.__dp = []; });
  await inp2.fill('Coil Q');
  await p.keyboard.press('Backspace'); await p.keyboard.press('ArrowLeft'); await p.keyboard.press('ArrowRight'); await p.keyboard.press('ArrowUp'); await p.keyboard.press('Delete');
  await p.waitForTimeout(100);
  const d1 = JSON.parse(await L.raw(p)); const d0o = JSON.parse(d0);
  rec('Text field (Inspector input): Backspace/Delete/arrows edit text, component not deleted/moved', d1.components.find((x) => x.id === 'C1') && JSON.stringify(d1.components.find((x) => x.id === 'C1').position) === JSON.stringify(d0o.components.find((x) => x.id === 'C1').position) && d1.components.length === d0o.components.length, 'value=' + (await inp2.inputValue()));
  const dp = await p.evaluate(() => window.__dp);
  rec('Text field: none of Backspace/Delete/arrows were preventDefault-ed', dp.filter((x) => ['Backspace', 'Delete', 'ArrowLeft', 'ArrowRight', 'ArrowUp'].includes(x[0])).every((x) => !x[1]), JSON.stringify(dp));
  // native undo/copy/paste in text field
  await inp2.fill('hello'); await inp2.press('Control+a'); await p.evaluate(() => { window.__dp = []; });
  await p.keyboard.press('Control+c'); await p.keyboard.press('Meta+c'); await p.keyboard.press('Control+x'); await p.keyboard.press('Control+v'); await p.keyboard.press('Control+z'); await p.keyboard.press('Meta+z');
  const dp2 = await p.evaluate(() => window.__dp.filter((x) => x[0].length === 1));
  rec('Text field: Ctrl/Meta+C/X/V/Z not preventDefault-ed (native behaviour)', dp2.length >= 5 && dp2.every((x) => !x[1]), JSON.stringify(dp2));
  const nComp = JSON.parse(await L.raw(p)).components.length;
  rec('Text field: no app-level clipboard action (component count unchanged)', nComp === d0o.components.length, String(nComp));
  // JSON textarea
  await p.getByRole('tab', { name: 'JSON' }).click(); await p.waitForTimeout(150);
  const ta = p.locator('[data-testid=json-output]');
  const hasTa = await ta.count();
  rec('JSON view is a read-only <pre> (not a text field; handoff says textarea)', hasTa === 1 && (await p.locator('textarea').count()) === 0);
  if (hasTa) {
    await p.mouse.click(1250, 600); const before2 = await L.raw(p);
    await p.keyboard.press('Delete'); await p.keyboard.press('Backspace'); await p.keyboard.press('ArrowRight');
    rec('Focus in side panel (JSON tab): Delete/Backspace/arrows do not change the drawing', (await L.raw(p)) === before2);
  }
  await p.getByRole('tab', { name: 'Inspector' }).click();
  await ctx.close();

  // ---------- focus outside canvas / empty selection
  ({ p, ctx } = await L.load(b, s0));
  await L.click(p, 'C1'); const dA = await L.raw(p);
  await p.locator('.palette button', { hasText: 'Coil' }).focus();
  await p.evaluate(() => { window.__dp = []; });
  const dBefore = await L.raw(p);
  await p.keyboard.press('ArrowRight'); await p.keyboard.press('Delete'); await p.keyboard.press('Backspace');
  const dp4 = await p.evaluate(() => window.__dp);
  rec('Focus on Palette button: arrows/Delete/Backspace do nothing (not prevented, doc unchanged)', dp4.every((x) => !x[1]) && (await L.raw(p)) === dBefore, JSON.stringify(dp4));
  await p.mouse.click(900, 700); await p.waitForTimeout(80);
  await p.evaluate(() => { window.__dp = []; });
  await p.keyboard.press('ArrowRight'); await p.keyboard.press('Delete');
  const dp5 = await p.evaluate(() => window.__dp);
  rec('Empty selection: ArrowRight not prevented (no scroll hijack), nothing changes', dp5.find((x) => x[0] === 'ArrowRight') && dp5.find((x) => x[0] === 'ArrowRight')[1] === false && (await L.raw(p)) === dBefore, JSON.stringify(dp5));
  // Shift+press removes and does not drag
  await L.click(p, 'C1'); await L.click(p, 'C2', ['Control']);
  const c2 = await L.centre(p, 'C2'); const dS = await L.raw(p);
  await p.keyboard.down('Shift'); await p.mouse.move(c2.x, c2.y); await p.mouse.down(); await p.mouse.move(c2.x + 60, c2.y + 40, { steps: 5 }); await p.mouse.up(); await p.keyboard.up('Shift'); await p.waitForTimeout(100);
  rec('Shift+press+drag on selected node removes it, no drag', (await L.raw(p)) === dS && JSON.stringify(await L.sel(p)) === '["C1"]', JSON.stringify(await L.sel(p)));
  // Ctrl+Alt ignored
  await p.evaluate(() => { window.__dp = []; });
  await p.keyboard.press('Control+Alt+z'); await p.keyboard.press('Control+Alt+c');
  rec('Ctrl+Alt combos ignored', (await p.evaluate(() => window.__dp)).filter((x) => x[0].length === 1).every((x) => !x[1]));
  // Esc order: placement -> clear
  await L.click(p, 'C1');
  await p.keyboard.press('Escape'); await p.waitForTimeout(80);
  rec('Esc clears selection (no gesture/tool)', JSON.stringify(await L.sel(p)) === '[]');
  await ctx.close();
  await b.close();
  const f = L.results.filter((x) => !x[1]);
  console.log(`TOTAL ${L.results.length} FAIL ${f.length}`);
  fs.writeFileSync('/tmp/pw10/results2.json', JSON.stringify(L.results, null, 1));
})();
