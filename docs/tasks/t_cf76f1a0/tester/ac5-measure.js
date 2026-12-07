// Real-Chromium AC5 measurement for P3.2-T5. Run: cd /tmp/pw && node <this file>
// Needs real fluid-api on :8080 and `vite --port 5301` in ui/.
const { chromium } = require('playwright');
const path = require('path');
const OUT = __dirname;
const FILE = path.resolve(__dirname, '../../../../schema/examples/v2/valid/ac5-parallel-coils.json');
const URL = 'http://localhost:5301/';
const LONG = 'Extremely long component name that cannot fit';
const rows = [];
const checks = [];
const rec = (n, ok, d = '') => { checks.push({ n, ok, d }); console.log(ok ? 'PASS' : 'FAIL', n, d); };

const measure = (p) => p.evaluate(() => {
  const vp = document.querySelector('.react-flow__viewport').style.transform;
  const zoom = parseFloat(/scale\(([\d.]+)/.exec(vp)[1]);
  // apparent px = computed font-size x rendered/layout height ratio
  const cards = [...document.querySelectorAll('.node-result')].map((el) => parseFloat(getComputedStyle(el).fontSize) * el.getBoundingClientRect().height / el.offsetHeight);
  const pipes = [...document.querySelectorAll('text.pipe-label')].map((el) => parseFloat(getComputedStyle(el).fontSize) * el.getBoundingClientRect().height / el.getBBox().height);
  const labels = [...document.querySelectorAll('.node-label')].map((el) => parseFloat(getComputedStyle(el).fontSize) * el.getBoundingClientRect().height / el.offsetHeight);
  const names = [...document.querySelectorAll('.component-node .node-name')].map((el) => {
    const box = el.closest('.component-node').getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return { text: el.textContent, cut: el.scrollWidth > el.clientWidth, ellipsis: getComputedStyle(el).textOverflow === 'ellipsis',
      inside: r.left >= box.left - 0.5 && r.right <= box.right + 0.5, vertInside: r.top >= box.top - 0.5 && r.bottom <= box.bottom + 0.5 };
  });
  return { zoom, cards, pipes, labels, names };
});
const stat = (a) => a.length ? [Math.min(...a), Math.max(...a)] : [NaN, NaN];

(async () => {
  const b = await chromium.launch();
  const themes = ['Light', 'Dark'];
  for (const theme of themes) {
    const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } });
    const p = await ctx.newPage();
    p.on('dialog', (d) => d.accept());
    await p.goto(URL);
    await p.locator('header [aria-label=Theme]').getByRole('button', { name: theme, exact: true }).click();
    await p.setInputFiles('input[type=file]', FILE);
    await p.waitForTimeout(600);
    // long name on the first component, so ellipsis is exercised
    await p.locator('.component-node').first().click({ position: { x: 6, y: 6 }, force: true });
    const nameIn = p.getByLabel('Name', { exact: true }).first();
    await nameIn.fill(LONG); await nameIn.press('Enter');
    await p.getByRole('button', { name: /Calculate/ }).click();
    await p.waitForSelector('.node-result', { timeout: 15000 });
    await p.waitForTimeout(500);
    const box = await p.locator('[data-testid=canvas]').boundingBox();
    await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const zooms = theme === 'Light' ? [1, 0.5, 2] : [1];
    const combos = theme === 'Light' ? [[8, 8], [10, 12], [16, 16]] : [[10, 12]];
    let cur = 1;
    for (const z of zooms) {
      await p.mouse.move(box.x + box.width / 2, box.y + box.height - 40);
      if (z === 0.5) for (let i = 0; i < 30; i++) { await p.mouse.wheel(0, 400); await p.waitForTimeout(30); }
      if (z === 2) for (let i = 0; i < 90; i++) { await p.mouse.wheel(0, -400); await p.waitForTimeout(30); }
      await p.waitForTimeout(400);
      for (const [rp, lp] of combos) {
        await p.getByRole('button', { name: 'Preferences' }).click();
        const dlg = p.locator('.prefs-dialog');
        await dlg.getByLabel('Result text size').selectOption(String(rp));
        await dlg.getByLabel('Component label size').selectOption(String(lp));
        await p.keyboard.press('Escape');
        await p.waitForTimeout(300);
        const m = await measure(p);
        const er = rp * 4 / 3, el = lp * 4 / 3;
        const [cmin, cmax] = stat(m.cards), [pmin, pmax] = stat(m.pipes), [lmin, lmax] = stat(m.labels);
        const ok = (mn, mx, e, n) => n > 0 && Math.abs(mn - e) <= 0.5 && Math.abs(mx - e) <= 0.5;
        const nameOk = m.names.some((n) => n.cut) && m.names.every((n) => n.inside && n.ellipsis);
        const row = { theme, zoom: m.zoom, resultPt: rp, labelPt: lp, expResult: er, expLabel: el,
          cardN: m.cards.length, cardMin: cmin, cardMax: cmax, pipeN: m.pipes.length, pipeMin: pmin, pipeMax: pmax,
          labelN: m.labels.length, labelMin: lmin, labelMax: lmax,
          resultPass: ok(cmin, cmax, er, m.cards.length) && ok(pmin, pmax, er, m.pipes.length),
          labelPass: ok(lmin, lmax, el, m.labels.length), namePass: nameOk, names: m.names };
        rows.push(row);
        console.log(theme, 'zoom', m.zoom, rp, lp, 'cards', m.cards.length, cmin.toFixed(2), cmax.toFixed(2), 'pipes', m.pipes.length, pmin.toFixed(2), pmax.toFixed(2), 'labels', m.labels.length, lmin.toFixed(2), lmax.toFixed(2), 'names', JSON.stringify(m.names.map((n) => [n.cut, n.inside])));
        await p.screenshot({ path: `${OUT}/${theme.toLowerCase()}-zoom${z}-r${rp}-l${lp}.png` });
      }
    }
    if (theme === 'Light') {
      // Show results: toolbar + dialog, then reload
      await p.getByRole('button', { name: 'Preferences' }).click();
      await p.keyboard.press('Escape');
      const cnt = () => p.evaluate(() => ({ c: document.querySelectorAll('.node-result').length, l: document.querySelectorAll('text.pipe-label').length, a: document.querySelectorAll('[class*=pipe-arrow]').length }));
      const before = await cnt();
      rec('results visible initially', before.c > 0 && before.l > 0, JSON.stringify(before));
      await p.locator('header').getByRole('button', { name: /Show results/ }).click();
      await p.waitForTimeout(200);
      const off = await cnt();
      rec('toolbar hides all result text, arrows kept', off.c === 0 && off.l === 0 && off.a === before.a, JSON.stringify(off));
      await p.screenshot({ path: `${OUT}/light-results-hidden-toolbar.png` });
      await p.reload();
      await p.waitForTimeout(600);
      rec('hidden state persists after reload (checked in dialog)', await (async () => {
        await p.getByRole('button', { name: 'Preferences' }).click();
        const c = await p.locator('.prefs-dialog').getByLabel('Show results').isChecked();
        return !c;
      })());
      await p.locator('.prefs-dialog').getByLabel('Show results').click();   // dialog turns on
      await p.keyboard.press('Escape');
      await p.setInputFiles('input[type=file]', FILE);
      await p.waitForTimeout(500);
      await p.getByRole('button', { name: /Calculate/ }).click();
      await p.waitForSelector('.node-result', { timeout: 15000 });
      rec('dialog turns results back on', (await cnt()).c > 0);
      await p.getByRole('button', { name: 'Preferences' }).click();
      await p.locator('.prefs-dialog').getByLabel('Show results').click();   // dialog turns off
      await p.keyboard.press('Escape');
      await p.waitForTimeout(200);
      const off2 = await cnt();
      rec('dialog hides all result text', off2.c === 0 && off2.l === 0, JSON.stringify(off2));
      await p.reload(); await p.waitForTimeout(600);
      await p.setInputFiles('input[type=file]', FILE);
      await p.waitForTimeout(500);
      await p.getByRole('button', { name: /Calculate/ }).click();
      await p.waitForTimeout(1500);
      const off3 = await cnt();
      rec('hidden after reload + recalculate (persisted)', off3.c === 0 && off3.l === 0, JSON.stringify(off3));
      await p.locator('header').getByRole('button', { name: /Show results/ }).click();
      await p.waitForTimeout(300);
      rec('toolbar shows results again', (await cnt()).c > 0);
      await p.reload(); await p.waitForTimeout(600);
      await p.setInputFiles('input[type=file]', FILE);
      await p.waitForTimeout(500);
      await p.getByRole('button', { name: /Calculate/ }).click();
      await p.waitForSelector('.node-result', { timeout: 15000 });
      rec('shown state persists after reload', (await cnt()).c > 0);
      // sizes persist too
      await p.getByRole('button', { name: 'Preferences' }).click();
      const rv = await p.locator('.prefs-dialog').getByLabel('Result text size').inputValue();
      const lv = await p.locator('.prefs-dialog').getByLabel('Component label size').inputValue();
      rec('sizes persist after reload', rv === '16' && lv === '16', `result=${rv} label=${lv}`);
    }
    await ctx.close();
  }
  await b.close();
  require('fs').writeFileSync(`${OUT}/ac5-results.json`, JSON.stringify({ rows, checks }, null, 1));
  const bad = rows.filter((r) => !(r.resultPass && r.labelPass && r.namePass)).length + checks.filter((c) => !c.ok).length;
  console.log('rows', rows.length, 'failures', bad);
})().catch((e) => { console.error(e); process.exit(1); });
