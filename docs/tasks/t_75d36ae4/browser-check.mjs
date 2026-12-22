// T13 real-browser checks. Copy, cut, paste, undo and redo are real key presses;
// objects are selected with real clicks; drawings are loaded through the store.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'

const [url, out, loop] = process.argv.slice(2)
const browser = await chromium.launch({ executablePath: process.env.CHROME })
const page = await browser.newPage({ viewport: { width: 2500, height: 1250 } })
const pageErrors = []
page.on('pageerror', (e) => pageErrors.push(String(e)))
await page.goto(url)
await page.waitForSelector('[data-testid=canvas]')

const results = []
const check = async (name, fn) => {
  try {
    const detail = await fn()
    results.push({ name, pass: true, ...(detail ? { detail } : {}) })
  } catch (e) {
    results.push({ name, pass: false, error: String(e.message).slice(0, 1500) })
    await page.screenshot({ path: `${process.env.TMPDIR}/fail-${results.length}.png` })
  }
  console.log(results.at(-1).pass ? 'ok  ' : 'FAIL', name, results.at(-1).error ?? '')
}
const S = () =>
  page.evaluate(async () => {
    const { useFluidStore } = await import('/src/store.ts')
    const { doc, selection, notice, history, view, result } = useFluidStore.getState()
    return JSON.parse(JSON.stringify({ doc, selection, notice, view, result, past: history.past.length }))
  })
const P = (x, y) => ({ x, y })
const load = async (view, parts) => {
  await page.evaluate(
    async ({ view, parts }) => {
      const { useFluidStore, EMPTY_DOC } = await import('/src/store.ts')
      const { parseDrawing } = await import('/src/model/checkDrawing.ts')
      const r = parseDrawing({ ...EMPTY_DOC, ...parts })
      if (!r.ok) throw new Error(r.message)
      const s = useFluidStore.getState()
      s.setView('water')
      s.resetDocument(r.doc)
      s.showNotice(null)
    },
    { view, parts },
  )
  await show(view)
}
const show = async (view) => {
  await page.locator('.view-switch').getByRole('button', { name: view === 'water' ? 'Water' : 'Airside' }).click()
  await page.waitForTimeout(120)
}
const at = async (p) => {
  const t = await page.evaluate(async () => {
    const { GRID } = await import('/src/model/defaults.ts')
    const m = new DOMMatrix(getComputedStyle(document.querySelector('.react-flow__viewport')).transform)
    const r = document.querySelector('[data-testid=canvas]').getBoundingClientRect()
    return { GRID, x: r.left + m.e, y: r.top + m.f, z: m.a }
  })
  return [t.x + p.x * t.GRID * t.z, t.y + p.y * t.GRID * t.z]
}
const pick = async (points) => {
  for (const [i, p] of points.entries()) {
    if (i > 0) await page.keyboard.down('Control')
    await page.mouse.click(...(await at(p)))
    if (i > 0) await page.keyboard.up('Control')
  }
}
const key = async (k) => { await page.keyboard.press(k); await page.waitForTimeout(80) }
const paste = async (p) => { await page.mouse.move(...(await at(p)), { steps: 3 }); await key('Control+v') }
const shot = (n) => page.screenshot({ path: `${out}/${n}.png` })
/** No pipe names a coil without a Water place; no duct names one without an Airside place. */
const invariant = ({ doc }) => {
  for (const [lines, at] of [['pipes', 'position'], ['ducts', 'airside']]) {
    const gone = doc.components.filter((c) => !(at in c)).map((c) => c.id)
    for (const l of doc[lines]) for (const e of [l.a, l.b]) assert(!e || !gone.includes(e.id), `${l.id} names unplaced ${e?.id}`)
  }
}
/** `act` is one undo step, with exact undo and redo. */
const oneStep = async (act) => {
  const before = await S()
  await act()
  const after = await S()
  assert.equal(after.past, before.past + 1, 'one undo step')
  await key('Control+z')
  const undone = await S()
  assert.deepEqual(undone.doc, before.doc, 'exact undo')
  await key('Control+Shift+z')
  const redone = await S()
  assert.deepEqual(redone.doc, after.doc, 'exact redo')
  for (const s of [before, after, undone, redone]) invariant(s)
  return after
}
const coilParams = await page.evaluate(async () => (await import('/src/model/defaults.ts')).defaultAirSideParameters())

for (const view of ['water', 'airside']) {
  const w = view === 'water'
  const N = w ? { S: 'B', J: 'J', L: 'P', nodes: 'nodes', lines: 'pipes' } : { S: 'R', J: 'DJ', L: 'D', nodes: 'duct_nodes', lines: 'ducts' }
  const src = (i, x, y) => ({ id: `${N.S}${i}`, ...(w ? { type: 'boiler' } : {}), position: P(x, y), parameters: w ? { supply_temp_f: 170 } : { load_btu_hr: 9000, setpoint_f: 75 } })
  const coil = (i, x, y) => ({ id: `C${i}`, type: 'coil', ...(w ? { position: P(x, y) } : { airside: { position: P(x, y) } }), parameters: coilParams })
  const parts = (srcs, coils, nodes, lines) => ({
    components: w ? [...srcs, ...coils] : coils,
    ...(w ? {} : { rooms: srcs }),
    [N.nodes]: nodes,
    [N.lines]: lines.map((l, i) => ({ id: `${N.L}${i + 1}`, ...l })),
  })
  const e = (id, port) => (port ? { id, port } : { id })
  const group = parts(
    [src(1, 10, 10)],
    [coil(1, 30, 10), coil(2, 50, 10)],
    [{ id: `${N.J}1`, position: P(20, 10) }],
    [
      { a: e(`${N.S}1`, 'out'), b: e(`${N.J}1`), route: [P(12, 10), P(20, 10)] },
      { a: e(`${N.J}1`), b: e('C1', 'in'), route: [P(20, 10), P(28, 10)] },
      { a: e('C1', 'out'), b: e('C2', 'in'), route: [P(32, 10), P(32, 14), P(48, 14), P(48, 10)] },
    ],
  )
  const clicks = [P(10, 10), P(30, 10), P(20, 10.42), P(16, 10), P(24, 10), P(40, 14)]
  const lines = (s) => s.doc[N.lines]
  const pasted = (s, coilId, si, ji, from) => {
    const L = lines(s).slice(-3)
    assert.deepEqual(L.map(({ id, a, b, route }) => ({ id, a, b, route })), [
      { id: `${N.L}${from}`, a: e(`${N.S}${si}`, 'out'), b: e(`${N.J}${ji}`), route: [P(23, 38), P(31, 38)] },
      { id: `${N.L}${from + 1}`, a: e(`${N.J}${ji}`), b: e(coilId, 'in'), route: [P(31, 38), P(39, 38)] },
      { id: `${N.L}${from + 2}`, a: e(coilId, 'out'), b: undefined, route: [P(43, 38), P(43, 42), P(59, 42), P(59, 38)] },
    ])
    assert.deepEqual([...s.selection].sort(), [`${N.S}${si}`, coilId, `${N.J}${ji}`, `${N.L}${from}`, `${N.L}${from + 1}`, `${N.L}${from + 2}`].sort())
  }

  await check(`${view}: AC1 copy and paste a group with a junction, internal lines and one outside line`, async () => {
    await load(view, group)
    await pick(clicks)
    await key('Control+c')
    const s = await oneStep(() => paste(P(40, 40)))
    pasted({ ...s, selection: s.selection }, 'C3', 2, 2, 4)
    assert.equal(s.notice, null)
    await key('Control+z')
    await paste(P(40, 40))
    await shot(`browser-${view}-group-paste`)
  })
  await check(`${view}: AC2 cut then paste gives the same group; the cut is one undo step`, async () => {
    await load(view, group)
    await pick(clicks)
    const cut = await oneStep(() => key('Control+x'))
    assert.equal(lines(cut).length, 0)
    assert.deepEqual(cut.doc.components.map((c) => c.id), ['C2'])
    const s = await oneStep(() => paste(P(40, 40)))
    pasted(s, 'C3', 1, 1, 1)
  })
  await check(`${view}: AC5 a pasted open end connects on a lone connector and stays open on a shared point`, async () => {
    await load(view, parts([src(1, 60, 40), src(2, 64, 40), src(3, 80, 40)], [], [], [{ route: [P(10, 20), P(10, 30)] }]))
    await pick([P(10, 25)])
    await key('Control+c')
    const lone = await oneStep(() => paste(P(78, 35)))
    assert.deepEqual(lines(lone)[1], { id: `${N.L}2`, b: e(`${N.S}3`, 'in'), route: [P(78, 30), P(78, 40)] })
    const shared = await oneStep(() => paste(P(62, 35)))
    assert.deepEqual(lines(shared)[2], { id: `${N.L}3`, route: [P(62, 30), P(62, 40)] })
    await shot(`browser-${view}-open-ends`)
  })
  await check(`${view}: a copied group with a shared point keeps the line on its own copy`, async () => {
    await load(view, parts([src(1, 10, 10), src(2, 14, 10)], [], [], [{ a: e(`${N.S}2`, 'in'), route: [P(12, 10), P(12, 20)] }]))
    await pick([P(10, 10), P(14, 10), P(12, 16)])
    await key('Control+c')
    const s = await oneStep(() => paste(P(40, 40)))
    assert.deepEqual(lines(s)[1].a, e(`${N.S}4`, 'in'))
    assert.deepEqual(lines(s)[0].a, e(`${N.S}2`, 'in'))
  })
  await check(`${view}: AC3, AC4 paste into the other view keeps only the coil, with the notice; it waits in the Coils tab here`, async () => {
    const other = w ? 'airside' : 'water'
    await load(view, group)
    await pick(clicks)
    await key('Control+c')
    await show(other)
    const s = await oneStep(() => paste(P(40, 30)))
    const text = `5 copied objects don't belong in the ${w ? 'Airside' : 'Water'} view and were not pasted.`
    await key('Control+z')
    await paste(P(40, 30))
    assert.equal(await page.getByTestId('canvas-notice').innerText(), text)
    const c3 = s.doc.components.find((c) => c.id === 'C3')
    assert.deepEqual(w ? c3.airside.position : c3.position, P(40, 30))
    assert.equal((w ? 'position' : 'airside') in c3, false)
    assert.deepEqual(s.selection, ['C3'])
    assert.equal(s.doc[N.lines].length, 3)
    await shot(`browser-${view}-to-${other}-notice`)
    const label = async () => (await page.getByText(/^Coils \(\d+\)$/).first().innerText())
    const there = await label()
    await show(view)
    const here = await label()
    assert.deepEqual([there, here], ['Coils (2)', 'Coils (1)'])
    await page.getByText(/^Coils \(\d+\)$/).first().click()
    assert.deepEqual(await page.locator('.coil-row-id').allInnerTexts(), ['C3'])
    await shot(`browser-${view}-coils-tab`)
    return { notice: text, tabs: { [other]: there, [view]: here } }
  })

  // Coils selected in the Coils tab. C1 is placed in the other view only, with a line there.
  const place = { position: P(30, 10) }
  const inTab = {
    components: [
      { id: 'C1', type: 'coil', name: 'AHU', ...(w ? { airside: place } : place), parameters: coilParams },
      ...(w ? [src(1, 10, 10)] : []),
    ],
    ...(w ? {} : { rooms: [src(1, 10, 10)] }),
    [w ? 'ducts' : 'pipes']: [{ id: 'X1', a: { id: 'C1', port: 'in' }, route: [P(28, 10), P(20, 10)] }],
  }
  const other = w ? 'airside' : 'water'
  const openTab = () => page.getByRole('tab', { name: /^Coils \(\d+\)$/ }).click()
  const tabRows = () => page.locator('.coil-row-id').allInnerTexts()
  const pickRow = async (id) => {
    await openTab()
    await page.locator('.coil-row', { hasText: id }).click()
    assert.deepEqual((await S()).selection, [id])
  }
  const placed = (s, id) => {
    const c = s.doc.components.find((k) => k.id === id)
    return { here: w ? c.position : c.airside?.position, there: w ? c.airside : c.position }
  }

  await check(`${view}: tab coil, Ctrl+C and Ctrl+V: at the pointer, selected, listed in the other view's tab`, async () => {
    await load(view, inTab)
    await pickRow('C1')
    await key('Control+c')
    const s = await oneStep(async () => {
      await paste(P(40, 30))
      assert.deepEqual((await S()).selection, ['C2'])
    })
    assert.deepEqual(placed(s, 'C2'), { here: P(40, 30), there: undefined })
    assert.equal(s.notice, null)
    await openTab()
    assert.deepEqual(await tabRows(), ['C1'])
    await shot(`browser-${view}-tab-paste`)
    await show(other)
    await openTab()
    assert.deepEqual(await tabRows(), ['C2'])
  })
  await check(`${view}: tab coil, Ctrl+X removes it from both views; Ctrl+V places it`, async () => {
    await load(view, inTab)
    await pickRow('C1')
    const cut = await oneStep(() => key('Control+x'))
    assert.deepEqual(cut.doc.components.map((c) => c.id), w ? ['B1'] : [])
    const s = await oneStep(() => paste(P(40, 30)))
    assert.deepEqual(placed(s, 'C1'), { here: P(40, 30), there: undefined })
  })
  await check(`${view}: tab coil plus a canvas object: cut takes both; the paste puts the coil 6 right of the object`, async () => {
    await load(view, inTab)
    await pickRow('C1')
    await page.keyboard.down('Control')
    await page.mouse.click(...(await at(P(10, 10))))
    await page.keyboard.up('Control')
    assert.deepEqual([...(await S()).selection].sort(), [`${N.S}1`, 'C1'].sort())
    const cut = await oneStep(() => key('Control+x'))
    assert.deepEqual([cut.doc.components, cut.doc.rooms], [[], []])
    const s = await oneStep(() => paste(P(40, 30)))
    const object = (w ? s.doc.components : s.doc.rooms).find((o) => o.id === `${N.S}1`)
    assert.deepEqual(object.position, P(40, 30))
    assert.deepEqual(placed(s, 'C1'), { here: P(46, 30), there: undefined })
  })
}

await check('Calculate reaches the API with a pasted copy of a complete system', async () => {
  const doc = JSON.parse(readFileSync(loop, 'utf8'))
  await page.evaluate(async (d) => {
    const { useFluidStore } = await import('/src/store.ts')
    const { parseDrawing } = await import('/src/model/checkDrawing.ts')
    const r = parseDrawing(d)
    if (!r.ok) throw new Error(r.message)
    useFluidStore.getState().setView('water')
    useFluidStore.getState().resetDocument(r.doc)
  }, doc)
  await page.mouse.move(...(await at(P(34, 30))))
  await page.mouse.down()
  await page.mouse.move(...(await at(P(1, 1))), { steps: 5 })
  await page.mouse.up()
  await key('Control+c')
  const n = (await S()).doc.components.length
  await paste(P(60, 40))
  assert.equal((await S()).doc.components.length, 2 * n)
  const [res] = await Promise.all([page.waitForResponse((r) => r.url().includes('/api/') && r.request().method() === 'POST'), page.getByRole('button', { name: 'Calculate' }).click()])
  const body = await res.json()
  await page.waitForTimeout(200)
  await shot('browser-calculate')
  assert.deepEqual([res.status(), body.status, body.errors], [200, 'ok', []])
})
await check('a Direct load coil from the Water tab: skipped in Airside with the notice, placed in Water, never in the Airside tab', async () => {
  await load('water', { components: [{ id: 'C1', type: 'coil', parameters: { coil_type: 'direct_load', load_btu_hr: -10000, dt_f: 20 } }] })
  await page.getByRole('tab', { name: 'Coils (1)' }).click()
  await page.locator('.coil-row').click()
  await key('Control+c')
  await show('airside')
  const before = await S()
  await paste(P(40, 30))
  const skipped = await S()
  assert.deepEqual([skipped.doc, skipped.past], [before.doc, before.past])
  assert.equal(skipped.notice, "1 copied object doesn't belong in the Airside view and was not pasted.")
  await show('water')
  const s = await oneStep(() => paste(P(40, 30)))
  assert.deepEqual(s.doc.components[1].position, P(40, 30))
  await show('airside')
  await page.getByRole('tab', { name: 'Coils (0)' }).waitFor({ timeout: 2000 })
})
await check('no page errors', async () => assert.deepEqual(pageErrors, []))

writeFileSync(`${out}/BROWSER_RESULTS.json`, JSON.stringify({ chromium: browser.version(), passed: results.filter((r) => r.pass).length, total: results.length, results }, null, 2) + '\n')
await browser.close()
process.exit(results.every((r) => r.pass) ? 0 : 1)
