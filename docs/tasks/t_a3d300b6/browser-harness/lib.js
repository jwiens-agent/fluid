const { chromium } = require('playwright-core');
const fs = require('fs');
const URL = process.env.URL || 'http://127.0.0.1:15180/';
const KEY = process.env.KEY || 'fluid.drawing.v2';
const FIX = '/Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_a3d300b6/schema/examples/v2/valid/';
const results = [];
function rec(name, ok, detail = '') {
  results.push([name, ok, detail]);
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? '  ' + detail : ''));
}
async function launch() {
  return chromium.launch({ executablePath: '/opt/playwright/chromium-1255/chrome-linux-arm64/chrome', args: ['--no-sandbox'] });
}
async function load(b, docStr) {
  const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await p.goto(URL);
  await p.evaluate(([k, s]) => localStorage.setItem(k, s), [KEY, docStr]);
  await p.reload();
  await p.waitForSelector('.react-flow__node');
  await p.waitForTimeout(300);
  await p.evaluate(() => {
    window.__dp = [];
    window.addEventListener('keydown', (e) => window.__dp.push([e.key, e.defaultPrevented]));
  });
  return { p, ctx };
}
// Flush autosave and return the stored doc string.
async function raw(p) {
  return p.evaluate((k) => {
    window.dispatchEvent(new Event('pagehide'));
    return JSON.stringify(JSON.parse(localStorage.getItem(k)));
  }, KEY);
}
async function doc(p) { return JSON.parse(await raw(p)); }
async function sel(p) {
  return p.evaluate(() => {
    const out = [];
    document.querySelectorAll('.react-flow__node').forEach((n) => {
      if (n.querySelector('.selected') || n.classList.contains('selected')) out.push(n.getAttribute('data-id'));
    });
    document.querySelectorAll('[data-pipe-id]').forEach((g) => {
      if (g.querySelector('.pipe-halo')) out.push(g.getAttribute('data-pipe-id'));
    });
    return out.sort();
  });
}
async function centre(p, id) {
  const bb = await p.locator(`.react-flow__node[data-id="${id}"]`).boundingBox();
  return { x: bb.x + bb.width / 2, y: bb.y + bb.height / 2, bb };
}
async function click(p, id, mods = []) {
  const c = await centre(p, id);
  const off = id.startsWith('J') ? 8 : 0;
  for (const m of mods) await p.keyboard.down(m);
  await p.mouse.click(c.x - off, c.y - off);
  for (const m of mods) await p.keyboard.up(m);
  await p.waitForTimeout(80);
}
async function vp(p) {
  const t = await p.evaluate(() => document.querySelector('.react-flow__viewport').style.transform);
  const m = t.match(/translate\(([-\d.]+)px, ([-\d.]+)px\) scale\(([-\d.]+)\)/);
  return { tx: +m[1], ty: +m[2], k: +m[3] };
}
async function canvasRect(p) {
  return p.evaluate(() => { const r = document.querySelector('.react-flow').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
}
// screen point of grid point
async function gridToScreen(p, gx, gy) {
  const v = await vp(p); const r = await canvasRect(p);
  return { x: r.x + v.tx + gx * 20 * v.k, y: r.y + v.ty + gy * 20 * v.k };
}
async function screenToGrid(p, sx, sy) {
  const v = await vp(p); const r = await canvasRect(p);
  return { x: (sx - r.x - v.tx) / (20 * v.k), y: (sy - r.y - v.ty) / (20 * v.k) };
}
function pos(d) {
  const m = {};
  for (const c of d.components) m[c.id] = [c.position.x, c.position.y];
  for (const n of d.nodes) m[n.id] = [n.position.x, n.position.y];
  return m;
}
module.exports = { chromium, fs, URL, KEY, FIX, results, rec, launch, load, raw, doc, sel, centre, click, vp, canvasRect, gridToScreen, screenToGrid, pos };
