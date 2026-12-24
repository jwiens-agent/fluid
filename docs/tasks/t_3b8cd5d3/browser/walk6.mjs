// Changed older steps: 15.2 Try it 3-6, 15.4 Try it 1-5, 19.16 parts A, B, C, D; and 21.4.6 on a fresh page.
import { start, finish, check } from './lib.mjs'
const h = await start()
const { page } = h
const has = (s, ...parts) => parts.every((p) => s.includes(p))
const card = async (id) => { const c = await h.card(id); const d = await h.duty(id); return `${c} | ${d}` }
const group = () => page.getByRole('group', { name: 'Connectors' })
const marks = (id) => page.locator(`[data-testid="node-${id}"] [data-port]`).evaluateAll((l) => l.map((e) => `${e.dataset.port}:${e.getAttribute('points')}`).join(';'))

// 21.4.6 exactly: each click must move the triangles
await h.open('schema/examples/v4/valid/rc-r2.json'); await h.view('Airside'); await h.clickNode('R1'); await h.tab('Inspector')
let prev = await marks('R1')
for (const n of ['Switch in/out', 'Vertical', 'Same side', 'Top', 'Bottom', 'Left', 'Right']) {
  const t = group().getByRole('radio', { name: n, exact: true }).or(group().getByRole('button', { name: n, exact: true })).or(group().getByRole('checkbox', { name: n, exact: true }))
  const checkedBefore = await t.first().isChecked().catch(() => null)
  await t.first().click()
  const now = await marks('R1')
  check(`21.4.6 "${n}" moves the triangles`, now !== prev, `already selected=${checkedBefore}`)
  if (n === 'Top') await h.shot('guide-21-4-6-top-already-selected')
  prev = now
}
// 15.2
await h.btn('New drawing'); await h.view('Water'); await h.place('Boiler', 12, 12); await h.clickNode('B1'); await h.tab('Inspector')
await group().getByRole('radio', { name: 'Same side', exact: true }).click()
check('15.2.5 Left selected', await group().getByRole('radio', { name: 'Left', exact: true }).isChecked())
// 15.4
await h.btn('New drawing'); await h.view('Water'); await h.place('Coil', 15, 8); await h.place('Coil', 15, 14); await h.place('Coil', 15, 20)
for (const [id, l] of [['C1', -10000], ['C2', -20000], ['C3', -30000]]) { await h.clickNode(id); await h.select('Coil type', 'Direct load'); await h.field('Load (BTU/hr)', l) }
const box = async () => { const a = await h.xy(8, 4), b = await h.xy(22, 24); await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 8 }); await page.mouse.up() }
await h.at(40, 40); await box(); let t = await h.inspector()
const load = page.getByRole('tabpanel').getByLabel('Load (BTU/hr)', { exact: true })
check('15.4.1 3 coils selected, Load mixed', /3 coils selected/i.test(t) && (await load.inputValue()) === '' && (await load.getAttribute('placeholder')) === 'mixed' && (await page.getByRole('tabpanel').getByLabel('Design dT (F)').inputValue()) === '20', t)
await h.field('Design dT (F)', 15); await h.at(40, 40); await h.ctrl('z'); await box(); await h.tab('Inspector')
check('15.4.2 undo all', (await h.doc()).components.every((c) => c.parameters.dt_f === 20))
await h.field('Design dT (F)', 0); await h.tab('Inspector')
check('15.4.3 red message, Calculate greyed', await page.getByRole('button', { name: 'Calculate', exact: true }).isDisabled())
await h.field('Design dT (F)', 25); check('15.4.3 message goes', !(await page.getByRole('button', { name: 'Calculate', exact: true }).isDisabled()))
await h.tab('Inspector'); await group().getByText('Switch in/out').click()
check('15.4.4 all three switch', (await marks('C1')) === (await marks('C3')) && (await marks('C1')).startsWith('in:76'), await marks('C1'))
await h.at(40, 40); await h.ctrl('z'); check('15.4.4 one undo', (await marks('C1')).startsWith('in:4') && (await marks('C3')).startsWith('in:4'))
await h.place('Boiler', 6, 14); await h.btn('Pipe'); await h.port('B1', 'out'); await h.port('C2', 'in'); await h.esc()
await h.at(40, 40); await h.clickNode('B1'); await page.keyboard.down('Control'); await h.clickNode('C1'); await page.keyboard.up('Control'); t = await h.inspector()
check('15.4.5 2 objects selected', /2 objects selected/i.test(t) && !/Design dT/.test(t), t)
// 19.16 A
await h.open('schema/examples/v3/valid/rc-s.json')
check('A1 Water pressed', (await page.locator('.view-switch [aria-pressed=true]').innerText()) === 'Water' && (await h.nodes()).filter((n) => !/^J/.test(n)).join() === 'C1,C2,CH1', await h.nodes())
let r = await h.calc(); await h.at(40, 40)
check('A2', r.body.status === 'ok' && /No issues/.test(await h.issues()) && has(await card('C1'), '3,334 lb/hr', '6.66 GPM', '44.0 → 54.8 F') && (await card('CH1')).includes('5,229 lb/hr'))
await h.view('Airside')
const d2 = await page.locator('[data-testid="pipe-D2"]').textContent()
check('A3', has(await card('R1'), '4,994 lb/hr', '1,080 CFM', '55.0 → 75.0 F', 'Duty: Cooling') && has(await card('C1'), '7,932 lb/hr', '1,778 CFM', '73.9 → 55.0 F', 'Duty: Cooling') && d2.includes('4,994 lb/hr · 1,080 CFM · 55.0 F'), d2)
await h.clickNode('C1'); t = await h.inspector()
check('A4', has(t, 'Duty', 'Air side', 'Water side', 'Coil', '10.8 F', '0.632', '2,451 BTU/hr·F'), t)
const unit = async (v) => { await h.btn('Preferences'); await page.getByRole('radio', { name: new RegExp('^' + v + ' ') }).check(); await page.getByRole('button', { name: 'Close' }).click() }
await unit('SI'); r = null; await h.clickNode('C1'); t = await h.inspector()
check('A5 SI', has(await card('R1'), '0.629 kg/s', '509.7 L/s', '12.8 → 23.9 °C') && has(t, '1,292.8 W/K', '6.0 K'), await card('R1'))
await unit('IP'); await h.clickNode('R1'); await h.tab('Inspector')
const sl = page.getByRole('tabpanel').getByLabel('Sensible load (BTU/hr)')
await sl.fill('30000'); await sl.press('Escape'); check('A6 Esc', (await sl.inputValue()) === '24000', await sl.inputValue())
await sl.fill('30000'); await sl.press('Enter'); await h.tab('Inspector'); await h.ctrl('z')
check('A6 undo', (await h.obj('R1')).parameters.load_btu_hr === 24000)
// B
await h.open('schema/examples/v3/valid/rc-v1-series-pair.json'); await h.view('Airside'); r = await h.calc(); await h.at(40, 40)
check('B7', r.body.status === 'ok' && has(await card('R1'), '5,876 lb/hr', '1,271 CFM', '55.0 → 72.0 F') && has(await card('R2'), '5,876 lb/hr', '1,313 CFM', '72.0 → 74.8 F'), [await card('R1'), await card('R2')])
await h.point(10, 10); await page.mouse.wheel(0, 400); await page.waitForTimeout(400)
await h.clickNode('R2'); await h.field('Airflow (CFM)', 1250); r = await h.calc(); let iss = await h.issues()
check('B8', (iss.match(/flow_conflict|in series/g) ?? []).length >= 2 && has(iss, 'so both carry the same air. Room R1 sets 5875.5 lb/hr, which is 1312.6 CFM', '5595.3 lb/hr', "set this room's airflow to 1312.6 CFM"), iss)
await h.clickNode('R2'); await h.select('Airflow mode', 'Transfer'); r = await h.calc(); await h.at(40, 40)
check('B9', r.body.status === 'ok' && (await card('R2')).includes('72.0 → 74.8 F'), await card('R2'))
await h.open('schema/examples/v3/valid/rc-v4-setpoint-miss.json'); await h.view('Airside'); r = await h.calc(); iss = await h.issues()
check('B10', has(iss, 'Room R2: with its airflow of 1313.0 CFM it reaches 76.3 F, not its 75.0 F setpoint'), iss)
await h.open('schema/examples/v3/engine-invalid/rc-v12-all-transfer-ring.json'); await h.view('Airside'); r = await h.calc(); iss = await h.issues()
check('B11 messages', has(iss, 'Room R1: it is in Transfer mode, so it takes the air of its duct stream', 'Room R2:'), iss)
await h.clickNode('R1'); await h.select('Airflow mode', 'Calculated'); r = await h.calc(); check('B11 solves', r.body.status === 'ok', r.body.status)
// C
await h.open('schema/examples/v3/engine-invalid/rc-v17-room-pulls-air-backwards.json'); await h.view('Airside'); r = await h.calc(); iss = await h.issues()
check('C12', has(iss, 'Duct D6: the real flows need 1248.549 lb/hr to run backwards through Room R3', '6242.744', '4994.195', 'D7'), iss)
await h.clickNode('R2'); await h.field('Sensible load (BTU/hr)', 16000); r = await h.calc(); await h.at(40, 40)
check('C13', r.body.status === 'ok' && has(await card('R3'), '1,665 lb/hr', '65.0 → 67.5 F'), await card('R3'))
// D
await h.open('schema/examples/v3/engine-invalid/rc-k-capacity-exceeded.json'); await h.view('Water'); r = await h.calc(); iss = await h.issues()
check('D14', has(iss, 'maximum water flow of 20.00 GPM', 'it can only heat the air to 116.1 F, short of its 120.0 F'), iss)
await h.clickNode('C1'); await h.field('Leaving air temperature (F)', 110); r = await h.calc(); await h.at(40, 40)
check('D15', r.body.status === 'ok' && has(await card('C1'), '7,218 lb/hr', '14.80 GPM', '170.0 → 156.7 F'), await card('C1'))
await h.view('Airside'); await h.clickNode('C1'); check('D15 effectiveness', (await h.inspector()).includes('0.429'))
await h.view('Water'); await h.clickNode('C1'); await h.tab('Inspector'); await page.getByText('Advanced').click()
const mx = page.getByRole('tabpanel').getByLabel('Maximum water flow (GPM)')
check('D16 placeholder', (await mx.getAttribute('placeholder')) === '2 × nominal = 20 GPM', await mx.getAttribute('placeholder'))
await mx.fill('14.5'); await mx.press('Enter'); r = await h.calc(); iss = await h.issues()
check('D16 exceeded', has(iss, 'maximum water flow of 14.50 GPM (set on the coil) it can only heat the air to 109.7 F'), iss)
await finish(h)
