// V2.1.1-T5 (PLAN 70.2, acceptance criterion 3): "one copy". The shared component code reads the
// kind registry and never tests a type literal; only `kinds.ts` maps a type to connectors,
// layouts or fields. This is a source-text test: it reads the files, drops comments, and fails on
// any `'boiler'`, `'chiller'`, `'coil'` or `'room'` string literal left in them.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The shared files of 70.2, relative to `ui/src`. */
const SHARED = [
  'canvas/nodes/ComponentNode.tsx',
  'canvas/nodes/ConnectorMarkers.tsx',
  'inspector/ConnectorsGroup.tsx',
  'inspector/Inspector.tsx',
  'inspector/SameTypeView.tsx',
  'model/connectors.ts',
  'model/layout.ts',
  'model/selection.ts',
  'model/ops.ts',
  'canvas/Palette.tsx',
  'canvas/place/placeTool.ts',
  'canvas/place/GhostLayer.tsx',
]

/** The source with block comments, line comments and import lines removed. */
function code(file: string): string {
  return readFileSync(join(SRC, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(/\r?\n/)
    .map((l) => l.replace(/(^|[^:'"`])\/\/.*$/, '$1'))
    .join('\n')
}

const KIND_LITERAL = /(['"`])(boiler|chiller|coil|room)\1/g

describe('kinds.source: no type literal in the shared component code (70.2)', () => {
  it.each(SHARED)('%s has no kind literal', (file) => {
    const hits = [...code(file).matchAll(KIND_LITERAL)].map((m) => m[0])
    expect(hits).toEqual([])
  })

  it.each(SHARED)('%s has no kind-keyed switch or lookup table', (file) => {
    const text = code(file)
    // A `case 'x':` is caught by the literal test above; here the object-key form.
    expect(text).not.toMatch(/\b(boiler|chiller|coil|room)\s*:\s*['"`{[(]/)
    expect(text).not.toMatch(/\bRecord<\s*(CompType|ComponentType|KindId)\b/)
  })

  it('the file list is real: every shared file exists and is read', () => {
    for (const f of SHARED) expect(code(f).length).toBeGreaterThan(100)
  })

  it('the check can fail: a type test in a source would be caught', () => {
    expect([...`if (c.type === 'coil') {}`.matchAll(KIND_LITERAL)]).toHaveLength(1)
    expect([...`switch (c.type) { case "room": }`.matchAll(KIND_LITERAL)]).toHaveLength(1)
    expect([...`const x = 'coil_type' + coil`.matchAll(KIND_LITERAL)]).toHaveLength(0)
  })

  it('kinds.ts is the one place that holds the four entries', () => {
    const text = readFileSync(join(SRC, 'model/kinds.ts'), 'utf8')
    for (const id of ['boiler', 'chiller', 'coil', 'room']) expect(text).toContain(`id: '${id}'`)
  })
})
