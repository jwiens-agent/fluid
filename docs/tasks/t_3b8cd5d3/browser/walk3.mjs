// V2.1.1-3 (build ac5-two-rooms in the UI), V2.1.1-9, V2.1.1-12, guide 21.7/21.8 and the handoff edge cases.
import { execFileSync } from 'node:child_process'
import { start, finish, check, OUT, REPO } from './lib.mjs'
const h = await start()
const { page } = h
const J = JSON.stringify
const P = async (from, vias, to) => { await from(); for (const v of vias) await h.at(...v); await to() }
const port = (id, p) => () => h.port(id, p)
const jn = (id) => () => h.junction(id)

// ---- V2.1.1-3
await h.btn('New drawing'); await h.view('Water')
await h.place('Chiller', 8, 8); await h.place('Coil', 22, 4); await h.place('Coil', 22, 8); await h.place('Coil', 22, 12)
await h.place('Junction', 14, 8); await h.place('Junction', 28, 8)
for (const [id, load, dt] of [['C2', 40000, 15], ['C3', 25000, 10]]) {
  await h.clickNode(id); await h.select('Coil type', 'Direct load'); await h.field('Load (BTU/hr)', load).catch(async (e) => { console.log(await h.inspector()); throw e }); await h.field('Design dT (F)', dt)
}
await h.clickNode('C1')
await h.field('Capacity (BTU/hr)', 60000); await h.field('Water flow (GPM)', 12); await h.field('Air flow (CFM)', 2500)
await h.btn('Pipe')
await P(port('CH1', 'out'), [], jn('J1'))
await P(jn('J1'), [[14, 4]], port('C1', 'in'))
await P(jn('J1'), [], port('C2', 'in'))
await P(jn('J1'), [[14, 12]], port('C3', 'in'))
await P(port('C1', 'out'), [[28, 4]], jn('J2'))
await P(port('C2', 'out'), [], jn('J2'))
await P(port('C3', 'out'), [[28, 12]], jn('J2'))
await P(jn('J2'), [[32, 8], [32, 16], [4, 16], [4, 8]], port('CH1', 'in'))
await h.esc()
await h.view('Airside'); await h.coilsTab().click(); await h.dragRow('C1', 8, 8)
await h.place('Room', 22, 4); await h.place('Room', 22, 12); await h.place('Duct junction', 14, 8); await h.place('Duct junction', 28, 8)
await h.clickNode('R1'); await h.field('Sensible load (BTU/hr)', 24000).catch(async (e) => { console.log(await h.inspector()); throw e })
await h.clickNode('R2'); await h.field('Room setpoint (F)', 72)
await h.btn('Duct')
await P(port('C1', 'out'), [], jn('DJ1'))
await P(jn('DJ1'), [[14, 4]], port('R1', 'in'))
await P(jn('DJ1'), [[14, 12]], port('R2', 'in'))
await P(port('R1', 'out'), [[28, 4]], jn('DJ2'))
await P(port('R2', 'out'), [[28, 12]], jn('DJ2'))
await P(jn('DJ2'), [[32, 8], [32, 16], [4, 16], [4, 8]], port('C1', 'in'))
await h.esc()
let d = await h.doc()
check('V3 pipes P1-P8, ducts D1-D6, no open ends', d.pipes.length === 8 && d.ducts.length === 6 && (await h.openEnds()).length === 0, [d.pipes.map((p) => p.id), d.ducts.map((p) => p.id), await h.openEnds()])
const r = await h.calc()
check('V3 calculate 200', r.status === 200, r.body)
const cards = {}
for (const [view, ids] of [['Airside', ['C1', 'R1', 'R2']], ['Water', ['CH1', 'C1', 'C2', 'C3']]]) {
  await h.view(view); await h.at(40, 40)
  for (const id of ids) { cards[`${view} ${id}`] = `${await h.card(id)} | ${await h.duty(id)}`; console.log(`CARD ${view} ${id}: ${cards[`${view} ${id}`]}`) }
  await h.shot(`v3-${view.toLowerCase()}`)
}
const want = [['Airside C1', '7,932 lb/hr', '1,778 CFM', '73.9 → 55.0 F', 'Cooling'], ['Airside R1', '4,994 lb/hr', '1,080 CFM', '55.0 → 75.0 F', 'Cooling'], ['Airside R2', '2,938 lb/hr', '635 CFM', '55.0 → 72.0 F', 'Cooling'], ['Water CH1', '8,491 lb/hr', '16.96 GPM', '55.9 → 44.0 F', null], ['Water C1', '3,334 lb/hr', '6.66 GPM', '44.0 → 54.8 F', 'Cooling'], ['Water C2', '2,662 lb/hr', '5.32 GPM', '44.0 → 59.0 F', 'Cooling'], ['Water C3', '2,495 lb/hr', '4.98 GPM', '44.0 → 54.0 F', 'Cooling']]
for (const [k, m, f, t, duty] of want) check(`V3 card ${k}`, [m, f, t].every((s) => cards[k].includes(s)) && (duty ? cards[k].includes(`Duty: ${duty}`) : !cards[k].includes('Duty')), cards[k])
await h.save('ac5-two-rooms-built.json')
console.log(execFileSync('node', ['compare-pinned.mjs', 'http://127.0.0.1:18324', REPO, `${OUT}/ac5-two-rooms-built.json`]).toString())
// V12: no Mode field anywhere
const noMode = async (view, ids) => {
  await h.view(view)
  for (const id of ids) {
    await h.clickNode(id); const t = await h.inspector()
    const labels = await page.getByRole('tabpanel').getByLabel('Mode', { exact: true }).count()
    check(`V12 no Mode field on ${view} ${id}`, labels === 0 && !/^Mode$/m.test(t) && t.includes(id))
  }
}
await noMode('Water', ['CH1', 'C1', 'C2']); await noMode('Airside', ['C1', 'R1'])
await h.view('Water'); await h.place('Boiler', 36, 20); await noMode('Water', ['B1'])

// ---- 21.7
await h.btn('Preferences'); await page.getByRole('button', { name: 'Reset to defaults' }).click(); await page.getByRole('button', { name: 'Close' }).click()
await h.open('schema/examples/v4/valid/rc-s.json'); await h.view('Water'); await h.calc(); await h.view('Airside')
const air = ['C1', 'C2', 'R1', 'R2', 'R3']
const all = async () => Object.fromEntries(await Promise.all(air.map(async (id) => [id, [await h.card(id), await h.duty(id)].filter(Boolean).join(' | ')])))
let c = await all()
check('21.7.1 every coil and room card ends with Duty: Cooling', air.every((id) => c[id].endsWith('Duty: Cooling')), c)
await h.shot('v12-a-duty')
await h.btn('Preferences')
const g = page.getByRole('group', { name: 'Values on result cards' })
const boxes = await g.locator('label').allInnerTexts()
check('21.7.2 four ticked boxes', J(boxes.map((s) => s.trim())) === '["Mass flow","Flow","Temperature","Duty"]' && (await g.locator('input:checked').count()) === 4, boxes)
await g.getByLabel('Duty', { exact: true }).uncheck(); await page.getByRole('button', { name: 'Close' }).click()
c = await all()
check('21.7.3 only Duty lines disappear', air.every((id) => !c[id].includes('Duty') && c[id].includes('lb/hr') && c[id].includes(' F')), c)
await h.btn('Preferences'); await g.getByLabel('Duty', { exact: true }).check(); for (const n of ['Mass flow', 'Flow', 'Temperature']) await g.getByLabel(n, { exact: true }).uncheck(); await page.getByRole('button', { name: 'Close' }).click()
const onlyDuty = await Promise.all(air.map((id) => h.duty(id)))
c = await all()
check('21.7.4 only Duty, below the object', onlyDuty.every((s) => s === 'Duty: Cooling') && air.every((id) => !/lb\/hr|CFM| F\b/.test(c[id])), { onlyDuty, c })
await h.shot('v12-b-duty-only')
await h.btn('Preferences'); await g.getByLabel('Duty', { exact: true }).uncheck(); await page.getByRole('button', { name: 'Close' }).click()
await h.clickNode('C1'); let t = await h.inspector()
c = await all()
check('21.7.5 no cards; Results start with Duty: Cooling', Object.values(c).every((s) => s === '') && /Results\s*\n\s*(Duty:?\s*Cooling)/i.test(t), t.slice(t.indexOf('Results'), t.indexOf('Results') + 200))
await h.btn('Preferences'); await page.getByRole('button', { name: 'Reset to defaults' }).click(); await page.getByRole('button', { name: 'Close' }).click()
await h.view('Water'); await h.clickNode('CH1'); t = await h.inspector()
const res = t.slice(t.indexOf('Results'))
check('21.7.7 CH1 Results: Mass flow, Flow, temps, Load, no Duty', /Mass flow/.test(res) && /Flow/.test(res) && / F/.test(res) && /Load/.test(res) && !/Duty/.test(res) && !(await h.card('CH1')).includes('Duty'), res.replace(/\n/g, ' | '))
await h.shot('v12-c-ch1-no-duty')
await h.view('Airside'); await h.clickNode('R1'); t = await h.inspector()
check('21.7.8 R1 selected', /R1/.test(t))
await h.field('Sensible load (BTU/hr)', -24000); const bad = await h.calc(); let iss = await h.issues()
check('21.7.8 wrong sign error', iss.includes('Room R1: its load removes heat, so the supply air must be above its 75.0 F setpoint'), iss.slice(0, 300))
await h.shot('v12-d-wrong-sign')
await h.ctrl('z'); check('21.7.8 Ctrl+Z goes back', (await h.obj('R1')).parameters.load_btu_hr === 24000, (await h.obj('R1')).parameters)
await h.clickNode('R1'); await h.field('Sensible load (BTU/hr)', 0); await h.calc(); iss = await h.issues()
check('edge: room load 0', iss.includes('Room R1: load must not be zero'), iss.slice(0, 200))

// ---- 21.8 and V9
await h.open('schema/examples/v3/valid/rc-s.json'); await h.tab('JSON'); let txt = await h.panel()
check('21.8.1 version 4, no mode', /"version": 4/.test(txt.slice(txt.indexOf('{'), txt.indexOf('{') + 30)) && !/"mode"/.test(txt))
await h.view('Water'); await h.calc(); await h.at(40, 40)
let ch = await h.card('CH1')
check('21.8.2 / V9 rc-s CH1', ['5,229 lb/hr', '10.44 GPM', '54.7 → 44.0 F'].every((s) => ch.includes(s)), ch)
await h.shot('v9-a-rcs-v3')
await h.open('schema/examples/v2/valid/ac5-parallel-coils.json'); await h.view('Water'); await h.calc(); await h.at(40, 40)
ch = await h.card('B1')
check('V9 AC5 v2 B1', ['8,154 lb/hr', '16.78 GPM', '164.7 → 180.0 F'].every((s) => ch.includes(s)), ch)
await h.shot('v9-b-ac5-v2')

// ---- known limit 21.9: mode_conflict
await h.open('schema/examples/v4/valid/ac5-parallel-coils.json'); await h.view('Water'); await h.clickNode('C1'); await h.field('Load (BTU/hr)', 60000); await h.calc()
console.log('  mode_conflict:', (await h.issues()).match(/Coil C1: it is set[^.]*\.[^.]*\./)?.[0])

// ---- self connection: the boiler's connectors are 4 squares apart
await h.btn('New drawing'); await h.view('Water'); await h.place('Boiler', 30, 20); await h.btn('Pipe'); await h.at(8, 10); await h.at(12, 10); await page.keyboard.press('Enter'); await h.esc()
await h.btn('Pipe'); await h.drag([30, 20], [10, 10]); check('edge self-connect: both ends landed', (await h.openEnds()).length === 0, await h.openEnds())
await h.calc(); iss = await h.issues()
check('edge self-connect message', iss.includes('Pipe P1: both of its ends are on `B1`. Connect the pipe to two different objects.'), iss.slice(0, 300))
await finish(h)
