// Every shared v2 schema example through the real load path.
import { readdirSync, readFileSync } from 'node:fs'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { EMPTY_DOC, useFluidStore } from '../store'
import { DrawingMenu } from './DrawingMenu'
import { STORAGE_KEY, usePersistence } from './persistence'

function Harness() {
  usePersistence()
  return <DrawingMenu />
}

const dir = (d: string) => `${process.cwd()}/../schema/examples/v2/${d}`
const files = (d: string) => readdirSync(dir(d)).filter((f) => f.endsWith('.json')).sort()

beforeEach(() => {
  window.localStorage.clear()
  useFluidStore.getState().resetDocument(EMPTY_DOC)
})

describe('every v2 valid and engine-invalid example loads from storage', () => {
  it.each([...files('valid').map((f) => ['valid', f]), ...files('engine-invalid').map((f) => ['engine-invalid', f])])(
    '%s/%s loads with no notice, no rewrite, and the same document',
    (d, f) => {
      const raw = readFileSync(`${dir(d)}/${f}`, 'utf8')
      window.localStorage.setItem(STORAGE_KEY, raw)
      render(<Harness />)
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      expect(window.localStorage.getItem(STORAGE_KEY)).toBe(raw)
      expect(useFluidStore.getState().doc).toEqual(JSON.parse(raw))
    },
  )
})

describe('every v2 schema-invalid example is treated as corrupted', () => {
  // These fail the v2 schema. `route-one-point` and `bad-color` fail it too.
  it.each(files('invalid'))('%s: empty drawing, notice, storage untouched', (f) => {
    const raw = readFileSync(`${dir('invalid')}/${f}`, 'utf8')
    window.localStorage.setItem(STORAGE_KEY, raw)
    render(<Harness />)
    expect(useFluidStore.getState().doc).toEqual(EMPTY_DOC)
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(raw)
  })
})
