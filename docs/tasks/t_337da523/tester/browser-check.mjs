// Tester real-browser checks for T12. Needs: engine on :8080 (target/debug/fluid-api) and
// `npm run preview -- --port 4173` in ui/. Playwright lives in /tmp/pw, never in the repo.
// Run:  cd /tmp/pw && CHROMIUM=<chrome binary> node <repo>/docs/tasks/t_337da523/tester/browser-check.mjs
import { createRequire } from 'module'
import fs from 'fs'
import path from 'path'
import { execSync, spawn } from 'child_process'
const require = createRequire('/tmp/pw/')
const { chromium } = require('playwright-core')
const repo = path.resolve(new URL('.', import.meta.url).pathname, '../../../..')
const BASE = process.env.BASE || 'http://localhost:4173'
const ac5 = JSON.parse(fs.readFileSync(`${repo}/schema/examples/valid/ac5-parallel-coils.json`, 'utf8'))
const results = []
const rec = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`) }
const clone = (o) => JSON.parse(JSON.stringify(o))

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
async function open(doc) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } })
  const page = await ctx.newPage()
  if (doc) await page.addInitScript((d) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('fluid.drawing.v1', d); sessionStorage.setItem('seeded', '1') } }, JSON.stringify(doc))
  await page.goto(BASE)
  await page.waitForSelector('.react-flow')
  return page
}
const status = (p) => p.locator('.calc-status').innerText()
const near = (v, o, tol = 0.005) => Math.abs(v - o) / o <= tol
const pipeLabels = async (p) => (await p.locator('.pipe-label').evaluateAll((els) => els.map((e) => e.textContent ?? ''))).filter((t) => /lb\/hr/.test(t))
const calc = (p) => p.getByRole('button', { name: 'Calculate' })

// ---- TC1/TC2/TC5/TC7: AC4, AC5, edit clears, grid
{
  const page = await open(ac5)
  await calc(page).click()
  await page.getByText('Calculated').first().waitFor()
  rec('TC1 status Calculated', (await status(page)) === 'Calculated')
  const text = {}
  for (const id of ['B1', 'C1', 'C2', 'C3', 'J1', 'J2']) text[id] = await page.getByTestId(`result-${id}`).innerText()
  console.log(JSON.stringify(text))
  rec('TC1 all components/junctions show a result block', Object.values(text).every((t) => t.trim().length > 0))
  const labels = await pipeLabels(page)
  console.log('pipe labels', JSON.stringify(labels))
  rec(`TC1 every pipe (${ac5.pipes.length}) has a label`, labels.length >= ac5.pipes.length, `got ${labels.length}`)
  rec('TC1 no banner', (await page.locator('.engine-banner').count()) === 0)
  await page.getByRole('tab', { name: /Issues/ }).click()
  rec('TC1 Issues tab "No issues."', (await page.getByText('No issues.').count()) === 1)
  const oracle = { C1: [2994.925, 6.163, '180.0', '160.0'], C2: [2661.556, 5.477, '180.0', '165.0'], C3: [2494.621, 5.1334, '180.0', '170.0'], B1: [8151.102, 16.7734, '180.0', '164.7'] }
  for (const [id, [lb, gpm, a, b]] of Object.entries(oracle)) {
    const t = text[id]
    const m = t.replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*lb\/hr/)
    const g = t.match(/(\d+\.\d+)\s*GPM/)
    rec(`TC2 ${id} flow within 0.5% of oracle`, !!(m && g && near(+m[1], lb) && near(+g[1], gpm)), `${t.replace(/\n/g, ' | ')} (oracle ${lb} / ${gpm})`)
    rec(`TC2 ${id} temps ${a}/${b}`, t.includes(a) && t.includes(b))
  }
  await page.getByRole('tab', { name: /Inspector/ }).click()
  await page.getByTestId('node-C1').click()
  rec('TC1 Inspector Results section on select', (await page.getByRole('region', { name: 'Results' }).count()) === 1)
  rec('TC5 select does not clear results', (await status(page)) === 'Calculated')
  const load = page.getByLabel(/Load/).first()
  await load.fill('61000'); await load.blur()
  await page.waitForTimeout(250)
  rec('TC5 parameter edit clears status', (await status(page)) === '')
  rec('TC5 parameter edit clears result blocks', (await page.locator('.node-result').count()) === 0)
  rec('TC5 parameter edit clears pipe labels', (await pipeLabels(page)).length === 0)
  await page.getByRole('tab', { name: /Issues/ }).click()
  rec('TC5 Issues tab reset', (await page.getByText('No calculation yet. Press Calculate.').count()) === 1)
  const edits = {
    move: async () => { const b = await page.getByTestId('node-C3').boundingBox(); await page.mouse.move(b.x + 10, b.y + 10); await page.mouse.down(); await page.mouse.move(b.x + 70, b.y + 50, { steps: 5 }); await page.mouse.up() },
    add: async () => { await page.getByRole('button', { name: 'Coil' }).first().click() },
    delete: async () => { await page.getByTestId('node-C3').click(); await page.keyboard.press('Delete') },
  }
  for (const [k, fn] of Object.entries(edits)) {
    await calc(page).click(); await page.getByText(/Calculated|error/).first().waitFor()
    await fn(); await page.waitForTimeout(300)
    rec(`TC5 ${k} clears results`, (await status(page)) === '' && (await page.locator('.node-result').count()) === 0, await status(page))
  }
  await page.getByRole('tab', { name: /JSON/ }).click()
  const json = JSON.parse(await page.locator('pre').first().innerText())
  rec('TC7 positions multiples of 20 after edits', [...json.components, ...json.nodes].every((o) => o.position.x % 20 === 0 && o.position.y % 20 === 0))
  await page.context().close()
}

// ---- TC3a unconnected port
{
  const d = clone(ac5)
  d.components.push({ id: 'C4', type: 'coil', name: 'Coil 4', position: { x: 600, y: 200 }, parameters: { load_btu_hr: 10000, dt_f: 10, mode: 'heating' } })
  d.pipes.push({ id: 'P99', from: { id: 'J1' }, to: { id: 'C4', port: 'in' } })
  const page = await open(d)
  await calc(page).click()
  await page.getByText(/error/).first().waitFor()
  rec('TC3a status', (await status(page)) === '1 error — see the Issues tab', await status(page))
  const outlined = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="node-"]')].filter((e) => getComputedStyle(e).borderColor === 'rgb(198, 40, 40)').map((e) => e.dataset.testid))
  console.log('outlined nodes', outlined)
  rec('TC3a only C4 outlined', outlined.length === 1 && outlined[0] === 'node-C4')
  const tip = await page.getByTestId('node-C4').getAttribute('title')
  rec('TC3a tooltip message', tip === 'Coil C4: the `out` port has no pipe. Connect a pipe to it, or delete the component.', tip)
  rec('TC3a no result blocks', (await page.locator('.node-result').count()) === 0)
  await page.getByRole('tab', { name: /Issues/ }).click()
  const btn = page.locator('.issue-button', { hasText: 'C4' }).first()
  rec('TC3a Issues tab lists message', (await btn.innerText()).includes('the `out` port has no pipe'))
  await btn.click()
  rec('TC3a click issue selects C4', await page.evaluate(() => document.querySelector('[data-testid="node-C4"]').closest('.react-flow__node').classList.contains('selected')))
  await page.getByRole('tab', { name: /Inspector/ }).click()
  rec('TC3a Inspector shows C4 + Issues section', (await page.getByTestId('inspector-id').innerText()) === 'C4' && (await page.getByRole('region', { name: 'Issues' }).innerText()).includes('has no pipe'))
  await page.screenshot({ path: '/tmp/tc3a.png' })
  await page.context().close()
}

// ---- TC3b parallel boilers
{
  const mk = (id, type, x, y, parameters) => ({ id, type, name: id, position: { x, y }, parameters })
  const d = {
    version: 1,
    components: [mk('B1', 'boiler', 100, 100, { supply_temp_f: 180 }), mk('B2', 'boiler', 100, 240, { supply_temp_f: 180 }), mk('C1', 'coil', 500, 160, { load_btu_hr: 50000, dt_f: 20, mode: 'heating' })],
    nodes: [{ id: 'J1', position: { x: 300, y: 160 } }, { id: 'J2', position: { x: 300, y: 320 } }],
    pipes: [
      { id: 'P1', from: { id: 'B1', port: 'out' }, to: { id: 'J1' } }, { id: 'P2', from: { id: 'B2', port: 'out' }, to: { id: 'J1' } },
      { id: 'P3', from: { id: 'J1' }, to: { id: 'C1', port: 'in' } }, { id: 'P4', from: { id: 'C1', port: 'out' }, to: { id: 'J2' } },
      { id: 'P5', from: { id: 'J2' }, to: { id: 'B1', port: 'in' } }, { id: 'P6', from: { id: 'J2' }, to: { id: 'B2', port: 'in' } },
    ],
  }
  const page = await open(d)
  await calc(page).click()
  await page.getByText(/error/).first().waitFor()
  console.log('TC3b status', await status(page))
  await page.getByRole('tab', { name: /Issues/ }).click()
  const rows = await page.locator('.issue').allInnerTexts()
  console.log(JSON.stringify(rows))
  rec('TC3b flow-undetermined issues listed', rows.length > 0 && rows.every((r) => /flow here is not set/.test(r)), rows[0])
  const info = await page.evaluate(() => ({
    nodes: [...document.querySelectorAll('[data-testid^="node-"]')].filter((e) => /error/.test(e.className)).map((e) => e.dataset.testid),
    edges: [...document.querySelectorAll('.react-flow__edge')].filter((e) => /error/.test(e.outerHTML)).map((e) => e.dataset.id || e.getAttribute('data-testid')),
  }))
  console.log(JSON.stringify(info))
  rec('TC3b no node outlined, pipes outlined', info.nodes.length === 0 && info.edges.length > 0)
  await page.locator('.issue-button:not(.static)').first().click()
  rec('TC3b click issue selects a pipe', await page.evaluate(() => !!document.querySelector('.react-flow__edge.selected')))
  await page.screenshot({ path: '/tmp/tc3b.png' })
  await page.context().close()
}

// ---- warning: heating coil fed only by a chiller (informational)
{
  const d = JSON.parse(fs.readFileSync(`${repo}/schema/examples/valid/chiller-parallel.json`, 'utf8'))
  const page = await open(d)
  await calc(page).click()
  await page.waitForTimeout(800)
  console.log('chiller-parallel status:', await status(page))
  await page.context().close()
}

// ---- TC6 empty + invalid field
{
  const page = await open(null)
  await calc(page).click()
  await page.getByRole('tab', { name: /Issues/ }).click()
  await page.waitForTimeout(500)
  const t = await page.locator('.issues-panel').innerText()
  console.log('empty drawing issues:', t)
  rec('TC6 empty drawing -> a system-level issue', /error/i.test(t), t)
  rec('TC6 empty drawing -> no outlines', (await page.locator('[class*="error"]:not(.issue):not(.issue-badge)').count()) === 0)
  await page.context().close()
  const p2 = await open(ac5)
  await p2.getByTestId('node-C1').click()
  const dt = p2.getByLabel(/dT/i).first()
  await dt.fill('0'); await dt.blur()
  rec('TC3c/TC6 dT=0 disables Calculate', await calc(p2).isDisabled())
  rec('TC3c/TC6 tooltip', (await calc(p2).getAttribute('title')) === 'Fix the invalid fields in the Inspector first')
  await dt.fill('20'); await dt.blur()
  rec('TC6 re-enabled when fixed', await calc(p2).isEnabled())
  await p2.context().close()
}

// ---- TC4 engine down
{
  const page = await open(ac5)
  await calc(page).click(); await page.getByText('Calculated').first().waitFor()
  for (const pid of execSync('pgrep -x fluid-api || true').toString().split(/\s+/).filter(Boolean)) process.kill(+pid)
  await page.waitForTimeout(500)
  await calc(page).click()
  await page.getByRole('alert').waitFor()
  const b = await page.getByRole('alert').innerText()
  rec('TC4 banner text', b === 'Engine not reachable — start it with `cargo run -p fluid-api`', b)
  rec('TC4 old results cleared', (await page.locator('.node-result').count()) === 0)
  rec('TC4 button enabled again', await calc(page).isEnabled())
  spawn(`${repo}/target/debug/fluid-api`, [], { detached: true, stdio: 'ignore' }).unref()
  await page.waitForTimeout(1500)
  await calc(page).click(); await page.getByText('Calculated').first().waitFor()
  rec('TC4 recovers after engine restart', (await page.locator('.engine-banner').count()) === 0 && (await page.locator('.node-result').count()) > 0)
  await page.context().close()
}
await browser.close()
const bad = results.filter((r) => !r.ok)
console.log(`\n${results.length - bad.length}/${results.length} passed`)
process.exit(bad.length ? 1 : 0)
