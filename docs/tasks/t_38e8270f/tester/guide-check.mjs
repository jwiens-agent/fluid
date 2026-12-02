// Tester T13: follow the owner guide in headless Chromium. Route A (hand-drawn AC5) and Route B (localStorage shortcut).
// Run: cd /tmp/pw && CHROMIUM=<chrome> BASE=http://[::1]:5173 node <repo>/docs/tasks/t_38e8270f/tester/guide-check.mjs
import { createRequire } from 'module'
import fs from 'fs'
import path from 'path'
const require = createRequire('/tmp/pw/')
const { chromium } = require('playwright-core')
const repo = path.resolve(new URL('.', import.meta.url).pathname, '../../../..')
const BASE = process.env.BASE || 'http://localhost:5173'
const results = []
const rec = (n, ok, d = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${n} ${d}`) }
const near = (v, o, tol = 0.005) => Math.abs(v - o) / o <= tol
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
const oracle = { C1: [2994.925, 6.163, '180.0', '160.0'], C2: [2661.556, 5.477, '180.0', '165.0'], C3: [2494.621, 5.1334, '180.0', '170.0'], B1: [8151.102, 16.7734, '180.0', '164.7'] }

async function checkResults(page, tag) {
  await page.getByRole('button', { name: 'Calculate' }).click()
  await page.getByText('Calculated').first().waitFor({ timeout: 10000 })
  rec(`${tag} status Calculated`, (await page.locator('.calc-status').innerText()) === 'Calculated')
  for (const [id, [lb, gpm, a, b]] of Object.entries(oracle)) {
    const t = await page.getByTestId(`result-${id}`).innerText()
    const m = t.replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*lb\/hr/); const g = t.match(/(\d+\.\d+)\s*GPM/)
    rec(`${tag} ${id} within 0.5%`, !!(m && g && near(+m[1], lb) && near(+g[1], gpm) && t.includes(a) && t.includes(b)), t.replace(/\n/g, ' | '))
  }
  for (const id of ['J1', 'J2']) { const t = await page.getByTestId(`result-${id}`).innerText(); console.log(id, t.replace(/\n/g, ' | ')); rec(`${tag} ${id} no GPM`, !/GPM/.test(t) && /lb\/hr/.test(t)) }
  const labels = (await page.locator('.pipe-label').evaluateAll((els) => els.map((e) => e.textContent ?? ''))).filter((t) => /lb\/hr/.test(t)); console.log(tag, 'labels', JSON.stringify(labels))
  rec(`${tag} 8 pipe labels`, labels.length >= 8, String(labels.length))
  rec(`${tag} labels 180.0 F and 164.7 F`, labels.some((l) => /180\.0 ?F/.test(l)) && labels.some((l) => /164\.7 ?F/.test(l)))
  await page.getByTestId('node-B1').click()
  console.log(tag, 'inspector results:', (await page.getByRole('region', { name: 'Results' }).innerText()).replace(/\n/g, ' | '))
  await page.screenshot({ path: `/tmp/t13-${tag}.png` })
}

// Route B
{
  const ac5 = fs.readFileSync(`${repo}/schema/examples/valid/ac5-parallel-coils.json`, 'utf8')
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } }); const page = await ctx.newPage()
  await page.goto(BASE); await page.waitForSelector('.react-flow')
  await page.evaluate((d) => localStorage.setItem('fluid.drawing.v1', d), ac5)
  await page.reload(); await page.waitForSelector('.react-flow')
  await checkResults(page, 'RouteB')
  await ctx.close()
}
// Route A
{
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } }); const page = await ctx.newPage()
  await page.goto(BASE); await page.waitForSelector('.react-flow')
  const click = (n) => page.getByRole('button', { name: n, exact: true }).first().click()
  await click('Boiler'); for (let i = 0; i < 3; i++) await click('Coil'); for (let i = 0; i < 2; i++) await click('Junction')
  const ids = await page.evaluate(() => [...document.querySelectorAll('.react-flow__node')].map((e) => e.dataset.id))
  console.log('ids in creation order', ids); rec('ids B1,C1,C2,C3,J1,J2', JSON.stringify(ids.slice().sort()) === JSON.stringify(['B1', 'C1', 'C2', 'C3', 'J1', 'J2']))
  const drag = async (id, x, y) => {
    const loc = page.locator(`.react-flow__node[data-id="${id}"]`); const b = await loc.boundingBox()
    const sx = id.startsWith('J') ? b.x + b.width / 2 : b.x + b.width / 2, sy = id.startsWith('J') ? b.y + b.height / 2 : b.y + 8
    await page.mouse.move(sx, sy); await page.mouse.down(); await page.mouse.move(x, y, { steps: 8 }); await page.mouse.up()
  }
  // move last-created first so earlier ones are not covered
  const vp = await page.locator('.react-flow').boundingBox()
  const X = (dx) => vp.x + dx, Y = (dy) => vp.y + dy
  await drag('J2', X(900), Y(500)); await drag('J1', X(300), Y(200)); await drag('C3', X(600), Y(400)); await drag('C2', X(600), Y(250)); await drag('C1', X(600), Y(100)); await drag('B1', X(80), Y(300))
  await page.screenshot({ path: '/tmp/t13-A-placed.png' })
  const set = async (id, label, v) => { await page.getByTestId(`node-${id}`).click(); const f = page.getByLabel(label).first(); await f.fill(String(v)); await f.blur() }
  await set('C1', /Load/, 60000); await set('C1', /dT/i, 20); await set('C2', /Load/, 40000); await set('C2', /dT/i, 15); await set('C3', /Load/, 25000); await set('C3', /dT/i, 10)
  const handle = async (id, kind) => { const h = page.locator(`.react-flow__node[data-id="${id}"] .react-flow__handle.${kind}`).first(); const b = await h.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2] }
  const pipe = async (a, ak, b, bk) => { const [x1, y1] = await handle(a, ak); const [x2, y2] = await handle(b, bk); await page.mouse.move(x1, y1); await page.mouse.down(); await page.mouse.move((x1 + x2) / 2, (y1 + y2) / 2, { steps: 5 }); await page.mouse.move(x2, y2, { steps: 5 }); await page.mouse.up() }
  const before = async () => await page.locator('.react-flow__edge').count()
  const plan = [['B1', 'source', 'J1', 'target'], ['J1', 'source', 'C1', 'target'], ['J1', 'source', 'C2', 'target'], ['J1', 'source', 'C3', 'target'], ['C1', 'source', 'J2', 'target'], ['C2', 'source', 'J2', 'target'], ['C3', 'source', 'J2', 'target'], ['J2', 'source', 'B1', 'target']]
  for (const [a, ak, b, bk] of plan) { const n = await before(); await pipe(a, ak, b, bk); await page.waitForTimeout(150); rec(`pipe ${a}->${b}`, (await before()) === n + 1) }
  await page.screenshot({ path: '/tmp/t13-A-pipes.png' })
  await page.getByRole('tab', { name: /JSON/ }).click(); const j = JSON.parse(await page.locator('pre').first().innerText())
  console.log('pipes', JSON.stringify(j.pipes.map((p) => `${p.from.id}${p.from.port ? '.' + p.from.port : ''}>${p.to.id}${p.to.port ? '.' + p.to.port : ''}`)))
  await page.getByRole('tab', { name: /Inspector/ }).click()
  await checkResults(page, 'RouteA')
  await ctx.close()
}
await browser.close()
console.log(`${results.filter(Boolean).length}/${results.length} passed`); process.exit(results.every(Boolean) ? 0 : 1)
