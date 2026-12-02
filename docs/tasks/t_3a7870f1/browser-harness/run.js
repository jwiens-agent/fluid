// Real-browser checks for P2-T11. Run from /tmp/pw (playwright-core installed there):
//   URL=http://127.0.0.1:15173/ node run.js
const { chromium } = require('playwright-core');
const URL = process.env.URL || 'http://127.0.0.1:15173/';
const res = []; const rec = (n, ok, d = '') => { res.push([n, ok]); console.log((ok ? 'PASS ' : 'FAIL ') + n + (d ? '  ' + d : '')) };
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/playwright/chromium-1255/chrome-linux-arm64/chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } });
  const p = await ctx.newPage();
  await p.goto(URL); await p.evaluate(() => localStorage.clear()); await p.reload();
  await p.waitForSelector('[data-testid=canvas]'); await p.waitForTimeout(300);
  const palBtn = (n) => p.locator('nav[aria-label=Palette]').getByRole('button', { name: n, exact: true });
  const pressed = async () => p.evaluate(() => [...document.querySelectorAll('nav[aria-label=Palette] button[aria-pressed=true]')].map(e => e.textContent));
  const nodes = () => p.evaluate(() => [...document.querySelectorAll('[data-testid^=node-]')].map(e => e.getAttribute('data-testid').slice(5)));
  const ghost = () => p.locator('[data-testid=placement-ghost]');
  const cv = await p.locator('[data-testid=canvas]').boundingBox();
  const pt = (dx, dy) => [cv.x + dx, cv.y + dy];
  const n0 = (await nodes()).length;

  // 1 ghost follows pointer, snaps to grid
  await palBtn('Boiler').click();
  rec('1 Boiler button pressed', JSON.stringify(await pressed()) === '["Boiler"]');
  await p.mouse.move(...pt(300, 250)); await p.waitForTimeout(100);
  rec('1 ghost visible', await ghost().count() === 1);
  const g1 = await ghost().boundingBox();
  await p.mouse.move(...pt(500, 330)); await p.waitForTimeout(100);
  const g2 = await ghost().boundingBox();
  rec('1 ghost follows pointer', Math.abs(g2.x - g1.x) > 150 && Math.abs(g2.y - g1.y) > 40, `dx=${g2.x - g1.x} dy=${g2.y - g1.y}`);
  const cx = g2.x + g2.width / 2, cy = g2.y + g2.height / 2;
  rec('1 ghost centre within half a grid cell of pointer', Math.abs(cx - (cv.x + 500)) <= 12 && Math.abs(cy - (cv.y + 330)) <= 12, `centre ${cx},${cy}`);
  rec('1 nothing in doc while ghost shown', (await nodes()).length === n0);
  await p.screenshot({ path: '/tmp/pw/t11-ghost.png' });
  await p.mouse.move(5, 5); await p.waitForTimeout(100);
  rec('1 ghost hidden when pointer leaves canvas', await ghost().count() === 0);

  // 2 one click places where ghost was
  await p.mouse.move(...pt(500, 330)); await p.waitForTimeout(100);
  const gb = await ghost().boundingBox();
  await p.mouse.click(...pt(500, 330)); await p.waitForTimeout(200);
  let ns = await nodes();
  rec('2 exactly one new node, id B1', ns.length === n0 + 1 && ns.includes('B1'), ns.join(','));
  const nb = await p.locator('[data-testid=node-B1]').boundingBox();
  rec('2 placed centre equals ghost centre', Math.abs((nb.x + nb.width / 2) - (gb.x + gb.width / 2)) <= 2 && Math.abs((nb.y + nb.height / 2) - (gb.y + gb.height / 2)) <= 2, `node ${nb.x},${nb.y} ghost ${gb.x},${gb.y}`);
  rec('2 ghost gone, nothing highlighted', await ghost().count() === 0 && (await pressed()).length === 0);
  await p.mouse.click(...pt(700, 450)); await p.waitForTimeout(150);
  rec('2 second click places nothing', (await nodes()).length === n0 + 1);

  // next ID: second boiler
  await palBtn('Boiler').click(); await p.mouse.move(...pt(300, 450)); await p.mouse.click(...pt(300, 450)); await p.waitForTimeout(150);
  ns = await nodes(); rec('2 next boiler gets B2', ns.includes('B2'), ns.join(','));
  await palBtn('Coil').click(); await p.mouse.move(...pt(700, 450)); await p.mouse.click(...pt(700, 450)); await p.waitForTimeout(150);
  ns = await nodes(); rec('2 first coil gets C1', ns.includes('C1'), ns.join(','));

  // 3 Esc cancels
  const before = (await nodes()).length;
  await palBtn('Coil').click(); await p.mouse.move(...pt(850, 300)); await p.waitForTimeout(100);
  rec('3 coil ghost shown', await ghost().count() === 1);
  await p.keyboard.press('Escape'); await p.waitForTimeout(100);
  rec('3 Esc: ghost gone, nothing highlighted', await ghost().count() === 0 && (await pressed()).length === 0);
  await p.mouse.click(...pt(850, 300)); await p.waitForTimeout(100);
  rec('3 Esc: click afterwards places nothing', (await nodes()).length === before);

  // 4 another palette item cancels / replaces
  await palBtn('Boiler').click(); await palBtn('Chiller').click(); await p.mouse.move(...pt(850, 300)); await p.waitForTimeout(100);
  rec('4 only Chiller ghost + Chiller pressed', await ghost().count() === 1 && await ghost().getAttribute('data-object') === 'chiller' && JSON.stringify(await pressed()) === '["Chiller"]');
  rec('4 nothing placed', (await nodes()).length === before);
  await palBtn('Chiller').click(); await p.waitForTimeout(100);
  rec('4 Chiller again cancels', await ghost().count() === 0 && (await pressed()).length === 0);

  // 5 junction
  await palBtn('Junction').click(); await p.mouse.move(...pt(800, 600)); await p.waitForTimeout(100);
  const jg = await ghost().boundingBox();
  rec('5 junction ghost 20x20', Math.round(jg.width) === 20 && Math.round(jg.height) === 20, `${jg.width}x${jg.height}`);
  await p.mouse.click(...pt(800, 600)); await p.waitForTimeout(150);
  ns = await nodes(); rec('5 junction J1 placed', ns.includes('J1') && ns.length === before + 1, ns.join(','));

  // 6 pipe button
  await palBtn('Pipe').click();
  rec('6 Pipe pressed', JSON.stringify(await pressed()) === '["Pipe"]');
  await p.mouse.move(...pt(200, 200)); await p.mouse.click(...pt(800, 150)); await p.waitForTimeout(100);
  rec('6 Pipe still pressed after canvas movement/click', (await pressed()).includes('Pipe'));
  await palBtn('Boiler').click();
  rec('6 Boiler turns Pipe off', JSON.stringify(await pressed()) === '["Boiler"]');
  await palBtn('Pipe').click(); await p.mouse.move(...pt(850, 300)); await p.waitForTimeout(100);
  rec('6 Pipe cancels placement', await ghost().count() === 0 && JSON.stringify(await pressed()) === '["Pipe"]');
  await palBtn('Pipe').click();
  rec('6 Pipe again turns off', (await pressed()).length === 0);

  // 7 undo is one step
  const nb4 = (await nodes()).length;
  await palBtn('Coil').click(); await p.mouse.move(...pt(800, 750)); await p.mouse.click(...pt(800, 750)); await p.waitForTimeout(150);
  rec('7 coil placed', (await nodes()).length === nb4 + 1);
  await p.keyboard.press('Control+z'); await p.waitForTimeout(150);
  let after = await nodes();
  rec('7 one Ctrl+Z removes just that coil', after.length === nb4 && !after.includes('C2'), after.join(','));
  const undoBtn = p.getByRole('button', { name: /undo/i }).first();
  const redoBtn = p.getByRole('button', { name: /redo/i }).first();
  if (await redoBtn.count()) { await redoBtn.click(); await p.waitForTimeout(150); rec('7 redo restores', (await nodes()).includes('C2')); await undoBtn.click(); await p.waitForTimeout(150); rec('7 toolbar undo again removes it', !(await nodes()).includes('C2')); }
  else rec('7 redo button present', false);

  const fails = res.filter(r => !r[1]).length;
  console.log(`\n${res.length - fails}/${res.length} passed`);
  await b.close(); process.exit(fails ? 1 : 0);
})();
