// Edge cases: Show results off beats card values; settings do not undo/clear results/touch the doc.
const { chromium } = require('playwright'); const path = require('path');
const FILE = path.resolve(__dirname, '../../../../schema/examples/v2/valid/ac5-parallel-coils.json');
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1500, height: 950 } })).newPage();
  const posts = []; p.on('request', (r) => { if (r.method() === 'POST') posts.push(r.url()); });
  p.on('dialog', (x) => x.accept()); await p.goto('http://localhost:5302/'); await p.setInputFiles('input[type=file]', FILE); await p.waitForTimeout(500);
  await p.getByRole('button', { name: /Calculate/ }).click(); await p.waitForSelector('.node-result');
  const cnt = () => p.evaluate(() => ({ c: document.querySelectorAll('.node-result').length, l: document.querySelectorAll('text.pipe-label').length, comps: document.querySelectorAll('.component-node').length, html: document.body.innerText.includes('Calculating') }));
  const n0 = posts.length;
  await p.getByRole('button', { name: 'Preferences' }).click(); const d = p.locator('.prefs-dialog');
  await d.getByLabel(/^SI/).check(); await d.getByLabel('Decimal places').selectOption('2');
  await d.getByLabel('Mass flow', { exact: true }).uncheck();
  console.log('after settings: results kept', JSON.stringify(await cnt()), 'extra POSTs', posts.length - n0);
  await p.keyboard.press('Escape'); await p.keyboard.press('Control+z'); await p.waitForTimeout(300);
  console.log('after Ctrl+Z (no undo step, results kept)', JSON.stringify(await cnt()));
  await p.getByRole('button', { name: 'Preferences' }).click();
  console.log('prefs unchanged by undo: SI', await d.getByLabel(/^SI/).isChecked(), 'dec', await d.getByLabel('Decimal places').inputValue(), 'mass', await d.getByLabel('Mass flow', { exact: true }).isChecked());
  await d.getByLabel('Show results', { exact: true }).uncheck(); await p.keyboard.press('Escape'); await p.waitForTimeout(250);
  console.log('Show results off with Flow+Temp ticked', JSON.stringify(await cnt()));
  await b.close();
})();
