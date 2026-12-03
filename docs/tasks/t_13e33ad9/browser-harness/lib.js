const { chromium } = require('playwright-core');
exports.URL = 'http://127.0.0.1:15180/';
exports.open = async () => {
  const b = await chromium.launch({ executablePath: '/opt/playwright/chromium-1255/chrome-linux-arm64/chrome', args: ['--no-sandbox'] });
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  await p.goto(exports.URL); await p.evaluate(() => localStorage.clear()); await p.reload();
  await p.waitForSelector('[data-testid=canvas]'); await p.waitForTimeout(300);
  const cv = await p.locator('[data-testid=canvas]').boundingBox();
  const pal = (n) => p.locator('nav[aria-label=Palette]').getByRole('button', { name: n, exact: true });
  const place = async (n, dx, dy) => { await pal(n).click(); await p.mouse.move(cv.x + dx, cv.y + dy); await p.waitForTimeout(80); await p.mouse.click(cv.x + dx, cv.y + dy); await p.waitForTimeout(120); };
  const doc = async () => { await p.waitForTimeout(900); return p.evaluate(() => JSON.parse(localStorage.getItem('fluid.drawing.v2'))) };
  const port = async (id, which) => { const b = await p.locator(`[data-testid=node-${id}] [data-port=${which}]`).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const click = async (x, y) => { await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.up(); await p.waitForTimeout(120); };
  return { b, p, cv, pal, place, doc, port, click };
};
