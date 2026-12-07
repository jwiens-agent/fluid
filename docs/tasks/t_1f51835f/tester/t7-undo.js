// Does changing display settings add an undo step? Compare Ctrl+Z with and without settings changes.
const { chromium } = require('playwright'); const path = require('path');
const FILE = path.resolve(__dirname, '../../../../schema/examples/v2/valid/ac5-parallel-coils.json');
(async () => {
  const b = await chromium.launch();
  for (const change of [false, true]) {
    const p = await (await b.newContext({ viewport: { width: 1500, height: 950 } })).newPage();
    p.on('dialog', (x) => x.accept()); await p.goto('http://localhost:5302/');
    await p.setInputFiles('input[type=file]', FILE); await p.waitForTimeout(500);
    await p.getByRole('button', { name: /Calculate/ }).click(); await p.waitForSelector('.node-result');
    if (change) {
      await p.getByRole('button', { name: 'Preferences' }).click(); const d = p.locator('.prefs-dialog');
      await d.getByLabel(/^SI/).check(); await d.getByLabel('Decimal places').selectOption('2'); await d.getByLabel('Flow', { exact: true }).uncheck();
      await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    }
    await p.locator('[data-testid=canvas]').click({ position: { x: 5, y: 5 } });
    await p.keyboard.press('Control+z'); await p.waitForTimeout(300);
    console.log('settings changed:', change, JSON.stringify(await p.evaluate(() => ({ comps: document.querySelectorAll('.component-node').length, cards: document.querySelectorAll('.node-result').length }))));
  }
  await b.close();
})();
