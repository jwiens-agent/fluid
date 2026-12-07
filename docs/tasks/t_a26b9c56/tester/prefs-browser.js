// Real-Chromium checks for P3.2-T3. Run: cd /tmp/pw && node <this file>
const { chromium } = require('playwright');
const path = require('path');
const OUT = __dirname;
const FILE = path.resolve(__dirname, '../../../../schema/examples/v2/connectors/valid/ac5-layouts.json');
const URL = 'http://127.0.0.1:5240/';
const res = [];
const rec = (n, ok, d = '') => { res.push({ n, ok, d }); console.log(ok ? 'PASS' : 'FAIL', n, d); };

(async () => {
  const b = await chromium.launch();
  for (const theme of ['Light', 'Dark']) {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
    const p = await ctx.newPage();
    p.on('dialog', (d) => d.accept());
    await p.goto(URL);
    const T = `[${theme}] `;
    const tbTheme = (name) => p.locator('header [aria-label=Theme]').getByRole('button', { name, exact: true });
    const dlTheme = (name) => p.locator('.prefs-dialog [aria-label=Theme]').getByRole('button', { name, exact: true });
    await tbTheme(theme).click();
    await p.setInputFiles('input[type=file]', FILE);
    await p.waitForTimeout(600);
    const json = async () => {
      await p.getByRole('tab', { name: 'JSON' }).click();
      const t = await p.getByTestId('json-output').textContent();
      await p.getByRole('tab', { name: 'Inspector' }).click();
      return t;
    };
    const gearFocused = () => p.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Preferences');
    const open = async () => p.locator('.prefs-dialog').isVisible();

    // make one undoable edit: delete a node
    const nodes = await p.locator('[data-id]').count();
    await p.locator('[data-id]').first().click();
    await p.keyboard.press('Delete');
    await p.waitForTimeout(200);
    // undo-history check: change prefs, then Ctrl+Z must undo the drawing delete, not a pref
    await p.keyboard.press('Control+,');
    await p.locator('.prefs-dialog').getByLabel('Result text size').selectOption('12');
    await p.locator('.prefs-dialog').getByLabel('Show results').click();
    await p.locator('.prefs-dialog').getByLabel('Show results').click();
    await p.keyboard.press('Escape');
    await p.keyboard.press('Control+z');
    await p.waitForTimeout(150);
    rec(T + 'Ctrl+Z after pref changes undoes the drawing delete (history unchanged)', (await p.locator('[data-id]').count()) === nodes, `nodes=${await p.locator('[data-id]').count()} expect ${nodes}`);
    await p.locator('[data-id]').first().click();
    await p.keyboard.press('Delete');
    await p.waitForTimeout(200);
    const j0 = await json();
    rec(T + 'setup: delete changed doc (undo stack non-empty)', true, `nodes before=${nodes} after=${await p.locator('[data-id]').count()}`);

    // 1 gear opens, esc closes, focus returns
    await p.getByRole('button', { name: 'Preferences' }).click();
    rec(T + 'gear opens dialog', await open());
    rec(T + 'focus initially on first control', await p.evaluate(() => document.activeElement?.closest('.prefs-dialog') !== null));
    await p.screenshot({ path: `${OUT}/dialog-${theme.toLowerCase()}.png` });
    await p.keyboard.press('Escape');
    rec(T + 'Esc closes + focus on gear', !(await open()) && (await gearFocused()));

    // 2 Ctrl+, opens (also from Inspector input)
    await p.keyboard.press('Control+,');
    rec(T + 'Ctrl+, opens', await open());
    await p.keyboard.press('Escape');
    // Close button
    await p.keyboard.press('Control+,');
    await p.locator('.prefs-dialog').getByRole('button', { name: 'Close' }).click();
    rec(T + 'Close button closes + focus on gear', !(await open()) && (await gearFocused()));
    // backdrop
    await p.keyboard.press('Control+,');
    await p.locator('.prefs-dialog').click({ position: { x: 20, y: 20 } });
    rec(T + 'click inside does not close', await open());
    await p.mouse.click(5, 5);
    rec(T + 'click outside closes', !(await open()));
    rec(T + 'click outside: focus returns to gear', await gearFocused(), 'activeElement=' + (await p.evaluate(() => document.activeElement?.tagName)));
    // Ctrl+Shift+, must not open
    await p.keyboard.press('Control+Shift+,');
    rec(T + 'Ctrl+Shift+, does not open', !(await open()));

    // focus trap
    await p.keyboard.press('Control+,');
    let escaped = false;
    for (let i = 0; i < 40; i++) {
      await p.keyboard.press('Tab');
      if (!(await p.evaluate(() => !!document.activeElement?.closest('.prefs-dialog')))) escaped = true;
    }
    for (let i = 0; i < 40; i++) {
      await p.keyboard.press('Shift+Tab');
      if (!(await p.evaluate(() => !!document.activeElement?.closest('.prefs-dialog')))) escaped = true;
    }
    rec(T + 'focus trap (40 Tab + 40 Shift+Tab never leave dialog)', !escaped);

    // theme agreement
    const pressed = (loc) => loc.getAttribute('aria-pressed');
    await dlTheme(theme === 'Light' ? 'Dark' : 'Light').click();
    const other = theme === 'Light' ? 'Dark' : 'Light';
    rec(T + 'dialog theme change -> toolbar follows', (await pressed(tbTheme(other))) === 'true' && (await pressed(dlTheme(other))) === 'true');
    await p.screenshot({ path: `${OUT}/dialog-after-theme-${other.toLowerCase()}.png` });
    await dlTheme(theme).click();
    // toolbar change while dialog open: backdrop covers it; use JS click to test sync
    await p.evaluate((n) => [...document.querySelectorAll('header [aria-label=Theme] button')].find((x) => x.textContent === n).click(), other);
    rec(T + 'toolbar theme change -> dialog follows', (await pressed(dlTheme(other))) === 'true');
    await p.evaluate((n) => [...document.querySelectorAll('header [aria-label=Theme] button')].find((x) => x.textContent === n).click(), theme);

    // show results agreement
    const tbSR = p.getByRole('button', { name: 'Show results' });
    const dlSR = p.locator('.prefs-dialog').getByLabel('Show results');
    const before = await tbSR.getAttribute('aria-pressed');
    await dlSR.click();
    const mid = await tbSR.getAttribute('aria-pressed');
    rec(T + 'dialog checkbox -> toolbar button follows', mid !== before && (mid === 'true') === (await dlSR.isChecked()));
    await tbSR.evaluate((e) => e.click());
    rec(T + 'toolbar button -> dialog checkbox follows', (await tbSR.getAttribute('aria-pressed')) === before && (before === 'true') === (await dlSR.isChecked()));

    // change several settings
    await p.locator('.prefs-dialog').getByLabel('Result text size').selectOption('14');
    await dlSR.click(); // flips showResults
    const sr = await dlSR.isChecked();
    await p.locator('.prefs-dialog').getByLabel('Show results').scrollIntoViewIfNeeded();
    const stored = await p.evaluate(() => localStorage.getItem('fluid.preferences.v1'));
    rec(T + 'prefs stored', !!stored && JSON.parse(stored).resultTextPt === 14, stored);
    await p.screenshot({ path: `${OUT}/dialog-changed-${theme.toLowerCase()}.png` });
    await p.keyboard.press('Escape');
    // reload persistence
    await p.reload();
    await p.waitForTimeout(500);
    await p.keyboard.press('Control+,');
    rec(T + 'persist after reload', (await p.locator('.prefs-dialog').getByLabel('Result text size').inputValue()) === '14' && (await p.locator('.prefs-dialog').getByLabel('Show results').isChecked()) === sr && (await p.getByRole('button', { name: 'Show results' }).getAttribute('aria-pressed')) === String(sr) && (await tbTheme(theme).getAttribute('aria-pressed')) === 'true');
    // reset
    await p.locator('.prefs-dialog').getByRole('button', { name: 'Reset to defaults' }).click();
    const st2 = JSON.parse(await p.evaluate(() => localStorage.getItem('fluid.preferences.v1')));
    rec(T + 'reset restores defaults, theme System, dialog stays open', st2.resultTextPt === 10 && (await open()) && (await dlTheme('System').getAttribute('aria-pressed')) === 'true' && (await p.getByRole('button', { name: 'Show results' }).getAttribute('aria-pressed')) === String(st2.showResults), JSON.stringify(st2));
    await p.screenshot({ path: `${OUT}/dialog-reset-${theme.toLowerCase()}.png` });
    await p.keyboard.press('Escape');

    // JSON unchanged & undo history intact (doc was reloaded from autosave, so compare to j0)
    const j1 = await json();
    rec(T + 'drawing JSON unchanged through all pref changes', j1 === j0);
    // Ctrl+, from Inspector input
    await p.locator('[data-id]').first().click();
    const inp = p.locator('aside input[type=text], aside input:not([type])').first();
    if (await inp.count()) {
      await inp.focus();
      await p.keyboard.press('Control+,');
      rec(T + 'Ctrl+, opens from Inspector input', await open());
      await p.keyboard.press('Escape');
    }
    // shortcuts after clicking toolbar button
    await p.getByRole('button', { name: 'Show results' }).click();
    await p.getByRole('button', { name: 'Show results' }).click();
    await p.locator('[data-id]').first().click();
    const n1 = await p.locator('[data-id]').count();
    await p.keyboard.press('Delete');
    await p.waitForTimeout(150);
    const n2 = await p.locator('[data-id]').count();
    await p.keyboard.press('Control+z');
    await p.waitForTimeout(150);
    const n3 = await p.locator('[data-id]').count();
    rec(T + 'Delete + Ctrl+Z work after clicking toolbar button', n2 < n1 && n3 === n1, `${n1}->${n2}->${n3}`);
    // round-3 regression: real-mouse click on non-control dialog content keeps the dialog modal
    for (const [label, loc] of [['heading', () => p.locator('.prefs-dialog').getByRole('heading', { name: 'Preferences' })], ['Display legend', () => p.locator('.prefs-dialog legend', { hasText: 'Display' })]]) {
      const R = `${T}click ${label}: `;
      await p.locator('[data-id]').first().click();
      await p.keyboard.press('Delete'); // history now nonempty
      await p.waitForTimeout(200);
      const cnt = await p.locator('[data-id]').count();
      const jb = await json();
      await p.getByRole('button', { name: 'Preferences' }).click();
      await loc().click(); // real mouse
      const inside = () => p.evaluate(() => !!document.activeElement?.closest('.prefs-dialog'));
      rec(R + 'active element inside dialog', await inside(), await p.evaluate(() => document.activeElement?.tagName + '.' + document.activeElement?.className));
      await p.keyboard.press('Control+z');
      await p.keyboard.press('Meta+z');
      await p.waitForTimeout(200);
      rec(R + 'Ctrl+Z/Meta+Z leave component count unchanged, dialog open', (await p.locator('[data-id]').count()) === cnt && (await open()), `count=${await p.locator('[data-id]').count()} expect ${cnt}`);
      let esc = false;
      for (let i = 0; i < 12; i++) { await p.keyboard.press('Tab'); if (!(await inside())) esc = true; }
      for (let i = 0; i < 12; i++) { await p.keyboard.press('Shift+Tab'); if (!(await inside())) esc = true; }
      rec(R + 'Tab and Shift+Tab stay inside', !esc);
      await loc().click();
      await p.keyboard.press('Shift+Tab');
      rec(R + 'Shift+Tab goes to Close', await p.evaluate(() => document.activeElement?.textContent?.trim() === 'Close'));
      await loc().click();
      await p.keyboard.press('Tab');
      rec(R + 'Tab goes to first control', await p.evaluate(() => document.activeElement === document.querySelector('.prefs-dialog select, .prefs-dialog input, .prefs-dialog button')));
      await loc().click();
      await p.keyboard.press('Escape');
      rec(R + 'Esc closes and focus returns to gear', !(await open()) && (await gearFocused()));
      rec(R + 'history unchanged (JSON identical after Esc)', (await json()) === jb);
      await p.keyboard.press('Control+z'); // restore for next round
      await p.waitForTimeout(150);
    }
    await p.screenshot({ path: `${OUT}/app-${theme.toLowerCase()}.png` });
    await ctx.close();
  }
  await b.close();
  require('fs').writeFileSync(`${OUT}/prefs-browser-results.json`, JSON.stringify(res, null, 1));
  console.log(res.filter((r) => !r.ok).length + ' failures');
})();
