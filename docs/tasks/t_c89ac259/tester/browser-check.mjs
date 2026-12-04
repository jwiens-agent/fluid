// Tester real-browser checks for P3-T6 (headless Chromium). Needs `npm run dev -- --port 5199` in ui/.
// Playwright lives in /tmp/pw, never in the repo.
// Run: cd /tmp/pw && CHROMIUM=<chrome> node <repo>/docs/tasks/t_c89ac259/tester/browser-check.mjs
import { createRequire } from 'module'
import fs from 'fs'
import path from 'path'
const require = createRequire('/tmp/pw/')
const { chromium } = require('playwright-core')
const repo = path.resolve(new URL('.', import.meta.url).pathname, '../../../..')
const BASE = process.env.BASE || 'http://localhost:5199/'
const doc = fs.readFileSync(`${repo}/schema/examples/v2/valid/ac5-bent.json`, 'utf8')
const results = []
const rec = (n, ok, d = '') => { results.push({ n, ok }); console.log(`${ok ? 'PASS' : 'FAIL'} ${n} ${d}`) }

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 } })
const page = await ctx.newPage()
await page.addInitScript((d) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('fluid.drawing.v2', d); sessionStorage.setItem('seeded', '1') } }, doc)
await page.goto(BASE)
await page.waitForSelector('.react-flow')
await page.waitForSelector('[data-testid="pipe-P2"]')

const seg = (p, i) => page.locator(`path.pipe-hit[data-pipe-id="${p}"][data-segment="${i}"]`)
const center = async (p, i) => { const b = await seg(p, i).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, b } }
const routes = async () => { await page.waitForTimeout(900); return page.evaluate(() => { const d = JSON.parse(localStorage.getItem('fluid.drawing.v2')); return Object.fromEntries(d.pipes.map((p) => [p.id, p.route.map((q) => `${q.x},${q.y}`).join(' ')])) }) }
const halos = () => page.locator('path.pipe-halo-active').evaluateAll((els) => els.map((e) => `${e.closest('[data-pipe-id]').getAttribute('data-pipe-id')}:${e.getAttribute('data-active-segment')}`).sort())
const insp = async () => (await page.locator('aside, .inspector, [data-testid="inspector"]').allInnerTexts()).join('|')
const notice = async () => (await page.locator('.notice, [role="status"], [role="alert"]').allInnerTexts()).join('|')
const ctrlClick = async (p, i) => { const c = await center(p, i); await page.keyboard.down('Control'); await page.mouse.click(c.x, c.y); await page.keyboard.up('Control') }
const undo = async () => { await page.locator('.react-flow').focus().catch(() => {}); await page.keyboard.press('Control+z') }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const R0 = await routes()
const cell = (await center('P5', 1)).b.height / 12

// B1
let c = await center('P2', 1); await page.mouse.click(c.x, c.y)
let h = await halos(); rec('B1 one segment halo', same(h, ['P2:1']), JSON.stringify(h))
rec('B1 pipe halo present', (await page.locator('[data-testid="pipe-P2"] .pipe-halo').count()) === 1)
console.log('inspector:', (await insp()).replace(/\s+/g, ' ').slice(0, 200))
// B2
await ctrlClick('P2', 3); await ctrlClick('P5', 1)
h = await halos(); rec('B2 three halos, same+different pipes', same(h, ['P2:1', 'P2:3', 'P5:1']), JSON.stringify(h))
const t2 = await insp(); rec('B2 inspector 2 objects selected', /2 objects selected/i.test(t2), t2.replace(/\s+/g, ' ').slice(0, 120))
// B3: drag P5:1 (x=26) right 2 cells
c = await center('P5', 1)
await page.keyboard.down("Control"); await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.mouse.move(c.x + cell, c.y, { steps: 5 }); await page.mouse.move(c.x + 2 * cell, c.y, { steps: 5 }); await page.mouse.up(); await page.keyboard.up("Control")
let R1 = await routes(); h = await halos()
console.log('after drag', JSON.stringify({ P2: R1.P2, P5: R1.P5 }), JSON.stringify(h))
rec('B3 P5 vertical seg moved +2', /26,11 28,11|28,11/.test(R1.P5) && R1.P5.includes('28,23'), R1.P5)
rec('B3 P2 segments moved +2 too', R1.P2.includes('18,10 18,7') && R1.P2.includes('22,7 22,11'), R1.P2)
rec('B3 still selected (3 halos)', h.length === 3, JSON.stringify(h))
await undo(); let R2 = await routes()
rec('B3 one undo restores all', same(R2, R0), '')
// B4: Esc mid-drag
await ctrlClick('P5', 1) // currently selection may be reset after undo; rebuild
c = await center('P5', 1)
await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.mouse.move(c.x + 2 * cell, c.y, { steps: 8 })
await page.keyboard.press('Escape'); await page.mouse.move(c.x + 3 * cell, c.y, { steps: 3 }); await page.mouse.up()
let R3 = await routes()
rec('B4 Esc mid-drag cancels (doc unchanged)', same(R3, R0), JSON.stringify(R3.P5))
rec('B4 no notice', (await notice()).trim() === '', await notice())
await undo(); rec('B4 no undo step added (undo is a no-op)', same(await routes(), R0))
// B4b: Esc while Ctrl still held cancels a Ctrl-press drag
await page.keyboard.press('Escape')
c = await center('P2', 1); await page.mouse.click(c.x, c.y); await ctrlClick('P5', 1)
c = await center('P5', 1)
await page.keyboard.down('Control'); await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.mouse.move(c.x + 2 * cell, c.y, { steps: 8 })
await page.keyboard.press('Escape'); await page.mouse.move(c.x + 3 * cell, c.y, { steps: 3 }); await page.mouse.up(); await page.keyboard.up('Control')
rec('B4b Esc with Ctrl held cancels (doc unchanged)', same(await routes(), R0), '')
rec('B4b no notice', (await notice()).trim() === '', await notice())
await undo(); rec('B4b no undo step added', same(await routes(), R0))
// B5: arrows
await page.keyboard.press('Escape')
c = await center('P2', 1); await page.mouse.click(c.x, c.y); await ctrlClick('P5', 1)
await page.keyboard.press('ArrowRight'); let a1 = await routes()
await page.keyboard.press('ArrowRight'); let a2 = await routes()
rec('B5 1st press +1 both', a1.P2.includes('17,10 17,7') && a1.P5.includes('27,11 27,23'), a1.P2 + ' / ' + a1.P5)
rec('B5 2nd press +1 both', a2.P2.includes('18,10 18,7') && a2.P5.includes('28,11 28,23'), a2.P2 + ' / ' + a2.P5)
await undo(); rec('B5 undo 1 -> after first press', same(await routes(), a1))
await undo(); rec('B5 undo 2 -> original', same(await routes(), R0))
// B6: horizontal segment, ArrowRight no-op, ArrowUp moves
await page.keyboard.press('Escape')
c = await center('P2', 2); await page.mouse.click(c.x, c.y)
await page.keyboard.press('ArrowRight'); rec('B6 ArrowRight no change', same(await routes(), R0)); rec('B6 no notice', (await notice()).trim() === '', await notice())
await page.keyboard.press('ArrowUp'); const u = await routes(); rec('B6 ArrowUp moves it (y 7->6)', u.P2 !== R0.P2 && u.P2.includes('16,6 20,6'), u.P2)
await undo()
// B7: delete
await page.keyboard.press('Escape'); c = await center("P2", 1); await page.mouse.click(c.x, c.y); await page.keyboard.press("Delete")
const d1 = await routes(); rec('B7 whole pipe deleted', d1.P2 === undefined, '')
await undo(); rec('B7 undo restores', same(await routes(), R0))
// B8: plain drag of one segment
await page.keyboard.press('Escape'); c = await center('P5', 1); await page.mouse.click(c.x, c.y)
await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.mouse.move(c.x + cell, c.y, { steps: 6 }); await page.mouse.up()
const m1 = await routes(); rec('B8 plain drag moves segment +1', m1.P5.includes('27,11 27,23'), m1.P5)
await undo(); rec('B8 one undo', same(await routes(), R0))
// B9: Esc clears
c = await center('P5', 1); await page.mouse.click(c.x, c.y); await page.keyboard.press('Escape')
h = await halos(); rec('B9 Esc clears selection', h.length === 0, JSON.stringify(h))
// B4c: reopen same file keeps selection
await page.keyboard.press('Escape')
c = await center('P2', 1); await page.mouse.click(c.x, c.y)
rec('B4c precondition P2:1 selected', same(await halos(), ['P2:1']))
const fin = page.locator('input[type="file"]').first()
rec('B4c file input exists', (await fin.count()) > 0)
await fin.setInputFiles(`${repo}/schema/examples/v2/valid/ac5-bent.json`)
await page.waitForTimeout(800)
h = await halos(); rec('B4c selection kept after reopening same file', same(h, ['P2:1']), JSON.stringify(h))
rec('B4c doc unchanged', same(await routes(), R0))
await page.screenshot({ path: '/tmp/p3t6-final.png' })
await browser.close()
const fails = results.filter((r) => !r.ok)
console.log(`\n${results.length - fails.length}/${results.length} passed`)
process.exit(fails.length ? 1 : 0)
