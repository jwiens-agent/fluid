// Real-Chromium T7 test. Run: NODE_PATH=/tmp/pw/node_modules node this file
// Needs real fluid-api on :8080 and `vite --port 5302` in ui/.
const { chromium } = require('playwright');
const path = require('path');
const OUT = __dirname;
const FILE = path.resolve(__dirname, '../../../../schema/examples/v2/valid/ac5-parallel-coils.json');
const URL = 'http://localhost:5302/';
const out = { snaps: {}, checks: [] };
const rec = (n, ok, d = '') => { out.checks.push({ n, ok, d }); console.log(ok ? 'PASS' : 'FAIL', n, d); };
const snap = (p) => p.evaluate(() => ({
  cards: [...document.querySelectorAll('.node-result')].map((e) => e.innerText.replace(/\n/g, ' / ')),
  pipes: [...document.querySelectorAll('text.pipe-label')].map((e) => e.textContent),
  junctionCards: [...document.querySelectorAll('.junction-node .node-result')].length,
}));
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1500, height: 950 } });
  const p = await ctx.newPage();
  const reqs = [];
  p.on('request', (r) => { if (r.url().includes('/api/') && r.method() === 'POST') reqs.push(r.postData()); });
  p.on('dialog', (d) => d.accept());
  await p.goto(URL);
  await p.setInputFiles('input[type=file]', FILE);
  await p.waitForTimeout(600);
  await p.getByRole('button', { name: /Calculate/ }).click();
  await p.waitForSelector('.node-result', { timeout: 15000 });
  await p.waitForTimeout(400);
  const dlgOpen = async () => { await p.getByRole('button', { name: 'Preferences' }).click(); return p.locator('.prefs-dialog'); };
  const close = async () => { await p.keyboard.press('Escape'); await p.waitForTimeout(250); };
  const shot = (n) => p.screenshot({ path: `${OUT}/${n}.png` });
  const inspector = async () => {
    await p.locator('.component-node').nth(1).click({ position: { x: 6, y: 6 }, force: true });
    await p.waitForTimeout(250);
    return p.evaluate(() => {
      const el = [...document.querySelectorAll('aside, [class*=inspector]')].find((e) => /Results/.test(e.innerText));
      return el ? el.innerText : 'NO INSPECTOR';
    });
  };
  const step = async (name, fn) => { if (fn) await fn(); await p.waitForTimeout(250); out.snaps[name] = await snap(p); out.snaps[name].inspector = await inspector(); await shot(name); console.log(name, JSON.stringify(out.snaps[name])); };

  await step('01-defaults-ip');
  let d = await dlgOpen();
  const cb = (l) => d.getByRole('group', { name: 'Values on result cards' }).getByLabel(l, { exact: true });
  await cb('Mass flow').uncheck(); await close();
  await step('02-no-massflow');
  d = await dlgOpen(); await cb('Mass flow').check(); await cb('Flow').uncheck(); await close();
  await step('03-no-flow');
  d = await dlgOpen(); await cb('Flow').check(); await cb('Temperature').uncheck(); await close();
  await step('04-no-temp');
  d = await dlgOpen(); await cb('Mass flow').uncheck(); await cb('Flow').uncheck(); await close();
  await step('05-none');
  d = await dlgOpen(); for (const l of ['Mass flow', 'Flow', 'Temperature']) await cb(l).check(); await close();
  for (const dec of ['0', '1', '2', '3']) {
    d = await dlgOpen(); await d.getByLabel('Decimal places').selectOption(dec); await close();
    await step('06-dec' + dec + '-ip');
  }
  d = await dlgOpen(); await d.getByLabel('Decimal places').selectOption('standard'); await d.getByLabel(/^SI/).check(); await close();
  await step('07-si-standard');
  d = await dlgOpen(); await d.getByLabel('Decimal places').selectOption('3'); await close();
  await step('08-si-dec3');
  d = await dlgOpen(); await d.getByLabel('Decimal places').selectOption('0'); await close();
  await step('09-si-dec0');
  // SI: recalc
  d = await dlgOpen(); await d.getByLabel('Decimal places').selectOption('3'); await close();
  const before = reqs.length;
  await p.getByRole('button', { name: /Calculate/ }).click();
  await p.waitForTimeout(1500);
  out.recalcReqs = reqs.slice(before);
  await step('10-si-dec3-recalculated');
  // reload persistence
  await p.reload(); await p.waitForTimeout(700);
  d = await dlgOpen();
  out.persist = {
    si: await d.getByLabel(/^SI/).isChecked(),
    dec: await d.getByLabel('Decimal places').inputValue(),
    mass: await cb('Mass flow').isChecked(), flow: await cb('Flow').isChecked(), temp: await cb('Temperature').isChecked(),
  };
  await close();
  console.log('persist after reload', JSON.stringify(out.persist));
  // persist card values: set massflow off, reload
  d = await dlgOpen(); await cb('Flow').uncheck(); await close();
  await p.reload(); await p.waitForTimeout(700);
  d = await dlgOpen(); out.persist.flowAfterReload = await cb('Flow').isChecked(); await close();
  console.log('flow unchecked persisted', out.persist.flowAfterReload === false);
  // load again, calculate, check card text reflects persisted settings
  await p.setInputFiles('input[type=file]', FILE); await p.waitForTimeout(500);
  await p.getByRole('button', { name: /Calculate/ }).click(); await p.waitForSelector('.node-result', { timeout: 15000 });
  await step('11-after-reload-recalc');
  // back to IP, dirty check
  d = await dlgOpen(); await d.getByLabel(/^IP/).check(); await cb('Flow').check(); await d.getByLabel('Decimal places').selectOption('standard'); await close();
  await step('12-back-to-ip');
  require('fs').writeFileSync(`${OUT}/t7-results.json`, JSON.stringify(out, null, 1));
  await b.close();
})();
