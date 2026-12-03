const { chromium } = require('playwright-core');
const fs = require('fs');
exports.URL = 'http://127.0.0.1:15175/';
exports.FIX = '/Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_783650eb/schema/examples/v2/valid/ac5-bent.json';
exports.open = async (doc, scheme='light') => {
  const b = await chromium.launch({ executablePath: '/opt/playwright/chromium-1255/chrome-linux-arm64/chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 1400, height: 900 }, colorScheme: scheme });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await p.goto(exports.URL);
  await p.evaluate(([k, s]) => localStorage.setItem(k, s), ['fluid.drawing.v2', JSON.stringify(doc)]);
  await p.reload(); await p.waitForSelector('[data-testid=canvas]'); await p.waitForTimeout(600);
  await p.evaluate(async () => { window.__S = (await import('/src/store.ts')).useFluidStore });
  return { b, p, ctx };
};
exports.base = () => { const d = JSON.parse(fs.readFileSync(exports.FIX,'utf8')); d.components.forEach(c=>delete c.color); d.pipes.forEach(c=>delete c.color); return d };
