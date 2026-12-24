// Round 2 retest (V2.1.1-T14): guide 21.4 step 6 and the new end of 21.5, plus the 21.9 junction limit.
import { start, finish, check } from './lib.mjs'
const h = await start()
const { page } = h

// 21.4 step 6 word for word
await h.open('schema/examples/v4/valid/rc-r2.json'); await h.view('Airside'); await h.clickNode('R1'); await h.tab('Inspector')
const marks = () => page.locator('[data-testid="node-R1"] [data-port]').evaluateAll((l) => l.map((e) => `${e.dataset.port}:${e.getAttribute('points')}`).join(';'))
const ducts = async () => JSON.stringify((await h.doc()).ducts.map((d) => [d.id, d.route]))
const before = await ducts()
const group = page.getByRole('group', { name: 'Connectors' })
const control = (n) => group.getByRole('radio', { name: n, exact: true }).or(group.getByRole('button', { name: n, exact: true })).or(group.getByRole('checkbox', { name: n, exact: true })).first()
await h.tab('Inspector')
let prev = await marks()
for (const [i, n] of ['Switch in/out', 'Vertical', 'Same side', 'Bottom', 'Left', 'Right', 'Top'].entries()) {
  await control(n).click()
  const now = await marks()
  check(`21.4.6 click ${i + 1} "${n}" moves the triangles`, now !== prev)
  if (n === 'Same side') { check('21.4.6 Top already selected after Same side', await control('Top').isChecked()); await h.shot('r2-21-4-6-same-side') }
  prev = now
}
const after = await ducts()
check('21.4.6 duct routes unchanged', after === before, after === before ? '' : { before, after })

// 21.5: click points on a junction dot
const clickAt = async (id, where) => {
  await h.esc(); await h.at(2, 2)
  const b = await page.locator(`[data-testid="node-${id}"]`).boundingBox()
  const [x, y] = { centre: [b.width / 2, b.height / 2], top: [b.width / 2, 1], bottom: [b.width / 2, b.height - 1], left: [1, b.height / 2], right: [b.width - 1, b.height / 2] }[where]
  await page.mouse.click(b.x + x, b.y + y)
  return (await h.inspector()).replace(/\n/g, ' ').slice(0, 60)
}
const isJunction = (s) => /^(Duct j|J)unction\b.*\bD?J1\b/i.test(s)
const isLine = (s) => /^(Pipe|Duct(?! junction))\b/i.test(s)
const expectClicks = async (label, expected, jid = 'J1') => {
  for (const [where, junction] of Object.entries(expected)) {
    const s = await clickAt(jid, where)
    check(`${label}: ${where} selects ${junction ? 'the junction' : 'a pipe/duct'}`, junction ? isJunction(s) : isLine(s), s)
  }
}
const boxSelect = async (label) => {
  await h.esc(); await h.at(2, 2)
  await h.drag([12, 9], [14, 11])
  const s = (await h.inspector()).replace(/\n/g, ' ').slice(0, 60)
  check(`${label}: solid box selects only the junction`, isJunction(s), [s, await h.selected()])
}

// Water: practice drawing of 21.3
await h.btn('New drawing'); await h.view('Water'); await h.place('Boiler', 5, 10); await h.place('Coil', 21, 10); await h.place('Coil', 21, 16)
await h.btn('Pipe'); await h.port('B1', 'out'); await h.port('C1', 'in'); await h.at(13, 10); await h.at(13, 16); await h.port('C2', 'in'); await h.esc()
await expectClicks('practice J1', { top: true, centre: false, left: false, right: false, bottom: false })
await clickAt('J1', 'top'); await h.shot('r2-21-5-top-edge')

// Water: pipes left, right and top; then all four sides
await h.btn('New drawing'); await h.view('Water'); await h.place('Boiler', 5, 10); await h.place('Coil', 21, 10); await h.place('Coil', 21, 4)
await h.btn('Pipe'); await h.port('B1', 'out'); await h.port('C1', 'in'); await h.at(13, 10); await h.at(13, 4); await h.port('C2', 'in'); await h.esc()
check('water: one junction, three pipes', (await h.doc()).pipes.length === 3)
await expectClicks('water pipe at top', { top: false, left: false, right: false, bottom: true })
await h.place('Coil', 21, 16); await h.btn('Pipe'); await h.junction('J1'); await h.at(13, 16); await h.port('C3', 'in'); await h.esc()
let d = await h.doc()
check('water: four pipes on J1', d.nodes.length === 1 && d.pipes.filter((p) => JSON.stringify(p).includes('"J1')).length === 4, d.pipes.map((p) => [p.from, p.to]))
await expectClicks('water four sides', { top: false, left: false, right: false, bottom: false, centre: false })
await boxSelect('water four sides'); await h.shot('r2-four-sides-water')

// Airside: duct junction, three ducts then four
await h.btn('New drawing'); await h.view('Airside'); await h.place('Coil', 5, 10); await h.place('Room', 21, 10); await h.place('Room', 21, 3)
await h.btn('Duct'); await h.port('C1', 'out'); await h.port('R1', 'in'); await h.at(13, 10); await h.at(13, 3); await h.port('R2', 'in'); await h.esc()
d = await h.doc()
check('air: one duct junction, three ducts', d.duct_nodes.length === 1 && d.duct_nodes[0].id === 'DJ1' && d.ducts.length === 3, [d.duct_nodes, d.ducts.length])
await expectClicks('air duct at top', { top: false, left: false, right: false, bottom: true }, 'DJ1')
await h.place('Room', 21, 17); await h.btn('Duct'); await h.junction('DJ1'); await h.at(13, 17); await h.port('R3', 'in'); await h.esc()
d = await h.doc()
check('air: four ducts on J1', d.duct_nodes.length === 1 && d.ducts.filter((p) => JSON.stringify(p).includes('"DJ1')).length === 4, d.ducts.map((p) => [p.from, p.to]))
await expectClicks('air four sides', { top: false, left: false, right: false, bottom: false, centre: false }, 'DJ1')
await boxSelect('air four sides'); await h.shot('r2-four-sides-air')
await finish(h)
