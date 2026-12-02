// T12 component tests: overlays rendered from the shared AC5 result fixture,
// issue outlines/tooltips, IssuesPanel, CalculateButton, Inspector results,
// edit-clears-results.
import { readFileSync } from 'node:fs'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useInternalNode, type EdgeProps } from '@xyflow/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Canvas } from '../canvas/Canvas'
import { PipeEdge } from '../canvas/edges/PipeEdge'
import { Inspector } from '../inspector/Inspector'
import type { CalculationResult } from '../model/schema'
import type { SystemDescription } from '../model/schemaV1'
import { useFluidStore } from '../store'
import { CalculateButton } from './CalculateButton'
import { IssuesPanel } from './IssuesPanel'

vi.mock('@xyflow/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@xyflow/react')>()
  return { ...actual, useInternalNode: vi.fn(actual.useInternalNode) }
})

const root = `${process.cwd()}/../schema/examples`
const read = <T,>(p: string) => JSON.parse(readFileSync(`${root}/${p}`, 'utf8')) as T
const AC5_DOC = read<SystemDescription>('valid/ac5-parallel-coils.json')
const AC5_RESULT = read<CalculationResult>('results/ac5.result.json')
const INVALID_RESULT = read<CalculationResult>('results/invalid.result.json')
const WARN_RESULT = read<CalculationResult>('results/ok-with-warnings.result.json')

const store = () => useFluidStore.getState()

beforeEach(() => {
  store().clearDrawing()
  store().setCalcState({ state: 'idle' })
})
afterEach(() => {
  vi.unstubAllGlobals()
})

function edgeProps(id: string): EdgeProps {
  return {
    id,
    source: 'a',
    target: 'b',
    sourceX: 80,
    sourceY: 20,
    targetX: 200,
    targetY: 100,
    sourcePosition: 'right',
    targetPosition: 'left',
  } as unknown as EdgeProps
}
function renderEdge(id: string) {
  vi.mocked(useInternalNode).mockImplementation(() => undefined)
  return render(
    <svg>
      <PipeEdge {...edgeProps(id)} />
    </svg>,
  )
}

describe('result overlays (AC5 fixture result)', () => {
  beforeEach(() => {
    store().loadDocument(AC5_DOC)
    store().setResult(AC5_RESULT)
  })

  it('every component and junction shows its formatted results', () => {
    render(<Canvas />)
    const b1 = within(screen.getByTestId('result-B1'))
    expect(b1.getByText('8,151 lb/hr')).toBeInTheDocument()
    expect(b1.getByText('16.77 GPM')).toBeInTheDocument()
    expect(b1.getByText('164.7 → 180.0 F')).toBeInTheDocument()

    const c1 = within(screen.getByTestId('result-C1'))
    expect(c1.getByText('2,995 lb/hr')).toBeInTheDocument()
    expect(c1.getByText('6.16 GPM')).toBeInTheDocument()
    expect(c1.getByText('180.0 → 160.0 F')).toBeInTheDocument()

    const c2 = within(screen.getByTestId('result-C2'))
    expect(c2.getByText('2,662 lb/hr')).toBeInTheDocument()
    expect(c2.getByText('5.48 GPM')).toBeInTheDocument()
    expect(c2.getByText('180.0 → 165.0 F')).toBeInTheDocument()

    const c3 = within(screen.getByTestId('result-C3'))
    expect(c3.getByText('2,495 lb/hr')).toBeInTheDocument()
    expect(c3.getByText('5.13 GPM')).toBeInTheDocument()
    expect(c3.getByText('180.0 → 170.0 F')).toBeInTheDocument()

    for (const j of AC5_DOC.nodes) expect(screen.getByTestId(`result-${j.id}`)).toBeInTheDocument()
    // one overlay per component and junction, nothing else
    expect(document.querySelectorAll('.node-result')).toHaveLength(
      AC5_DOC.components.length + AC5_DOC.nodes.length,
    )
  })

  it('the overlay is outside the node box (node markup keeps its two handles)', () => {
    render(<Canvas />)
    const node = screen.getByTestId('node-B1')
    expect(node.querySelectorAll('.react-flow__handle')).toHaveLength(2)
    expect(node.querySelector('.node-result')).toBeNull()
  })

  it('a pipe carries a label with lb/hr, GPM and temperature', () => {
    const { container } = renderEdge('P1')
    expect(container.querySelector('text')?.textContent).toBe('8,151 lb/hr · 16.77 GPM · 180.0 F')
  })

  it('every pipe of the AC5 result has a label', () => {
    for (const p of AC5_DOC.pipes) {
      const { container, unmount } = renderEdge(p.id)
      expect(container.querySelector('text')?.textContent).toMatch(/^[\d,]+ lb\/hr · \d[\d,]*\.\d\d GPM · \d+\.\d F$/)
      unmount()
    }
  })

  it('no results are drawn without a result', () => {
    store().setResult(null)
    render(<Canvas />)
    expect(document.querySelectorAll('.node-result')).toHaveLength(0)
    const { container } = renderEdge('P1')
    expect(container.querySelector('text')).toBeNull()
  })

  it('editing the drawing clears every displayed result', () => {
    render(<Canvas />)
    expect(document.querySelectorAll('.node-result').length).toBeGreaterThan(0)
    act(() => store().updateParameters('C1', { load_btu_hr: 70000 }))
    expect(store().result).toBeNull()
    expect(document.querySelectorAll('.node-result')).toHaveLength(0)
  })

  it('selecting does not clear results', () => {
    render(<Canvas />)
    act(() => store().select('C1'))
    expect(document.querySelectorAll('.node-result').length).toBeGreaterThan(0)
  })
})

describe('issue outlines and tooltips', () => {
  beforeEach(() => {
    store().loadDocument(AC5_DOC)
  })

  it('a node with an error gets a red outline and the message as tooltip, others do not', () => {
    store().setResult(INVALID_RESULT)
    render(<Canvas />)
    const c1 = screen.getByTestId('node-C1')
    expect(c1).toHaveClass('has-error')
    expect(c1).toHaveAttribute('title', 'Coil C1: design dT must be greater than 0 F (got 0).')
    expect(screen.getByTestId('node-C2')).toHaveClass('has-error')
    for (const id of ['B1', 'C3']) {
      expect(screen.getByTestId(`node-${id}`)).not.toHaveClass('has-error')
      expect(screen.getByTestId(`node-${id}`)).not.toHaveClass('has-warning')
    }
    // invalid result has no numbers
    expect(document.querySelectorAll('.node-result')).toHaveLength(0)
  })

  it('warnings give an amber outline; errors win over warnings', () => {
    store().setResult(WARN_RESULT)
    render(<Canvas />)
    expect(screen.getByTestId('node-C1')).toHaveClass('has-warning')
    expect(screen.getByTestId('node-C1')).not.toHaveClass('has-error')
    act(() =>
      store().setResult({
        ...WARN_RESULT,
        status: 'invalid',
        results: {},
        errors: INVALID_RESULT.errors.filter((e) => e.object_id === 'C1'),
      }),
    )
    expect(screen.getByTestId('node-C1')).toHaveClass('has-error')
    expect(screen.getByTestId('node-C1')).not.toHaveClass('has-warning')
  })

  it('a pipe with an error gets the red outline class and a tooltip', () => {
    store().setResult({
      ...INVALID_RESULT,
      errors: [
        {
          code: 'zero_flow',
          message: 'Pipe P3: no water flows through this pipe.',
          object_id: 'P3',
          field: null,
          related_ids: [],
        },
      ],
    })
    const { container } = renderEdge('P3')
    expect(container.querySelector('path.pipe-edge-path')).toHaveClass('has-error')
    expect(container.querySelector('title')?.textContent).toBe('Pipe P3: no water flows through this pipe.')
    const other = renderEdge('P1')
    expect(other.container.querySelector('path.pipe-edge-path')).not.toHaveClass('has-error')
  })
})

describe('Inspector results and issues', () => {
  it('shows the formatted results of the selected object', () => {
    store().loadDocument(AC5_DOC)
    store().setResult(AC5_RESULT)
    store().select('C1')
    render(<Inspector />)
    const res = within(screen.getByRole('region', { name: 'Results' }))
    expect(res.getByText('2,995 lb/hr')).toBeInTheDocument()
    expect(res.getByText('6.16 GPM')).toBeInTheDocument()
    expect(res.getByText('180.0 F')).toBeInTheDocument()
    expect(res.getByText('160.0 F')).toBeInTheDocument()
    expect(res.getByText('60,000 BTU/hr')).toBeInTheDocument()
  })

  it('shows the selected object\'s issues verbatim and nothing for other objects', () => {
    store().loadDocument(AC5_DOC)
    store().setResult(INVALID_RESULT)
    store().select('C1')
    const { unmount } = render(<Inspector />)
    expect(screen.queryByRole('region', { name: 'Results' })).not.toBeInTheDocument()
    expect(
      within(screen.getByRole('region', { name: 'Issues' })).getByText(
        'Coil C1: design dT must be greater than 0 F (got 0).',
      ),
    ).toBeInTheDocument()
    unmount()
    act(() => store().select('B1'))
    render(<Inspector />)
    expect(screen.queryByRole('region', { name: 'Issues' })).not.toBeInTheDocument()
  })

  it('shows nothing extra before a calculation', () => {
    store().loadDocument(AC5_DOC)
    store().select('C1')
    render(<Inspector />)
    expect(screen.queryByRole('region', { name: 'Results' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Issues' })).not.toBeInTheDocument()
  })
})

describe('IssuesPanel', () => {
  it('says so before any calculation and when there are no issues', () => {
    const { unmount } = render(<IssuesPanel />)
    expect(screen.getByText('No calculation yet. Press Calculate.')).toBeInTheDocument()
    unmount()
    store().setResult(AC5_RESULT)
    render(<IssuesPanel />)
    expect(screen.getByText('No issues.')).toBeInTheDocument()
  })

  it('lists system-level issues first, then errors, then warnings, messages verbatim', () => {
    store().loadDocument(AC5_DOC)
    store().setResult({
      version: 2,
      status: 'invalid',
      results: {},
      errors: [
        ...INVALID_RESULT.errors,
        { code: 'not_converged', message: 'The solver did not converge.', object_id: null, field: null, related_ids: [] },
      ],
      warnings: WARN_RESULT.warnings,
    })
    render(<IssuesPanel />)
    const items = screen.getAllByRole('listitem')
    expect(items).toHaveLength(5)
    expect(items[0]).toHaveTextContent('The solver did not converge.')
    expect(items[1]).toHaveTextContent('Coil C1: design dT must be greater than 0 F (got 0).')
    expect(items[2]).toHaveTextContent('Coil C2: the out port has no pipe. Connect a pipe to it or delete the coil.')
    expect(items[3].dataset.severity).toBe('warning')
    expect(items[1].dataset.severity).toBe('error')
  })

  it('clicking an issue selects its object; system-level issues are not clickable', async () => {
    const user = userEvent.setup()
    store().loadDocument(AC5_DOC)
    store().setResult({
      ...INVALID_RESULT,
      errors: [
        ...INVALID_RESULT.errors,
        { code: 'not_converged', message: 'The solver did not converge.', object_id: null, field: null, related_ids: [] },
      ],
    })
    render(<IssuesPanel />)
    expect(screen.getAllByRole('button')).toHaveLength(2)
    await user.click(screen.getByRole('button', { name: /design dT must be greater/ }))
    expect(store().selectedId).toBe('C1')
    await user.click(screen.getByRole('button', { name: /the out port has no pipe/ }))
    expect(store().selectedId).toBe('C2')
    expect(store().nodes.find((n) => n.id === 'C2')?.selected).toBe(true)
  })

  it('clicking an issue keeps the result (selection is not an edit)', async () => {
    const user = userEvent.setup()
    store().loadDocument(AC5_DOC)
    store().setResult(INVALID_RESULT)
    render(<IssuesPanel />)
    await user.click(screen.getAllByRole('button')[0])
    expect(store().result).toBe(INVALID_RESULT)
  })
})

describe('CalculateButton', () => {
  const okFetch = (body: unknown, status = 200) =>
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status }))))

  it('is disabled while invalidFields is non-empty and enabled again when cleared', () => {
    render(<CalculateButton />)
    expect(screen.getByRole('button', { name: 'Calculate' })).toBeEnabled()
    act(() => store().setFieldValidity('C1.dt_f', 'Must be greater than 0'))
    expect(screen.getByRole('button', { name: 'Calculate' })).toBeDisabled()
    act(() => store().setFieldValidity('C1.dt_f', null))
    expect(screen.getByRole('button', { name: 'Calculate' })).toBeEnabled()
  })

  it('is disabled while a calculation is running', () => {
    render(<CalculateButton />)
    act(() => store().setCalcState({ state: 'running' }))
    expect(screen.getByRole('button', { name: 'Calculate' })).toBeDisabled()
    expect(screen.getByRole('status')).toHaveTextContent('Calculating…')
  })

  it('sends serialize() of the drawing and stores the result', async () => {
    const user = userEvent.setup()
    store().loadDocument(AC5_DOC)
    okFetch(AC5_RESULT)
    render(<CalculateButton />)
    await user.click(screen.getByRole('button', { name: 'Calculate' }))
    await waitFor(() => expect(store().result).toEqual(AC5_RESULT))
    const f = vi.mocked(fetch)
    expect(f).toHaveBeenCalledTimes(1)
    const sent = JSON.parse((f.mock.calls[0][1] as RequestInit).body as string) as SystemDescription
    expect(sent.components.map((c) => c.id).sort()).toEqual(['B1', 'C1', 'C2', 'C3'])
    expect(sent.pipes).toHaveLength(AC5_DOC.pipes.length)
    expect(store().calc.state).toBe('idle')
    expect(screen.getByRole('status')).toHaveTextContent('Calculated')
    expect(screen.getByRole('button', { name: 'Calculate' })).toBeEnabled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('an invalid result is stored and summarised, with no banner', async () => {
    const user = userEvent.setup()
    store().loadDocument(AC5_DOC)
    okFetch(INVALID_RESULT)
    render(<CalculateButton />)
    await user.click(screen.getByRole('button', { name: 'Calculate' }))
    await waitFor(() => expect(store().result?.status).toBe('invalid'))
    expect(screen.getByRole('status')).toHaveTextContent('2 errors — see the Issues tab')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('a 422 shows its schema_violation as a system-level issue', async () => {
    const user = userEvent.setup()
    store().loadDocument(AC5_DOC)
    okFetch(
      {
        version: 1,
        status: 'invalid',
        results: {},
        errors: [{ code: 'schema_violation', message: 'Not valid at `components[1]`.', object_id: null, field: null, related_ids: [] }],
        warnings: [],
      },
      422,
    )
    render(
      <>
        <CalculateButton />
        <IssuesPanel />
      </>,
    )
    await user.click(screen.getByRole('button', { name: 'Calculate' }))
    expect(await screen.findByText('Not valid at `components[1]`.')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows the engine-not-reachable banner when fetch fails, and clears it on success', async () => {
    const user = userEvent.setup()
    store().loadDocument(AC5_DOC)
    store().setResult(AC5_RESULT)
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))))
    render(<CalculateButton />)
    await user.click(screen.getByRole('button', { name: 'Calculate' }))
    const banner = await screen.findByRole('alert')
    expect(banner).toHaveTextContent('Engine not reachable — start it with `cargo run -p fluid-api`')
    expect(store().calc.state).toBe('error')
    expect(store().result).toBeNull()
    expect(screen.getByRole('button', { name: 'Calculate' })).toBeEnabled()

    okFetch(AC5_RESULT)
    await user.click(screen.getByRole('button', { name: 'Calculate' }))
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(store().result).toEqual(AC5_RESULT)
  })

  it('the dev proxy answering 500 with the engine down shows the same banner', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('', { status: 500 }))))
    render(<CalculateButton />)
    await user.click(screen.getByRole('button', { name: 'Calculate' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Engine not reachable')
  })

  it('drops a result that arrives after the drawing was edited', async () => {
    const user = userEvent.setup()
    store().loadDocument(AC5_DOC)
    let release!: (r: Response) => void
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((res) => (release = res))))
    render(<CalculateButton />)
    await user.click(screen.getByRole('button', { name: 'Calculate' }))
    expect(store().calc.state).toBe('running')
    act(() => store().updateParameters('C1', { dt_f: 25 }))
    await act(async () => {
      release(new Response(JSON.stringify(AC5_RESULT), { status: 200 }))
    })
    await waitFor(() => expect(store().calc.state).toBe('idle'))
    expect(store().result).toBeNull()
  })
})
