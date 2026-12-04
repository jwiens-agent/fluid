// Tester real-browser checks for P3-T7 (headless Chromium). Needs `npm run dev -- --port 5199` in ui/.
// Run: cd /tmp/pw && CHROMIUM=<chrome> node <repo>/docs/tasks/t_9987fe6e/tester/browser-check.mjs
import { createRequire } from 'module'
import fs from 'fs'
import path from 'path'
const require = createRequire('/tmp/pw/')
const { chromium } = require('playwright-core')
const repo = path.resolve(new URL('.', import.meta.url).pathname, '../../../..')
const BASE = process.env.BASE || 'http://localhost:5199/'
const doc = fs.readFileSync(`${repo}/schema/examples/v2/valid/ac5-bent.json`, 'utf8')
let fails = 0
const rec = (n, ok, d = '') => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'} ${n} ${d}`) }
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
const page = await (await browser.newContext({ viewport: { width: 1500, height: 950 } })).newPage()
await page.addInitScript((d) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('fluid.drawing.v2', d); sessionStorage.setItem('seeded', '1') } }, doc)
await page.goto(BASE)
await page.waitForSelector('.react-flow')
await page.waitForSelector('[data-testid="pipe-P2"]')
const seg = (p, i) => page.locator(`path.pipe-hit[data-pipe-id="${p}"][data-segment="${i}"]`)
const center = async (p, i) => { const b = await seg(p, i).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, b } }
// A point on the node that is really topmost (pipe hit paths can cover a junction's centre).
const node = async (id) => {
  const b = await page.locator(`[data-testid="node-${id}"]`).boundingBox()
  for (const [fx, fy] of [[0.5, 0.5], [0.15, 0.15], [0.85, 0.15], [0.15, 0.85], [0.85, 0.85], [0.5, 0.1], [0.5, 0.9], [0.1, 0.5], [0.9, 0.5]]) {
    const x = b.x + b.width * fx, y = b.y + b.height * fy
    if (await page.evaluate(([x, y, id]) => !!document.elementFromPoint(x, y)?.closest(`[data-testid="node-${id}"]`), [x, y, id])) return { x, y }
  }
  throw new Error('no clickable point on node ' + id)
}
const snap = async () => { await page.waitForTimeout(900); return page.evaluate(() => { const d = JSON.parse(localStorage.getItem('fluid.drawing.v2')); return JSON.stringify([d.components.map((c) => [c.id, c.position]), d.nodes.map((c) => [c.id, c.position]), d.pipes.map((p) => [p.id, p.route])]) }) }
const halos = () => page.locator('path.pipe-halo-active').evaluateAll((els) => els.map((e) => `${e.closest('[data-pipe-id]').getAttribute('data-pipe-id')}:${e.getAttribute('data-active-segment')}`).sort())
const selNodes = () => page.locator('[data-testid^="node-"]').evaluateAll((els) => els.filter((e) => e.classList.contains('selected') || e.querySelector('.selected')).map((e) => e.getAttribute('data-node-id')).sort())
const notice = async () => (await page.locator('.notice, [role="status"], [role="alert"]').allInnerTexts()).join('|').trim()
const mod = async (k, f) => { if (k) await page.keyboard.down(k); await f(); if (k) await page.keyboard.up(k) }
const ctrlClickAt = (pt) => mod('Control', () => page.mouse.click(pt.x, pt.y))
const undo = async () => { await page.keyboard.press('Control+z') }
const drag = async (from, dx, dy, { ctrl = false, esc = false } = {}) => {
  await mod(ctrl ? 'Control' : null, async () => {
    await page.mouse.move(from.x, from.y); await page.mouse.down()
    await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 5 })
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 5 })
    if (esc) { await page.keyboard.press('Escape'); await page.mouse.move(from.x + dx + 20, from.y + dy, { steps: 3 }) }
    await page.mouse.up()
  })
}
const R0 = await snap()
const cell = (await center('P5', 1)).b.height / 12
const reset = async () => { await page.keyboard.press('Escape'); await page.mouse.click(1400, 900) }
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// M1: several segments on one pipe (P2:1,P2:3) -> drag, all move, selection unchanged, one undo
let c = await center('P2', 1); await page.mouse.click(c.x, c.y)
c = await center('P2', 3); await ctrlClickAt(c)
let h0 = await halos(); rec('M1 two segments of P2 selected', eq(h0, ['P2:1', 'P2:3']), JSON.stringify(h0))
c = await center('P2', 3); await drag(c, 2 * cell, 0)
let R1 = await snap(); let h1 = await halos()
rec('M1 drag changed doc', R1 !== R0); rec('M1 selection unchanged', eq(h1, h0), JSON.stringify(h1))
await undo(); rec('M1 one undo restores', (await snap()) === R0)

// M2: segments on different pipes (P2:1, P5:1)
await reset(); c = await center('P2', 1); await page.mouse.click(c.x, c.y); await ctrlClickAt(await center('P5', 1))
h0 = await halos(); rec('M2 segments on different pipes', eq(h0, ['P2:1', 'P5:1']), JSON.stringify(h0))
await drag(await center('P5', 1), 2 * cell, 0)
R1 = await snap(); h1 = await halos()
rec('M2 both pipes moved', JSON.parse(R1)[2].find((p) => p[0] === 'P2')[1].some((q) => q.x === 18) && JSON.parse(R1)[2].find((p) => p[0] === 'P5')[1].some((q) => q.x === 28), '')
rec('M2 selection unchanged', eq(h1, h0)); await undo(); rec('M2 one undo', (await snap()) === R0)

// M3: mixed: segments P2:1 + P5:1 + component C1 + junction J2; press each kind and drag
for (const pressKind of ['segment', 'component', 'junction']) {
  await reset(); await page.mouse.click((await center('P2', 1)).x, (await center('P2', 1)).y)
  await ctrlClickAt(await center('P5', 1)); await ctrlClickAt(await node('C1')); await ctrlClickAt(await node('J2'))
  const sh = await halos(), sn = await selNodes()
  rec(`M3[${pressKind}] mixed selection built`, sh.length === 2 && sn.includes('C1') && sn.includes('J2'), JSON.stringify([sh, sn]))
  const from = pressKind === 'segment' ? await center('P5', 1) : pressKind === 'component' ? await node('C1') : await node('J2')
  await drag(from, 0, 2 * cell)
  const S = JSON.parse(await snap()), O = JSON.parse(R0)
  const dy = (id, arr, i) => S[i].find((e) => e[0] === id)[1].y - O[i].find((e) => e[0] === id)[1].y
  rec(`M3[${pressKind}] C1 and J2 moved +2`, dy('C1', S, 0) === 2 && dy('J2', S, 1) === 2, `C1 ${dy('C1', S, 0)} J2 ${dy('J2', S, 1)}`)
  rec(`M3[${pressKind}] unselected C2 did not move`, dy('C2', S, 0) === 0)
  rec(`M3[${pressKind}] selection unchanged`, eq(await halos(), sh) && eq(await selNodes(), sn), JSON.stringify([await halos(), await selNodes()]))
  await undo(); rec(`M3[${pressKind}] one undo restores`, (await snap()) === R0)
}

// M4: click without movement on a selected object selects only it
await reset(); await page.mouse.click((await center('P2', 1)).x, (await center('P2', 1)).y)
await ctrlClickAt(await center('P5', 1)); await ctrlClickAt(await node('C1'))
let p = await node('C1'); await page.mouse.click(p.x, p.y)
rec('M4 click on selected component -> only it', eq(await selNodes(), ['C1']) && (await halos()).length === 0, JSON.stringify([await selNodes(), await halos()]))
await reset(); await page.mouse.click((await center('P2', 1)).x, (await center('P2', 1)).y)
await ctrlClickAt(await center('P5', 1)); await ctrlClickAt(await node('C1'))
c = await center('P5', 1); await page.mouse.click(c.x, c.y)
rec('M4 click on selected segment -> only it', eq(await halos(), ['P5:1']) && (await selNodes()).length === 0, JSON.stringify([await selNodes(), await halos()]))
rec('M4 doc unchanged', (await snap()) === R0)

// M5: Esc mid-drag (plain and with Ctrl) cancels; no extra undo step
for (const ctrl of [false, true]) {
  await reset(); await page.mouse.click((await center('P2', 1)).x, (await center('P2', 1)).y)
  await ctrlClickAt(await center('P5', 1)); await ctrlClickAt(await node('C1'))
  await drag(await center('P5', 1), 2 * cell, 0, { ctrl, esc: true })
  rec(`M5 Esc mid-drag ctrl=${ctrl}: doc unchanged`, (await snap()) === R0)
  rec(`M5 ctrl=${ctrl}: no notice`, (await notice()) === '', await notice())
  await undo(); rec(`M5 ctrl=${ctrl}: undo is no-op`, (await snap()) === R0)
}

// M6: two drags = two undo steps
await reset(); await page.mouse.click((await center('P2', 1)).x, (await center('P2', 1)).y); await ctrlClickAt(await node('C1'))
await drag(await node('C1'), 2 * cell, 0); const A = await snap()
await drag(await node('C1'), 0, 2 * cell)
await undo(); rec('M6 undo 1 -> after first drag', (await snap()) === A)
await undo(); rec('M6 undo 2 -> original', (await snap()) === R0)
await page.screenshot({ path: '/tmp/p3t7-final.png' })
console.log(fails ? `${fails} FAILED` : 'ALL PASSED')
await browser.close()
