// P3.2-T3 acceptance criterion 4: toolbar and dialog always agree (P3.2-4).
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'
import { EMPTY_DOC, useFluidStore } from '../store'
import { DEFAULT_PREFERENCES, usePrefs } from './prefs'
import { useTheme } from '../theme/theme'

const st = () => useFluidStore.getState()

function resetAll() {
  usePrefs.setState({ ...DEFAULT_PREFERENCES })
  useTheme.getState().setPreference('system')
  window.localStorage.clear()
}
beforeEach(() => {
  resetAll()
  st().resetDocument(EMPTY_DOC)
})
afterEach(resetAll)

const toolbar = () => within(screen.getByRole('banner'))
const toggle = () => toolbar().getByRole('button', { name: 'Show results' })

describe('toolbar Show results', () => {
  it('is an aria-pressed button, enabled with no result, and flips showResults', async () => {
    const user = userEvent.setup()
    render(<App />)
    expect(toggle()).toBeEnabled()
    expect(toggle()).toHaveAttribute('aria-pressed', 'true')
    await user.click(toggle())
    expect(toggle()).toHaveAttribute('aria-pressed', 'false')
    expect(usePrefs.getState().showResults).toBe(false)
    expect(st().result).toBeNull()
    expect(st().history.past).toHaveLength(0)
  })

  it('agrees with the dialog checkbox after a change on either side', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Preferences' }))
    const box = within(screen.getByRole('dialog')).getByLabelText('Show results')
    expect(box).toBeChecked()
    await user.click(box)
    expect(box).not.toBeChecked()
    expect(toggle()).toHaveAttribute('aria-pressed', 'false')
    // The toolbar is behind the backdrop for users, but the rule holds anyway.
    await user.click(toggle())
    expect(box).toBeChecked()
    expect(toggle()).toHaveAttribute('aria-pressed', 'true')
  })

  it('theme groups in the toolbar and the dialog show the same pressed option', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Preferences' }))
    const bar = within(toolbar().getByRole('group', { name: 'Theme' }))
    const dlg = within(within(screen.getByRole('dialog')).getByRole('group', { name: 'Theme' }))
    const pressed = (g: typeof bar) => g.getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent)
    expect(pressed(bar)).toEqual(['System'])
    expect(pressed(dlg)).toEqual(['System'])
    await user.click(dlg.getByRole('button', { name: 'Dark' }))
    expect(pressed(bar)).toEqual(['Dark'])
    expect(pressed(dlg)).toEqual(['Dark'])
    await user.click(bar.getByRole('button', { name: 'Light' }))
    expect(pressed(bar)).toEqual(['Light'])
    expect(pressed(dlg)).toEqual(['Light'])
  })

  it('keyboard shortcuts keep working after clicking the toolbar button', async () => {
    const user = userEvent.setup()
    render(<App />)
    act(() => {
      st().addObject('coil', { x: 0, y: 0 })
    })
    await user.click(toggle())
    await user.keyboard('{Control>}z{/Control}')
    expect(st().doc.components).toHaveLength(0)
  })
})
