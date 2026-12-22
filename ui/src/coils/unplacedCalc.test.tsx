// V2.1.1-T8 criterion 5 (R25.4): an unplaced coil is still sent to the engine, and the engine's errors for
// it are the existing ones. Each test calculates a v4 example file; the mocked response is the fluid-api's
// full answer to that same file, captured from the running API. `engine/tests/contract_v4.rs` pins the
// same codes for these files on the engine side.
import { readFileSync } from 'node:fs'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from '../App'
import { parseDrawing } from '../model/checkDrawing'
import type { SystemDescription } from '../model/schema'
import { unplacedCoils } from '../model/views'
import { EMPTY_DOC, useFluidStore } from '../store'

vi.setConfig({ testTimeout: 30_000 })

const st = () => useFluidStore.getState()

const example = (name: string) =>
  JSON.parse(readFileSync(`${process.cwd()}/../schema/examples/v4/engine-invalid/${name}.json`, 'utf8')) as SystemDescription

const issue = (code: string, message: string, object_id: string, field: string | null) => ({ code, message, object_id, field, related_ids: [] })
const noAir = (id: string) =>
  issue(
    'coil_no_air_flow',
    `Coil ${id}: no air flows through it, because no duct is connected to its air ports. Connect a duct from its \`out\` port to a room, and a duct from the room back to its \`in\` port.`,
    id,
    null,
  )
const noPipe = (what: string, id: string, port: string, role = '') =>
  issue('port_unconnected', `${what} ${id}: the \`${port}\` port${role} has no pipe. Connect a pipe to it, or delete the component.`, id, `ports.${port}`)

/** Open the example, press Calculate, show the Issues tab. Returns the drawing that was posted. */
async function calculate(name: string, errors: ReturnType<typeof issue>[]) {
  const answer = JSON.stringify({ version: 4, status: 'invalid', results: {}, errors, warnings: [] })
  const fetchMock = vi.fn<typeof fetch>(async () => new Response(answer, { status: 200, headers: { 'content-type': 'application/json' } }))
  vi.stubGlobal('fetch', fetchMock)
  const user = userEvent.setup()
  render(<App />)
  const opened = parseDrawing(example(name))
  if (!opened.ok) throw new Error(`${name} does not open`)
  act(() => st().resetDocument(opened.doc))
  await user.click(screen.getByRole('button', { name: /^Calculate/ }))
  const call = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/api/v1/calculate'))!
  await user.click(screen.getByRole('tab', { name: /^Issues/ }))
  return { user, posted: JSON.parse(String(call[1]!.body)) as SystemDescription }
}

beforeEach(() => {
  localStorage.clear()
  st().resetDocument(EMPTY_DOC)
  st().setView('water')
})
afterEach(() => vi.unstubAllGlobals())

it('unplaced in Airside: the example is posted unchanged and coil_no_air_flow is on each unplaced coil', async () => {
  const name = 'air-coil-unplaced-airside'
  const { user, posted } = await calculate(name, [noAir('C1'), noAir('C2')])
  expect(posted).toEqual(example(name))
  expect(unplacedCoils(st().doc, 'airside').map((c) => c.id)).toEqual(['C1', 'C2'])
  expect(await screen.findAllByText(/no air flows through it/)).toHaveLength(2)
  await user.click(screen.getByText(/Coil C1: no air flows/))
  expect(st().selection).toEqual(['C1'])
})

it('unplaced in Water: the example is posted unchanged and the water-side errors are listed', async () => {
  const name = 'coil-unplaced-water'
  const { user, posted } = await calculate(name, [
    noPipe('Boiler', 'B1', 'in', ' (return)'),
    noPipe('Boiler', 'B1', 'out', ' (supply)'),
    noPipe('Coil', 'C1', 'in'),
    noPipe('Coil', 'C1', 'out'),
  ])
  expect(posted).toEqual(example(name))
  expect(unplacedCoils(st().doc, 'water').map((c) => c.id)).toEqual(['C1'])
  expect(await screen.findAllByText(/Coil C1: .*port has no pipe/)).toHaveLength(2)
  // The issue row of a coil that is on no canvas still selects it, and the tab shows its fields.
  await user.click(screen.getByText(/Coil C1: the `in` port/))
  expect(st().selection).toEqual(['C1'])
  await user.click(screen.getByRole('tab', { name: 'Coils (1)' }))
  expect(screen.getByTestId('inspector-id')).toHaveTextContent('C1')
})
