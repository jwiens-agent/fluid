// V2.1.1-T15 tester browser check (handoff cases 1-9, 12-14): the real Open file… and Calculate buttons, the real
// API, and the geometry of every coil and room card in both views, at zoom 1 and at whatever zooms the wheel gives.
// Usage: CHROME=<headless shell> node duty-check.tester.mjs <ui url> <repo root> <screenshot dir>
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const [url, repo, out] = process.argv.slice(2)
const browser = await chromium.launch({ executablePath: process.env.CHROME })
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
const pageErrors = []
page.on('pageerror', (e) => pageErrors.push(String(e)))
page.on('dialog', (d) => d.accept()) // Open file… asks before replacing the drawing
let failed = 0
const check = async (name, fn) => {
  try {
    const detail = await fn()
    console.log('ok  ', name, detail ?? '')
  } catch (e) {
    failed++
    console.log('FAIL', name, String(e.message).slice(0, 700))
  }
}

const ALL = ['Mass flow', 'Flow', 'Temperature', 'Duty']
const dialog = () => page.getByRole('dialog', { name: 'Preferences' })
const box = (name) => dialog().getByRole('group', { name: 'Values on result cards' }).getByRole('checkbox', { name, exact: true })
const prefs = async (fn) => {
  await page.getByRole('button', { name: 'Preferences', exact: true }).click()
  await fn()
  await page.keyboard.press('Escape')
  await page.waitForTimeout(100)
}
const tick = (want) => prefs(async () => { for (const n of ALL) await box(n).setChecked(want.includes(n)) })
const view = async (name) => {
  await page.locator('.view-switch').getByRole('button', { name }).click()
  await page.waitForTimeout(200)
}

/** Every component's card and duty boxes as laid out. */
const layout = () =>
  page.evaluate(() => {
    const zoom = new DOMMatrix(getComputedStyle(document.querySelector('.react-flow__viewport')).transform).a
    const rect = (e) => {
      if (!e) return null
      const r = e.getBoundingClientRect()
      return { top: r.top, bottom: r.bottom, centre: r.left + r.width / 2, height: r.height }
    }
    const items = [...document.querySelectorAll('[data-testid^="node-"]')].map((n) => {
      const id = n.dataset.testid.slice(5)
      const card = document.querySelector(`[data-testid="result-${id}"]`)
      const duty = document.querySelector(`[data-testid="duty-${id}"]`)
      return { id, node: rect(n), card: rect(card), lines: card?.children.length ?? 0, duty: rect(duty), text: duty?.textContent }
    })
    return { zoom, items }
  })

/** Three, two, one and zero numeric lines: the duty follows the box, or takes its first line. */
const geometry = async (ids, label) => {
  const first = {}
  for (const [n, values] of [[3, ALL.slice(0, 3)], [2, ['Flow', 'Temperature']], [1, ['Temperature']], [0, []]]) {
    await tick([...values, 'Duty'])
    const { zoom, items } = await layout()
    const tol = 0.5 * Math.max(zoom, 1)
    const near = (a, b, what) => assert(Math.abs(a - b) <= tol, `${label}, ${n} lines, ${what}: ${a} vs ${b} (zoom ${zoom})`)
    const withDuty = items.filter((i) => i.duty)
    assert.deepEqual(withDuty.map((i) => i.id).sort(), ids, `${label}: objects with a duty`)
    for (const i of withDuty) {
      assert.equal(i.text, 'Duty: Cooling')
      assert.equal(i.lines, n, `${i.id} numeric lines`)
      near(i.duty.centre, i.node.centre, `${i.id} centre`)
      if (n === 3) first[i.id] = i.card.top - i.node.bottom
      if (i.card) {
        near(i.card.top - i.node.bottom, first[i.id], `${i.id} numeric first line`)
        near(i.duty.top, i.card.bottom, `${i.id} duty top vs numeric bottom`)
      } else near(i.duty.top - i.node.bottom, first[i.id], `${i.id} duty alone vs first line`)
    }
  }
}

await page.goto(url)
await page.waitForSelector('[data-testid=canvas]')

await check('case 1: clean browser, four boxes ticked', () =>
  prefs(async () => {
    for (const n of ALL) assert(await box(n).isChecked(), n)
  }),
)
await check('Open file… rc-s.json, Airside, Calculate', async () => {
  const chooser = page.waitForEvent('filechooser', { timeout: 5000 })
  await page.getByRole('button', { name: /Open file/ }).click()
  await (await chooser).setFiles(`${repo}/schema/examples/v4/valid/rc-s.json`)
  await view('Airside')
  await page.getByRole('button', { name: 'Calculate', exact: true }).click()
  await page.locator('[data-testid="duty-C1"]').waitFor({ timeout: 20000 })
})

const air = ['C1', 'C2', 'R1', 'R2', 'R3']
const water = ['C1', 'C2']
await check('case 14: zoom 1, every coil and room, Airside', () => geometry(air, 'airside'))
await view('Water')
await check('case 14: zoom 1, both coils, Water', () => geometry(water, 'water'))
await view('Airside')

for (const [name, delta] of [['zoomed out', 700], ['zoomed in', -1400]]) {
  await check(`extra: geometry ${name}`, async () => {
    const c = await page.locator('[data-testid="node-C1"]').boundingBox()
    await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2)
    await page.mouse.wheel(0, delta)
    await page.waitForTimeout(400)
    const { zoom } = await layout()
    assert(Math.abs(zoom - 1) > 0.2, `the wheel did not zoom: ${zoom}`)
    await geometry(air, name)
    await tick(['Duty'])
    await page.screenshot({ path: `${out}/${name.replace(' ', '-')}.png` })
    return `zoom ${zoom.toFixed(2)}`
  })
}

await check('cases 2-4, 7, 9, 12: untick, reload, Show results, reset', async () => {
  const words = () => page.evaluate(() => (document.querySelector('[data-testid=canvas]').textContent.match(/Duty/g) ?? []).length)
  await tick(ALL.slice(0, 3))
  assert.equal(await words(), 0)
  await tick(['Duty'])
  assert.equal(await words(), 5)
  assert.equal(await page.locator('.node-result').count(), 0)
  const button = page.getByRole('button', { name: 'Show results' })
  await button.click()
  assert.equal(await words(), 0)
  await button.click()
  assert.equal(await words(), 5)
  await tick([])
  assert.equal(await page.locator('.node-result, .node-duty').count(), 0)
  await page.reload()
  await page.waitForSelector('[data-testid=canvas]')
  await prefs(async () => {
    assert(!(await box('Duty').isChecked()), 'Duty stays unticked after reload')
    await dialog().getByRole('button', { name: 'Reset to defaults' }).click()
    assert(await box('Duty').isChecked(), 'Reset ticks Duty')
  })
})
await check('no page errors', () => assert.deepEqual(pageErrors, []))
await browser.close()
process.exitCode = failed ? 1 : 0
