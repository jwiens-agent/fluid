// Tester-added: run every shared schema example through the real load path.
import { readdirSync, readFileSync } from 'node:fs'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { serialize } from '../model/serialize'
import { useFluidStore } from '../store'
import { DrawingMenu } from './DrawingMenu'
import { STORAGE_KEY, usePersistence } from './persistence'

function Harness() {
  usePersistence()
  return <DrawingMenu />
}

const dir = (d: string) => `${process.cwd()}/../schema/examples/${d}`
const files = (d: string) => readdirSync(dir(d)).filter((f) => f.endsWith('.json')).sort()

beforeEach(() => {
  window.localStorage.clear()
  useFluidStore.getState().clearDrawing()
})

describe('every valid schema example loads from storage', () => {
  it.each(files('valid'))('%s round-trips with no notice and no rewrite', (f) => {
    const raw = readFileSync(`${dir('valid')}/${f}`, 'utf8')
    window.localStorage.setItem(STORAGE_KEY, raw)
    render(<Harness />)
    const { nodes, edges } = useFluidStore.getState()
    expect(nodes.length).toBeGreaterThan(0)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(raw)
    expect(serialize(nodes, edges)).toEqual(JSON.parse(raw))
  })
})

describe('every invalid schema example is treated as corrupted', () => {
  it.each(files('invalid'))('%s: empty drawing, notice, storage untouched', (f) => {
    const raw = readFileSync(`${dir('invalid')}/${f}`, 'utf8')
    window.localStorage.setItem(STORAGE_KEY, raw)
    render(<Harness />)
    expect(useFluidStore.getState().nodes).toEqual([])
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(raw)
  })
})
