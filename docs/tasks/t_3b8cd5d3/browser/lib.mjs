// Helpers for the tester's acceptance walk (V2.1.1-T14). Real browser, real API, mouse and keyboard only.
import { mkdirSync, readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'

export const UI = process.env.UI_URL ?? 'http://127.0.0.1:15324/'
export const REPO = process.env.REPO ?? '/Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_3b8cd5d3'
export const OUT = process.env.OUT ?? `${process.env.HOME}/scratch/t_3b8cd5d3/t/out`
mkdirSync(OUT, { recursive: true })

export let failures = 0
export const check = (name, ok, detail = '') => {
  if (!ok) failures += 1
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail !== '' ? ' :: ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`)
}

export async function start() {
  const browser = await chromium.launch({ executablePath: process.env.CHROME })
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  page.on('dialog', (d) => d.accept())
  page.on('pageerror', (e) => check('no page error', false, e.message))
  await page.goto(UI)
  await page.waitForSelector('[data-testid=canvas]')
  const h = {
    browser, page,
    btn: (name) => page.getByRole('button', { name, exact: true }).first().click(),
    view: (name) => page.locator('.view-switch').getByRole('button', { name, exact: true }).click(),
    tab: (name) => page.getByRole('tab', { name, exact: typeof name === 'string' }).click(),
    async xy(gx, gy) {
      const c = await page.locator('[data-testid=canvas]').boundingBox()
      const m = await page.evaluate(() => {
        const t = new DOMMatrix(getComputedStyle(document.querySelector('.react-flow__viewport')).transform)
        return { z: t.a, x: t.e, y: t.f }
      })
      return { x: c.x + m.x + gx * 20 * m.z, y: c.y + m.y + gy * 20 * m.z }
    },
    async at(gx, gy) { const q = await h.xy(gx, gy); await page.mouse.click(q.x, q.y) },
    async point(gx, gy) { const q = await h.xy(gx, gy); await page.mouse.move(q.x, q.y, { steps: 3 }) },
    async drag(from, to) {
      const a = await h.xy(...from), b = await h.xy(...to)
      await page.mouse.move(a.x, a.y)
      await page.mouse.down()
      await page.mouse.move(b.x, b.y, { steps: 12 })
      await page.mouse.up()
    },
    async place(label, gx, gy) { await h.btn(label); await h.at(gx, gy) },
    async port(id, port) {
      const box = await page.locator(`[data-testid="node-${id}"] [data-port="${port}"]`).boundingBox()
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    },
    async junction(id) {
      const box = await page.locator(`[data-testid="node-${id}"]`).boundingBox()
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    },
    async clickNode(id) { const b = await page.locator(`[data-testid="node-${id}"]`).boundingBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2) },
    async doc() {
      const before = await page.locator('[role=tab][aria-selected=true]').innerText()
      await h.tab('JSON')
      const t = await page.getByRole('tabpanel').innerText()
      await page.getByRole('tab', { name: before.startsWith('Coils') ? /^Coils/ : before, exact: true }).or(page.getByRole('tab', { name: /^Coils/ }).filter({ hasText: before })).first().click()
      return JSON.parse(t.slice(t.indexOf('{')))
    },
    async obj(id) {
      const d = await h.doc()
      return [...d.components, ...d.rooms, ...d.nodes, ...d.duct_nodes, ...d.pipes, ...d.ducts].find((o) => o.id === id)
    },
    async ids() {
      const d = await h.doc()
      return [...d.components, ...d.rooms, ...d.nodes, ...d.duct_nodes, ...d.pipes, ...d.ducts].map((o) => o.id)
    },
    nodes: () => page.locator('[data-testid^="node-"]').evaluateAll((l) => l.map((e) => e.dataset.nodeId).sort()),
    openEnds: () => page.locator('[data-testid^="open-end-"]').evaluateAll((l) => l.map((e) => e.dataset.testid.slice(9)).sort()),
    selected: () => page.locator('.component-node.selected, .junction-node.selected, .room-node.selected, [data-testid^="node-"].selected').evaluateAll((l) => [...new Set(l.map((e) => e.dataset.nodeId))].sort()),
    async panel() { return page.getByRole('tabpanel').innerText() },
    async inspector() { await h.tab('Inspector'); return h.panel() },
    coilsTab: () => page.getByRole('tab', { name: /^Coils/ }),
    row: (id) => page.locator('.coil-row').filter({ hasText: id }),
    async dragRow(id, gx, gy) {
      const r = await h.row(id).boundingBox()
      const q = await h.xy(gx, gy)
      await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2)
      await page.mouse.down()
      await page.mouse.move(q.x, q.y, { steps: 12 })
      await page.mouse.up()
    },
    async field(label, value) {
      await h.tab('Inspector')
      const f = page.getByRole('tabpanel').getByLabel(label, { exact: true })
      await f.fill(String(value))
      await f.press('Enter')
    },
    async select(label, option) {
      await h.tab('Inspector')
      await page.getByRole('tabpanel').getByLabel(label, { exact: true }).selectOption({ label: option })
    },
    notice: async () => (await page.locator('[data-testid=canvas-notice]').allInnerTexts()).join(' '),
    async open(rel) {
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: /^Open file/ }).click()])
      await chooser.setFiles(rel.startsWith('/') ? rel : `${REPO}/${rel}`)
      await page.waitForTimeout(400)
    },
    async save(name) {
      const [dl] = await Promise.all([page.waitForEvent('download'), h.btn('Save to file')])
      const path = `${OUT}/${name}`
      await dl.saveAs(path)
      return JSON.parse(readFileSync(path))
    },
    async calc() {
      const [r] = await Promise.all([page.waitForResponse((r) => r.url().includes('/api/v1/calculate')), h.btn('Calculate')])
      await page.waitForTimeout(300)
      return { status: r.status(), body: await r.json() }
    },
    card: async (id) => ((await page.locator(`[data-testid="result-${id}"]`).count()) ? (await page.locator(`[data-testid="result-${id}"]`).first().innerText()).replace(/\n/g, ' | ') : ''),
    duty: async (id) => ((await page.locator(`[data-testid="duty-${id}"]`).count()) ? page.locator(`[data-testid="duty-${id}"]`).innerText() : ''),
    async issues() { await h.tab('Issues'); return (await h.panel()).replace(/\n/g, ' ') },
    shot: (name) => page.screenshot({ path: `${OUT}/${name}.png` }),
    ctrl: (k) => page.keyboard.press(`Control+${k}`),
    esc: () => page.keyboard.press('Escape'),
  }
  return h
}

export async function finish(h) {
  await h.browser.close()
  console.log(failures ? `${failures} FAILED` : 'ALL PASSED')
  process.exitCode = failures ? 1 : 0
}
