// V2.1.1-12 / R14: the same result card at zoom 0.5, 1 and 2, with all four values and with Duty alone.
// The file is opened with the real file picker, the zoom is a real Ctrl+wheel, results come from the real API.
// Usage: CHROME=<headless shell> node zoom-check.mjs <ui url> <repo root> <output dir> [object id, default C1]
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'

const [url, repo, out, id = 'C1'] = process.argv.slice(2)
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ executablePath: process.env.CHROME })
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
page.on('dialog', (d) => d.accept())
await page.goto(url)
await page.waitForSelector('[data-testid=canvas]')
const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: /^Open file/ }).click()])
await chooser.setFiles(`${repo}/schema/examples/v4/valid/rc-s.json`)
await page.waitForTimeout(500)
await page.locator('.view-switch').getByRole('button', { name: 'Airside', exact: true }).click()
await page.getByRole('button', { name: 'Calculate', exact: true }).click()
await page.locator(`[data-testid="duty-${id}"]`).waitFor()

const tick = async (want) => {
  await page.getByRole('button', { name: 'Preferences', exact: true }).click()
  const group = page.getByRole('group', { name: 'Values on result cards' })
  for (const n of ['Mass flow', 'Flow', 'Temperature', 'Duty']) await group.getByRole('checkbox', { name: n, exact: true }).setChecked(want.includes(n))
  await page.keyboard.press('Escape')
  await page.waitForTimeout(100)
}
const measure = () =>
  page.evaluate((id) => {
    const q = (p) => document.querySelector(`[data-testid="${p}-${id}"]`)
    const zoom = new DOMMatrix(getComputedStyle(document.querySelector('.react-flow__viewport')).transform).a
    const text = (e) => {
      const r = document.createRange()
      r.selectNodeContents(e)
      const b = r.getBoundingClientRect()
      return { top: b.top, bottom: b.bottom, height: b.height, centre: b.left + b.width / 2 }
    }
    const n = q('node').getBoundingClientRect()
    const card = q('result')
    return {
      zoom, nodeBottom: n.bottom, nodeCentre: n.left + n.width / 2,
      last: card && text(card.lastElementChild), duty: text(q('duty')),
      box: card && card.getBoundingClientRect().bottom, dutyBox: q('duty').getBoundingClientRect().top,
    }
  }, id)
const zoomTo = async (target) => {
  const n = await page.locator(`[data-testid="node-${id}"]`).boundingBox()
  const now = (await measure()).zoom
  await page.mouse.move(n.x + n.width / 2, n.y + n.height / 2)
  // One wheel step of d px multiplies the zoom by 2^(-d * 0.002), or ten times that with Ctrl.
  await page.mouse.wheel(0, -Math.log2(target / now) / 0.002)
  await page.waitForTimeout(400)
}

const rows = []
for (const zoom of [1, 0.5, 2]) {
  await zoomTo(zoom)
  for (const [name, values] of [['all four', ['Mass flow', 'Flow', 'Temperature', 'Duty']], ['Duty only', ['Duty']]]) {
    await tick(values)
    const m = await measure()
    const r = (v) => (v === null || v === undefined ? null : Math.round(v * 100) / 100)
    rows.push({
      zoom: Math.round(m.zoom * 1000) / 1000, card: name,
      dutyTextHeight: r(m.duty.height), lastValueTextHeight: r(m.last?.height),
      centreOffset: r(m.duty.centre - m.nodeCentre), centreOffsetFromLastValue: m.last ? r(m.duty.centre - m.last.centre) : null,
      gapBelowLastValueBox: m.box ? r(m.dutyBox - m.box) : null, textOverlap: m.last ? r(Math.max(0, m.last.bottom - m.duty.top)) : null,
      gapBelowComponent: r(m.dutyBox - m.nodeBottom),
    })
    await page.screenshot({ path: `${out}/zoom-${String(zoom).replace('.', '_')}-${name.replace(' ', '-').toLowerCase()}.png` })
  }
}
await tick(['Mass flow', 'Flow', 'Temperature', 'Duty'])
await browser.close()
console.table(rows)
writeFileSync(`${out}/zoom-check.json`, JSON.stringify(rows, null, 2) + '\n')
const size = rows[0].dutyTextHeight
for (const r of rows) {
  const at = `zoom ${r.zoom}, ${r.card}`
  assert([0.5, 1, 2].some((z) => Math.abs(r.zoom - z) < 0.005), `${at}: not one of the three zooms`)
  assert(Math.abs(r.dutyTextHeight - size) <= 0.5, `${at}: the text size changed`)
  assert(Math.abs(r.centreOffset) <= 0.5, `${at}: not centred under the component`)
  if (r.card === 'all four') {
    assert(Math.abs(r.centreOffsetFromLastValue) <= 0.5, `${at}: not centred under the last value`)
    assert(Math.abs(r.gapBelowLastValueBox) <= 0.5, `${at}: not directly below the last value`)
    assert(r.textOverlap <= 0.5, `${at}: overlaps the last value`)
  }
}
console.log('PASS')
