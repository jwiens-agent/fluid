import { beforeEach, describe, expect, it } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Inspector } from './Inspector'
import { CalculateButton } from '../results/CalculateButton'
import { EMPTY_DOC, useFluidStore } from '../store'
import { SWATCHES } from '../theme/colors'

const st = () => useFluidStore.getState()
let a = ''
let b = ''

beforeEach(() => {
  st().resetDocument(EMPTY_DOC)
  a = st().addObject('coil', { x: 0, y: 0 })
  b = st().addObject('coil', { x: 10, y: 0 })
  st().setCoilType([a, b], 'direct_load') // V2.1.1-T1: a new coil is Air side (R25.1)
  st().setSelection([])
  st().resetDocument(st().doc)
})

describe('Inspector (tester): multi-select colours and drafts', () => {
  it('every one of the 8 swatches colours both selected objects with its fixed value', async () => {
    const user = userEvent.setup()
    act(() => st().setSelection([a, b]))
    render(<Inspector />)
    expect(screen.getByTestId('inspector-multi')).toHaveTextContent('2 coils selected')
    for (const sw of SWATCHES) {
      await user.click(screen.getByRole('button', { name: sw.name }))
      expect(st().doc.components.map((c) => c.color)).toEqual([sw.value, sw.value])
      expect(screen.getByRole('button', { name: sw.name })).toHaveAttribute('aria-pressed', 'true')
    }
    expect(st().history.past).toHaveLength(8)
  })

  it('Default on a multi-selection clears colour on all and is one undo step', async () => {
    const user = userEvent.setup()
    act(() => st().setColor([a, b], SWATCHES[2].value))
    act(() => st().setSelection([a, b]))
    render(<Inspector />)
    const past = st().history.past.length
    await user.click(screen.getByRole('button', { name: 'Default' }))
    expect(st().doc.components.every((c) => c.color === undefined)).toBe(true)
    expect(st().history.past).toHaveLength(past + 1)
    act(() => st().undo())
    expect(st().doc.components.map((c) => c.color)).toEqual([SWATCHES[2].value, SWATCHES[2].value])
  })

  it('an invalid draft disables the Calculate button; correcting or undoing re-enables it', async () => {
    const user = userEvent.setup()
    act(() => st().select(a))
    render(
      <>
        <CalculateButton />
        <Inspector />
      </>,
    )
    const calc = screen.getByRole('button', { name: /calculate/i })
    expect(calc).toBeEnabled()
    const before = JSON.stringify(st().doc)
    const field = screen.getByLabelText('Load (BTU/hr)')
    await user.clear(field)
    await user.type(field, '-5')
    expect(calc).toBeDisabled()
    expect(within(screen.getByRole('alert')).getByText('Must be greater than 0.')).toBeInTheDocument()
    expect(JSON.stringify(st().doc)).toBe(before)
    await user.clear(field)
    await user.type(field, '12000')
    await user.tab()
    expect(calc).toBeEnabled()
    expect(st().history.past).toHaveLength(1)
    // a new invalid draft, then undo of the committed edit resets it
    await user.clear(screen.getByLabelText('Load (BTU/hr)'))
    expect(calc).toBeDisabled()
    act(() => st().undo())
    expect(calc).toBeEnabled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
