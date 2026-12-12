import { beforeEach, describe, expect, it } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Inspector } from './Inspector'
import { EMPTY_DOC, useFluidStore } from '../store'
import { layoutOf } from '../model/connectors'
import type { Component, SystemDescription } from '../model/schema'

const st = () => useFluidStore.getState()
const comp = (id: string) => st().doc.components.find((c) => c.id === id) as Component
const params = (id: string) => comp(id).parameters as unknown as Record<string, number | string>

let coils: string[] = []
let boilers: string[] = []
let chiller = ''

beforeEach(() => {
  st().resetDocument(EMPTY_DOC)
  coils = [0, 10, 20].map((x) => st().addObject('coil', { x, y: 0 }))
  st().setCoilType(coils, 'direct_load') // V2.1.1-T1: a new coil is Air side (R25.1)
  st().updateParametersMany(coils, { mode: 'heating' }) // the old Direct load default mode
  boilers = [0, 10].map((x) => st().addObject('boiler', { x, y: 20 }))
  chiller = st().addObject('chiller', { x: 0, y: 40 })
  // coils: equal dt (20), differing load; boilers differ in supply temp.
  st().updateParametersMany(coils, { dt_f: 20 })
  st().updateParameters(coils[0], { load_btu_hr: 1000 })
  st().updateParameters(coils[1], { load_btu_hr: 2000 })
  st().updateParameters(coils[2], { load_btu_hr: 3000 })
  st().updateParameters(boilers[0], { supply_temp_f: 120 })
  st().updateParameters(boilers[1], { supply_temp_f: 140 })
  st().resetDocument(st().doc)
  st().setSelection(coils)
})

const load = () => screen.getByLabelText('Load (BTU/hr)') as HTMLInputElement
const dt = () => screen.getByLabelText('Design dT (F)') as HTMLInputElement
const pastLen = () => st().history.past.length

describe('view selection', () => {
  it('shows the same-type view for several coils, boilers and chillers', () => {
    const { unmount } = render(<Inspector />)
    expect(screen.getByTestId('inspector-multi').textContent).toBe('3 coils selected')
    unmount()
    act(() => st().setSelection(boilers))
    const r2 = render(<Inspector />)
    expect(screen.getByTestId('inspector-multi').textContent).toBe('2 boilers selected')
    expect(screen.getByLabelText('Supply temperature (F)')).toBeTruthy()
    r2.unmount()
    // a chiller's multi view needs two: add one.
    const c2 = st().addObject('chiller', { x: 10, y: 40 })
    act(() => st().setSelection([chiller, c2]))
    render(<Inspector />)
    expect(screen.getByTestId('inspector-multi').textContent).toBe('2 chillers selected')
    expect(screen.getByLabelText('Supply temperature (F)')).toBeTruthy()
  })

  it('has colour, Connectors and Delete, but no name or id', () => {
    render(<Inspector />)
    expect(screen.getByRole('group', { name: 'Colour' })).toBeTruthy()
    expect(screen.getByRole('group', { name: 'Connectors' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Delete' })).toBeTruthy()
    expect(screen.queryByLabelText('Name')).toBeNull()
    expect(screen.queryByTestId('inspector-id')).toBeNull()
  })

  it('keeps the count view for mixed types', () => {
    act(() => st().setSelection([coils[0], boilers[0]]))
    render(<Inspector />)
    expect(screen.getByTestId('inspector-multi').textContent).toBe('2 objects selected')
    expect(screen.queryByLabelText('Load (BTU/hr)')).toBeNull()
    expect(screen.queryByRole('group', { name: 'Connectors' })).toBeNull()
    expect(screen.getByRole('group', { name: 'Colour' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Delete' })).toBeTruthy()
  })

  it('keeps the count view when a junction or a pipe is included', () => {
    const doc: SystemDescription = {
      ...st().doc,
      nodes: [{ id: 'J1', position: { x: 40, y: 0 } }],
      pipes: [{ id: 'P1', a: { id: 'J1' }, route: [{ x: 40, y: 0 }, { x: 45, y: 0 }] }],
    }
    act(() => st().resetDocument(doc))
    act(() => st().setSelection([coils[0], coils[1], 'J1']))
    const r = render(<Inspector />)
    expect(screen.getByTestId('inspector-multi').textContent).toBe('3 objects selected')
    expect(screen.queryByLabelText('Load (BTU/hr)')).toBeNull()
    r.unmount()
    act(() => st().setSelection([coils[0], coils[1], 'P1']))
    render(<Inspector />)
    expect(screen.getByTestId('inspector-multi').textContent).toBe('3 objects selected')
    expect(screen.queryByLabelText('Load (BTU/hr)')).toBeNull()
  })
})

describe('shared and mixed display', () => {
  it('shows a shared value, and an empty "mixed" field where values differ', () => {
    render(<Inspector />)
    expect(dt().value).toBe('20')
    expect(dt().placeholder).toBe('')
    expect(load().value).toBe('')
    expect(load().placeholder).toBe('mixed')
  })

  it('mode select shows a disabled "mixed" option while modes differ', () => {
    st().updateParameters(coils[0], { mode: 'cooling' })
    st().resetDocument(st().doc)
    st().setSelection(coils)
    render(<Inspector />)
    const sel = screen.getByLabelText('Mode') as HTMLSelectElement
    expect(sel.value).toBe('mixed')
    const mixed = Array.from(sel.options).find((o) => o.value === 'mixed')!
    expect(mixed.disabled).toBe(true)
  })

  it('mode select shows the shared mode', () => {
    render(<Inspector />)
    expect((screen.getByLabelText('Mode') as HTMLSelectElement).value).toBe('heating')
    expect(Array.from((screen.getByLabelText('Mode') as HTMLSelectElement).options).some((o) => o.value === 'mixed')).toBe(false)
  })

  it('Connectors group shows the shared layout', () => {
    render(<Inspector />)
    const radios = screen.getAllByRole('radio', { checked: true })
    expect(radios.length).toBe(2)
    expect((screen.getByLabelText('Switch in/out') as HTMLInputElement).checked).toBe(false)
  })
})

describe('commit to all', () => {
  it('one edit sets all, leaves other fields alone, and one undo restores all', async () => {
    const user = userEvent.setup()
    render(<Inspector />)
    const before = pastLen()
    await user.type(dt(), '5') // "205", still a draft
    expect(coils.map((c) => params(c).dt_f)).toEqual([20, 20, 20])
    expect(pastLen()).toBe(before)
    await user.tab()
    expect(coils.map((c) => params(c).dt_f)).toEqual([205, 205, 205])
    expect(coils.map((c) => params(c).load_btu_hr)).toEqual([1000, 2000, 3000])
    expect(pastLen()).toBe(before + 1) // 20 -> 205 is a single committed change
    act(() => st().undo())
    expect(coils.map((c) => params(c).dt_f)).toEqual([20, 20, 20])
    expect(coils.map((c) => params(c).load_btu_hr)).toEqual([1000, 2000, 3000])
  })

  it('coalesces keystrokes in one field into one undo step; blur ends the session', async () => {
    const user = userEvent.setup()
    render(<Inspector />)
    const before = pastLen()
    await user.clear(dt()) // empty: invalid, not committed
    expect(pastLen()).toBe(before)
    await user.type(dt(), '30') // 3 then 30: a draft until blur
    expect(pastLen()).toBe(before)
    await user.tab()
    expect(coils.map((c) => params(c).dt_f)).toEqual([30, 30, 30])
    expect(pastLen()).toBe(before + 1)
    await user.clear(load())
    await user.type(load(), '500')
    await user.tab()
    expect(coils.map((c) => params(c).load_btu_hr)).toEqual([500, 500, 500])
    expect(pastLen()).toBe(before + 2)
    act(() => st().undo())
    expect(coils.map((c) => params(c).load_btu_hr)).toEqual([1000, 2000, 3000])
    expect(coils.map((c) => params(c).dt_f)).toEqual([30, 30, 30])
  })

  it('typing into a mixed field commits to all and the field is no longer mixed', async () => {
    const user = userEvent.setup()
    render(<Inspector />)
    await user.type(load(), '750')
    await user.tab()
    expect(coils.map((c) => params(c).load_btu_hr)).toEqual([750, 750, 750])
    expect(load().value).toBe('750')
    expect(load().placeholder).toBe('')
  })

  it('undo re-syncs the drafts', async () => {
    const user = userEvent.setup()
    render(<Inspector />)
    await user.type(load(), '750')
    await user.tab()
    act(() => st().undo())
    expect(load().value).toBe('')
    expect(load().placeholder).toBe('mixed')
  })

  it('mode select commits to all as one undo step', async () => {
    const user = userEvent.setup()
    render(<Inspector />)
    const before = pastLen()
    await user.selectOptions(screen.getByLabelText('Mode'), 'cooling')
    expect(coils.map((c) => params(c).mode)).toEqual(['cooling', 'cooling', 'cooling'])
    expect(pastLen()).toBe(before + 1)
    act(() => st().undo())
    expect(coils.map((c) => params(c).mode)).toEqual(['heating', 'heating', 'heating'])
  })

  it('boilers: supply temperature commits to both', async () => {
    act(() => st().setSelection(boilers))
    const user = userEvent.setup()
    render(<Inspector />)
    const f = screen.getByLabelText('Supply temperature (F)') as HTMLInputElement
    expect(f.value).toBe('')
    await user.type(f, '150')
    await user.tab()
    expect(boilers.map((b) => params(b).supply_temp_f)).toEqual([150, 150])
  })

  it('Connectors group applies to all selected components in one undo step', async () => {
    const user = userEvent.setup()
    render(<Inspector />)
    const before = pastLen()
    await user.click(screen.getByLabelText('Switch in/out'))
    expect(coils.map((c) => layoutOf(comp(c)).switched)).toEqual([true, true, true])
    expect(pastLen()).toBe(before + 1)
    act(() => st().undo())
    expect(coils.map((c) => layoutOf(comp(c)).switched)).toEqual([false, false, false])
  })
})

describe('invalid drafts', () => {
  it('refuses an invalid value, shows the message, registers it and disables Calculate until fixed', async () => {
    const user = userEvent.setup()
    render(<Inspector />)
    const before = pastLen()
    await user.clear(dt())
    await user.type(dt(), '0')
    expect(screen.getByRole('alert').textContent).toBe('Must be greater than 0.')
    expect(coils.map((c) => params(c).dt_f)).toEqual([20, 20, 20])
    expect(coils.map((c) => params(c).dt_f)).not.toContain(0)
    expect(Object.keys(st().invalidFields).length).toBe(1)
    expect(Object.keys(st().invalidFields)[0]).toBe(`multi:${coils.join(',')}.dt_f`)
    expect(pastLen()).toBeGreaterThanOrEqual(before)
    await user.clear(dt())
    await user.type(dt(), '25')
    await user.tab()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(st().invalidFields).toEqual({})
    expect(coils.map((c) => params(c).dt_f)).toEqual([25, 25, 25])
  })

  it('an untouched or emptied mixed field is not invalid and commits nothing', async () => {
    const user = userEvent.setup()
    render(<Inspector />)
    const before = pastLen()
    expect(st().invalidFields).toEqual({})
    await user.click(load())
    await user.type(load(), ' ')
    expect(st().invalidFields).toEqual({})
    expect(screen.queryByRole('alert')).toBeNull()
    expect(pastLen()).toBe(before)
    expect(coils.map((c) => params(c).load_btu_hr)).toEqual([1000, 2000, 3000])
  })

  it('once equal, an empty field is invalid (single-object rule)', async () => {
    const user = userEvent.setup()
    render(<Inspector />)
    await user.clear(dt())
    expect(screen.getByRole('alert').textContent).toBe('Enter a number.')
    expect(Object.keys(st().invalidFields).length).toBe(1)
    expect(coils.map((c) => params(c).dt_f)).toEqual([20, 20, 20])
  })

  it('a pending error is dropped when the selection changes', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<Inspector />)
    await user.clear(dt())
    expect(Object.keys(st().invalidFields).length).toBe(1)
    act(() => st().setSelection([coils[0]]))
    rerender(<Inspector />)
    expect(st().invalidFields).toEqual({})
  })
})
