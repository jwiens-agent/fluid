// Tester P2-T1 AC6: the app still behaves like v1 in headless Chromium.
// Run: cd ui && npm run build && (npx vite preview --port 4173 &) ; then
//   cd /tmp/pw && CHROMIUM=<chrome> BASE=http://localhost:4173 node <repo>/docs/tasks/t_37d9925f/tester/v1-smoke.mjs
import { createRequire } from 'module'
const require = createRequire('/tmp/pw/')
const { chromium } = require('playwright-core')
const BASE = process.env.BASE || 'http://localhost:4173'
let fails = 0
const rec = (n, ok, d = '') => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'} ${n} ${d}`) }
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } })
const page = await ctx.newPage()
const errors = []
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
page.on('pageerror', (e) => errors.push(String(e)))
await page.goto(BASE); await page.waitForSelector('.react-flow')
const palette = await page.getByRole('navigation', { name: 'Palette' }).innerText()
for (const n of ['Boiler', 'Chiller', 'Coil', 'Junction']) rec(`palette has ${n}`, palette.includes(n))
const click = (n) => page.getByRole('button', { name: n, exact: true }).first().click()
await click('Boiler'); await click('Coil')
const ids = await page.evaluate(() => [...document.querySelectorAll('.react-flow__node')].map((e) => e.dataset.id).sort())
rec('B1 and C1 created', JSON.stringify(ids) === '["B1","C1"]', JSON.stringify(ids))
const drag = async (id, x, y) => {
  const b = await page.locator(`.react-flow__node[data-id="${id}"]`).boundingBox()
  await page.mouse.move(b.x + b.width / 2, b.y + 8); await page.mouse.down(); await page.mouse.move(x, y, { steps: 8 }); await page.mouse.up()
}
const vp = await page.locator('.react-flow').boundingBox()
await drag('C1', vp.x + 600, vp.y + 300); await drag('B1', vp.x + 150, vp.y + 300)
const handle = async (id, kind) => { const b = await page.locator(`.react-flow__node[data-id="${id}"] .react-flow__handle.${kind}`).first().boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2] }
const [x1, y1] = await handle('B1', 'source'); const [x2, y2] = await handle('C1', 'target')
await page.mouse.move(x1, y1); await page.mouse.down(); await page.mouse.move((x1 + x2) / 2, (y1 + y2) / 2, { steps: 5 }); await page.mouse.move(x2, y2, { steps: 5 }); await page.mouse.up()
await page.waitForTimeout(200)
rec('one edge drawn', (await page.locator('.react-flow__edge').count()) === 1)
await page.getByRole('tab', { name: /JSON/ }).click()
const j = JSON.parse(await page.locator('pre').first().innerText())
rec('JSON version is 1', j.version === 1, `version=${j.version}`)
rec('pipe uses from/to', j.pipes.length === 1 && j.pipes[0].from?.id === 'B1' && j.pipes[0].to?.id === 'C1' && !('a' in j.pipes[0]) && !('route' in j.pipes[0]), JSON.stringify(j.pipes))
await page.getByRole('tab', { name: /Inspector/ }).click()
await page.getByTestId('node-C1').click()
rec('inspector shows coil load field', (await page.getByLabel(/Load/).count()) > 0)
await page.reload(); await page.waitForSelector('.react-flow')
rec('reload keeps nodes', (await page.locator('.react-flow__node').count()) === 2)
rec('reload keeps edge', (await page.locator('.react-flow__edge').count()) === 1)
await page.getByRole('button', { name: 'Calculate' }).click()
await page.waitForTimeout(1500)
console.log('status:', (await page.locator('.calc-status').innerText().catch(() => '?')).replace(/\n/g, ' | '))
await page.screenshot({ path: '/tmp/p2t1-smoke.png' })
rec('no console errors (excluding engine-unreachable network noise)', errors.filter((e) => !/Failed to load resource|50\d|ECONN|proxy/i.test(e)).length === 0, JSON.stringify(errors))
console.log('raw console errors:', JSON.stringify(errors))
await browser.close()
process.exit(fails ? 1 : 0)
