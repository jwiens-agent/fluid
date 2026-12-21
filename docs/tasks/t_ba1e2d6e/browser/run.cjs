// Real-Chromium checks for V2.1.1-T8, both views, against the real API. See ../TEST_HANDOFF.md for the command.
// Env: UI (the Vite URL), CHROME (a Chromium binary), PW (folder that holds node_modules/playwright-core).
const path = require('path')
const fs = require('fs')
const { chromium } = require(path.join(process.env.PW, 'node_modules/playwright-core'))

const UI = process.env.UI || 'http://127.0.0.1:5271/'
const results = []
const rec = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(ok ? 'PASS' : 'FAIL', name, detail)
}
const eq = (name, got, want) => rec(name, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got))

;(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox'] })
  for (const view of ['airside', 'water']) {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 800 } })
    const p = await ctx.newPage()
    const errors = []
    p.on('pageerror', (e) => errors.push(String(e)))
    const t = (s) => `${view}: ${s}`
    const button = (name) => p.getByRole('button', { name, exact: true })
    const viewName = { water: /Water/, airside: /Airside/ }
    const toView = async (v) => {
      const group = p.locator('[aria-label*="iew"]').getByRole('button', { name: viewName[v] })
      const radio = p.getByRole('radio', { name: viewName[v] })
      const tab = p.getByRole('tab', { name: viewName[v] })
      for (const l of [radio, tab, group]) if (await l.count()) return l.first().click()
      throw new Error('no view switch')
    }
    const label = () => p.getByRole('tab', { name: /^Coils \(/ }).textContent()
    const stored = async () => {
      await p.waitForTimeout(700) // autosave is debounced 500 ms
      return p.evaluate(() => JSON.parse(localStorage.getItem('fluid.drawing.v4')))
    }
    const shot = (n) => p.screenshot({ path: path.join(__dirname, `${view}-${n}.png`) })
    const row = () => p.getByRole('list', { name: 'Unplaced coils' }).getByRole('button').first()
    const canvas = await (async () => {
      await p.goto(UI)
      return p.locator('.canvas').boundingBox()
    })()
    const centre = { x: canvas.x + canvas.width / 2, y: canvas.y + canvas.height / 2 }
    const pickUp = async () => {
      const b = await row().boundingBox()
      await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
      await p.mouse.down()
      await p.mouse.move(centre.x + 200, centre.y, { steps: 8 })
      await p.mouse.move(centre.x + 3, centre.y + 4, { steps: 8 })
    }

    // The coil is placed in the other view.
    await toView(view === 'water' ? 'airside' : 'water')
    await button('Coil').click()
    await p.mouse.click(centre.x, centre.y)
    eq(t('the tab of the view it was placed in'), await label(), 'Coils (0)')
    await toView(view)
    eq(t('the tab of the other view'), await label(), 'Coils (1)')
    eq(t('no coil on the canvas'), await p.getByTestId('node-C1').count(), 0)
    await p.getByRole('tab', { name: /^Coils \(/ }).click()
    await shot('1-tab')
    const strip = await p.getByRole('tablist').last().evaluate((el) => {
      const tabs = [...el.querySelectorAll('[role=tab]')].map((x) => x.getBoundingClientRect())
      const box = el.getBoundingClientRect()
      return { rows: new Set(tabs.map((r) => Math.round(r.top))).size, inside: tabs.every((r) => r.right <= box.right + 1) }
    })
    eq(t('the four tabs fit on one line'), strip, { rows: 1, inside: true })
    const before = await stored()

    // Escape during the drag.
    await pickUp()
    eq(t('a ghost follows the drag'), await p.getByTestId('placement-ghost').count(), 1)
    await shot('2-ghost')
    await p.keyboard.press('Escape')
    eq(t('Escape removes the ghost'), await p.getByTestId('placement-ghost').count(), 0)
    await p.mouse.up()
    eq(t('Escape, then release: nothing placed'), [await label(), await stored()], ['Coils (1)', before])

    // Drops outside the canvas: the side panel, the top bar, and outside the window.
    const panel = await p.getByRole('tabpanel').boundingBox()
    for (const [name, x, y] of [
      ['side panel', panel.x + panel.width / 2, panel.y + panel.height - 20],
      ['top bar', 700, 5],
      ['outside the window', 700, -40],
    ]) {
      await pickUp()
      await p.mouse.move(x, y, { steps: 6 })
      await p.mouse.up()
      eq(t(`drop on the ${name}: nothing placed`), [await label(), await stored(), await p.getByTestId('placement-ghost').count()], [
        'Coils (1)',
        before,
        0,
      ])
    }
    // The next canvas click must not place anything.
    await p.mouse.click(centre.x + 60, centre.y + 60)
    eq(t('a later canvas click places nothing'), await label(), 'Coils (1)')

    // Row click, edit, delete, undo.
    await row().click()
    eq(t('a row click shows the fields'), await p.getByTestId('inspector-id').textContent(), 'C1')
    await shot('3-row-selected')
    await p.keyboard.press('Delete')
    eq(t('Delete removes the coil everywhere'), [await label(), (await stored()).components], ['Coils (0)', []])
    await p.keyboard.press('Control+z')
    eq(t('one undo brings it back'), [await label(), await stored()], ['Coils (1)', before])

    // Calculate with the coil unplaced, on the real engine.
    const [resp] = await Promise.all([p.waitForResponse(/calculate/), p.getByRole('button', { name: /^Calculate/ }).click()])
    const codes = (await resp.json()).errors.map((e) => `${e.object_id}:${e.code}`)
    rec(t('the unplaced coil is calculated'), codes.some((c) => c.startsWith('C1:')), codes.join(' '))
    await p.getByRole('tab', { name: /^Coils \(/ }).click()

    // The drop places it on the grid, in one step.
    await pickUp()
    await p.mouse.up()
    const after = await stored()
    const at = view === 'water' ? after.components[0].position : after.components[0].airside?.position
    rec(t('the drop places it on a grid point'), Number.isInteger(at?.x) && Number.isInteger(at?.y), JSON.stringify(at))
    eq(t('the tab is empty, the node is shown'), [await label(), await p.getByTestId('node-C1').count()], ['Coils (0)', 1])
    const node = await p.getByTestId('node-C1').boundingBox()
    const off = Math.hypot(node.x + node.width / 2 - (centre.x + 3), node.y + node.height / 2 - (centre.y + 4))
    rec(t('the node is under the pointer (within one grid square)'), off < 20, `${off.toFixed(1)} px`)
    await shot('4-placed')
    await p.locator('.canvas').focus()
    await p.keyboard.press('Control+z')
    eq(t('one undo returns it to the tab'), [await label(), await stored()], ['Coils (1)', before])

    // A pipe or duct whose end is on the coil's connector connects on the drop.
    const c = { x: at.x, y: at.y }
    const line = { id: view === 'water' ? 'P1' : 'D1', route: [{ x: c.x - 8, y: c.y }, { x: c.x - 2, y: c.y }] }
    const file = { ...before, [view === 'water' ? 'pipes' : 'ducts']: [line] }
    p.on('dialog', (d) => d.accept())
    await p.setInputFiles('input[type=file]', { name: 'line.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) })
    await p.waitForTimeout(500)
    await p.getByRole('tab', { name: /^Coils \(/ }).click()
    // Drop where the line's end says the coil belongs, whatever the zoom is now.
    const origin = await p.evaluate(() => {
      const v = document.querySelector('.react-flow__viewport')
      const m = new DOMMatrix(getComputedStyle(v).transform)
      const r = document.querySelector('.react-flow').getBoundingClientRect()
      return { x: r.x + m.e, y: r.y + m.f, k: m.a }
    })
    const to = { x: origin.x + c.x * 20 * origin.k, y: origin.y + c.y * 20 * origin.k }
    const b = await row().boundingBox()
    await p.mouse.move(b.x + 20, b.y + b.height / 2)
    await p.mouse.down()
    await p.mouse.move(to.x + 40, to.y, { steps: 8 })
    await p.mouse.move(to.x, to.y, { steps: 4 })
    await p.mouse.up()
    const joined = (await stored())[view === 'water' ? 'pipes' : 'ducts'][0]
    eq(t('the line connects to the coil'), joined.b, { id: 'C1', port: 'in' })
    await shot('5-connected')
    eq(t('no page errors'), errors, [])
    await ctx.close()
  }
  await browser.close()
  fs.writeFileSync(path.join(__dirname, 'results.json'), JSON.stringify(results, null, 1) + '\n')
  const bad = results.filter((r) => !r.ok).length
  console.log(`${results.length - bad} passed, ${bad} failed`)
  process.exit(bad ? 1 : 0)
})()
