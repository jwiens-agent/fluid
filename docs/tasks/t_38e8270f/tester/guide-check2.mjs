// Tester T13: guide sections 6 (errors, banner) and 7 (persistence, reset). ENGINE_PID = pid of the engine under test; ENGINE_CMD restarts it.
import { createRequire } from 'module'
import fs from 'fs'
import path from 'path'
import { spawn } from 'child_process'
const require = createRequire('/tmp/pw/')
const { chromium } = require('playwright-core')
const repo = path.resolve(new URL('.', import.meta.url).pathname, '../../../..')
const BASE = process.env.BASE || 'http://localhost:5173'
const results = []
const rec = (n, ok, d = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${n} ${d}`) }
const ac5 = fs.readFileSync(`${repo}/schema/examples/valid/ac5-parallel-coils.json`, 'utf8')
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } }); const page = await ctx.newPage()
await page.goto(BASE); await page.waitForSelector('.react-flow')
await page.evaluate((d) => localStorage.setItem('fluid.drawing.v1', d), ac5); await page.reload(); await page.waitForSelector('.react-flow')
const calc = page.getByRole('button', { name: 'Calculate' }); const status = () => page.locator('.calc-status').innerText()
// s6 delete a pipe leaving a coil (C2 out -> J2): click edge and Delete
await page.locator('.react-flow__edge').nth(5).click({ force: true }); await page.keyboard.press('Delete')
const edges = await page.locator('.react-flow__edge').count(); rec('pipe deleted', edges === 7, String(edges))
await calc.click(); await page.getByText(/error/).first().waitFor()
rec('status 1 error', (await status()) === '1 error — see the Issues tab', await status())
const outlined = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="node-"]')].filter((e) => getComputedStyle(e).borderColor === 'rgb(198, 40, 40)').map((e) => e.dataset.testid))
rec('one coil outlined red', outlined.length === 1 && /node-C\d/.test(outlined[0]), JSON.stringify(outlined))
console.log('tooltip:', await page.getByTestId(outlined[0]).getAttribute('title'))
await page.getByRole('tab', { name: /Issues/ }).click(); const btn = page.locator('.issue-button').first(); console.log('issue:', await btn.innerText()); await btn.click()
rec('issue click selects coil', await page.evaluate((t) => document.querySelector(`[data-testid="${t}"]`).closest('.react-flow__node').classList.contains('selected'), outlined[0]))
// s7 persistence
await page.waitForTimeout(1000); await page.reload(); await page.waitForSelector('.react-flow')
rec('drawing persists after reload', (await page.locator('.react-flow__node').count()) === 6 && (await page.locator('.react-flow__edge').count()) === 7)
page.once('dialog', (d) => d.accept()); await page.getByRole('button', { name: 'New drawing' }).click(); await page.waitForTimeout(800)
rec('New drawing empties canvas', (await page.locator('.react-flow__node').count()) === 0)
console.log('stored after reset:', await page.evaluate(() => localStorage.getItem('fluid.drawing.v1')))
await page.evaluate((d) => localStorage.setItem('fluid.drawing.v1', d), ac5); await page.evaluate(() => localStorage.removeItem('fluid.drawing.v1')); await page.reload(); await page.waitForSelector('.react-flow')
rec('removeItem + reload empty', (await page.locator('.react-flow__node').count()) === 0)
// s6 banner
await page.evaluate((d) => localStorage.setItem('fluid.drawing.v1', d), ac5); await page.reload(); await page.waitForSelector('.react-flow')
process.kill(+process.env.ENGINE_PID); await page.waitForTimeout(800)
await calc.click(); await page.getByRole('alert').waitFor()
const b = await page.getByRole('alert').innerText(); rec('banner text', b === 'Engine not reachable — start it with `cargo run -p fluid-api`', b)
spawn(process.env.ENGINE_BIN, [], { detached: true, stdio: 'ignore', env: { ...process.env, FLUID_ADDR: '127.0.0.1:9000' } }).unref(); await page.waitForTimeout(1500)
await calc.click(); await page.getByText('Calculated').first().waitFor(); rec('banner gone after restart', (await page.locator('.engine-banner').count()) === 0)
await browser.close(); console.log(`${results.filter(Boolean).length}/${results.length} passed`); process.exit(results.every(Boolean) ? 0 : 1)
