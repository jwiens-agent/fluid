// V2.1.1-T15 real-browser check: Preferences are changed with real clicks in the dialog, results come from the
// real API, and the card geometry is read from the laid-out page.
// Usage: CHROME=<headless shell> node duty-check.mjs <ui url> <repo root> <output dir>
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'

const [url, repo, out] = process.argv.slice(2)
const PREFS = 'fluid.preferences.v1'
const browser = await chromium.launch({ executablePath: process.env.CHROME })
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
const pageErrors = []
page.on('pageerror', (e) => pageErrors.push(String(e)))
await page.goto(url)

const results = []
const check = async (name, fn) => {
  try {
    const detail = await fn()
    results.push({ name, pass: true, ...(detail ? { detail } : {}) })
  } catch (e) {
    results.push({ name, pass: false, error: String(e.message).slice(0, 1500) })
  }
  console.log(results.at(-1).pass ? 'ok  ' : 'FAIL', name, results.at(-1).error ?? '')
}
const near = (a, b, what) => assert(Math.abs(a - b) <= 0.5, `${what}: ${a} is not within 0.5 px of ${b}`)

const calculate = async (name, view) => {
  const drawing = JSON.parse(readFileSync(`${repo}/schema/examples/v4/valid/${name}.json`, 'utf8'))
  await page.waitForSelector('[data-testid=canvas]')
  await page.evaluate(async (raw) => {
    const { useFluidStore } = await import('/src/store.ts')
    const { parseDrawing } = await import('/src/model/checkDrawing.ts')
    const r = parseDrawing(raw)
    if ('message' in r) throw new Error(r.message)
    useFluidStore.getState().resetDocument(r.doc)
  }, drawing)
  await show(view)
  await page.getByRole('button', { name: 'Calculate', exact: true }).click()
  await page.waitForFunction(async () => {
    const { useFluidStore } = await import('/src/store.ts')
    return useFluidStore.getState().result?.status === 'ok'
  })
  await page.waitForTimeout(150)
}
const show = async (view) => {
  await page.locator('.view-switch').getByRole('button', { name: view === 'water' ? 'Water' : 'Airside' }).click()
  await page.waitForTimeout(150)
}
const dialog = () => page.getByRole('dialog', { name: 'Preferences' })
const cardBox = (name) => dialog().getByRole('group', { name: 'Values on result cards' }).getByRole('checkbox', { name, exact: true })
/** Opens Preferences, does `fn`, closes it. */
const prefs = async (fn) => {
  await page.getByRole('button', { name: 'Preferences', exact: true }).click()
  const r = await fn()
  await page.keyboard.press('Escape')
  await page.waitForTimeout(80)
  return r
}
const tick = (want) =>
  prefs(async () => {
    for (const n of ['Mass flow', 'Flow', 'Temperature', 'Duty']) await cardBox(n).setChecked(want.includes(n))
  })
const canvasText = () =>
  page.evaluate(() => ({
    duties: Object.fromEntries([...document.querySelectorAll('.node-duty')].map((e) => [e.dataset.testid.slice(5), e.textContent])),
    cards: Object.fromEntries(
      [...document.querySelectorAll('.node-result:not(.junction-result)')].map((e) => [e.dataset.testid.slice(7), [...e.children].map((l) => l.textContent)]),
    ),
    dutyWords: (document.querySelector('[data-testid=canvas]').textContent.match(/Duty/g) ?? []).length,
  }))
const state = () =>
  page.evaluate(async () => {
    const { useFluidStore } = await import('/src/store.ts')
    const s = useFluidStore.getState()
    return JSON.stringify({
      doc: s.doc, past: s.history.past.length, future: s.history.future.length, revision: s.revision, result: s.result,
      saved: Object.entries(localStorage).filter(([k]) => k !== 'fluid.preferences.v1' && k !== 'fluid.theme').sort(),
    })
  })
const geometry = (id) =>
  page.evaluate((id) => {
    const box = (e) => {
      const r = e.getBoundingClientRect()
      return { top: r.top, bottom: r.bottom, height: r.height, centre: r.left + r.width / 2 }
    }
    const text = (e) => {
      const r = document.createRange()
      r.selectNodeContents(e)
      return box(r)
    }
    const node = document.querySelector(`[data-testid="node-${id}"]`)
    const card = document.querySelector(`[data-testid="result-${id}"]`)
    const duty = document.querySelector(`[data-testid="duty-${id}"]`)
    const zoom = new DOMMatrix(getComputedStyle(document.querySelector('.react-flow__viewport')).transform).a
    const font = (e) => parseFloat(getComputedStyle(e).fontSize) * new DOMMatrix(getComputedStyle(e).transform).a * zoom
    return {
      zoom,
      node: box(node),
      card: card && { ...box(card), lines: [...card.children].map(box), text: text(card.lastElementChild), font: font(card) },
      duty: duty && { ...box(duty), text: text(duty), font: font(duty) },
    }
  }, id)

const ALL = ['Mass flow', 'Flow', 'Temperature']
const COUNTS = [[3, ALL], [1, ['Flow']], [0, []]]
const measured = []
/** Measures three, one and zero numeric lines on `id` and checks the duty's place each time. */
const positions = async (id, label, wantZoom) => {
  let first
  for (const [n, values] of COUNTS) {
    await tick([...values, 'Duty'])
    const g = await geometry(id)
    if (wantZoom) assert.equal(g.zoom, wantZoom)
    const { card, duty } = g
    assert(duty, 'the duty shows')
    assert.equal(card?.lines.length ?? 0, n)
    first ??= card.top
    if (card) {
      near(card.top, first, `${n} lines: first line`)
      near(duty.top, card.bottom, `${n} lines: duty box top against numeric box bottom`)
      near(duty.centre, card.centre, `${n} lines: centre`)
      near(duty.font, card.font, `${n} lines: font`)
      assert(duty.text.top >= card.text.bottom - 0.5, `${n} lines: the duty text overlaps the last value`)
    } else {
      near(duty.top, first, 'alone: duty box top against the normal first-line position')
    }
    near(duty.centre, g.node.centre, `${n} lines: centre under the node`)
    const r = (v) => Math.round(v * 100) / 100
    measured.push({
      at: label, object: id, zoom: r(g.zoom), numericLines: n, nodeBottom: r(g.node.bottom),
      numericBoxTop: card ? r(card.top) : null, numericBoxBottom: card ? r(card.bottom) : null,
      dutyTop: r(duty.top), dutyBottom: r(duty.bottom), numericCentre: card ? r(card.centre) : null, dutyCentre: r(duty.centre),
      dutyFontPx: r(duty.font),
    })
    if (label === 'zoom 1') await page.screenshot({ path: `${out}/zoom1-${id}-${n}-lines.png`, clip: { x: g.node.centre - 110, y: g.node.top - 15, width: 220, height: 135 } })
  }
}

await check('AC1 default: Duty is in its group and checked', async () => {
  await calculate('rc-s', 'airside')
  await prefs(async () => {
    assert.equal(await dialog().getByRole('group', { name: 'Values on result cards' }).getByRole('checkbox').count(), 4)
    assert(await cardBox('Duty').isChecked())
    await page.screenshot({ path: `${out}/dialog.png` })
  })
})
for (const [id, view] of [['R1', 'airside'], ['C1', 'airside'], ['C1', 'water']]) {
  await check(`AC4 zoom 1, ${view} ${id}: three, one and zero numeric lines`, async () => {
    await show(view)
    await positions(id, view === 'airside' ? 'zoom 1' : 'zoom 1 water', 1)
  })
}
await check('AC4 other text sizes at zoom 1 (8, 11 and 16 pt)', async () => {
  await show('airside')
  for (const pt of ['8', '11', '16']) {
    await prefs(() => dialog().getByLabel('Result text size').selectOption(pt))
    await positions('R1', `zoom 1, ${pt} pt`, 1)
    near(measured.at(-1).dutyFontPx, (Number(pt) * 96) / 72, `${pt} pt`)
  }
  await prefs(() => dialog().getByLabel('Result text size').selectOption('10'))
})

await check('AC2 Duty alone, Duty off, all four off; drawing, undo, result and drawing storage untouched', async () => {
  await tick([...ALL, 'Duty'])
  const before = await state()
  const full = await canvasText()
  assert.deepEqual(Object.keys(full.duties).sort(), ['C1', 'C2', 'R1', 'R2', 'R3'])
  await tick(['Duty'])
  assert.deepEqual(await canvasText(), { duties: full.duties, cards: {}, dutyWords: 5 })
  await page.screenshot({ path: `${out}/duty-only.png` })
  await tick(ALL)
  assert.deepEqual(await canvasText(), { duties: {}, cards: full.cards, dutyWords: 0 })
  await tick([])
  assert.deepEqual(await canvasText(), { duties: {}, cards: {}, dutyWords: 0 })
  assert.equal(await state(), before)
})
await check('AC3 Show results off and on with Duty alone', async () => {
  await tick(['Duty'])
  const before = await canvasText()
  const s = await state()
  const button = page.getByRole('button', { name: 'Show results' })
  await button.click()
  assert.deepEqual(await canvasText(), { duties: {}, cards: {}, dutyWords: 0 })
  assert.equal(await state(), s)
  await prefs(async () => assert(await cardBox('Duty').isChecked()))
  await button.click()
  assert.deepEqual(await canvasText(), before)
})
await check('AC3 the Inspector shows the duty with Duty and Show results off', async () => {
  await tick([])
  const button = page.getByRole('button', { name: 'Show results' })
  await button.click()
  for (const id of ['R1', 'C1']) {
    await page.locator(`[data-testid="node-${id}"]`).click({ position: { x: 14, y: 33 } }) // off centre: a duct's hit area can cross the middle, the toolbar the top
    await page.getByRole('region', { name: 'Results' }).getByText('Duty: Cooling', { exact: true }).waitFor({ timeout: 3000 })
  }
  assert.equal((await canvasText()).dutyWords, 0)
  await page.getByRole('region', { name: 'Results' }).scrollIntoViewIfNeeded()
  await page.getByText('Duty: Cooling', { exact: true }).scrollIntoViewIfNeeded()
  await page.screenshot({ path: `${out}/inspector-duty.png` })
  await button.click()
  await page.keyboard.press('Escape')
})
await check('AC1 reload keeps Duty unchecked, then checked; Reset checks it', async () => {
  for (const on of [false, true]) {
    await tick(on ? ['Duty'] : ['Flow'])
    await page.reload()
    await page.waitForSelector('[data-testid=canvas]')
    await prefs(async () => assert.equal(await cardBox('Duty').isChecked(), on))
  }
  await tick([])
  await prefs(async () => {
    await dialog().getByRole('button', { name: 'Reset to defaults' }).click()
    assert(await cardBox('Duty').isChecked())
  })
})
for (const [name, extra] of [['without showDuty', {}], ['with showDuty: "no"', { showDuty: 'no' }]]) {
  await check(`AC1 old saved preferences ${name}: Duty on, the rest kept`, async () => {
    await page.evaluate(
      ([k, v]) => {
        const p = JSON.parse(localStorage.getItem(k))
        delete p.showDuty
        localStorage.setItem(k, JSON.stringify({ ...p, cardValues: { massFlow: false, flow: true, temperature: false }, units: 'si', ...v }))
      },
      [PREFS, extra],
    )
    await page.reload()
    await page.waitForSelector('[data-testid=canvas]')
    await prefs(async () => {
      assert(await cardBox('Duty').isChecked())
      assert.deepEqual([await cardBox('Mass flow').isChecked(), await cardBox('Flow').isChecked()], [false, true])
      assert(await dialog().getByLabel('SI (°C, kW, kg/s, L/s)').isChecked())
      await dialog().getByRole('button', { name: 'Reset to defaults' }).click()
    })
  })
}
await check('no page errors', () => assert.deepEqual(pageErrors, []))

writeFileSync(`${out}/results.json`, JSON.stringify({ results, measured }, null, 1) + '\n')
await browser.close()
process.exitCode = results.every((r) => r.pass) ? 0 : 1
