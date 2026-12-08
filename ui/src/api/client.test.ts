// T12 client tests with a mocked `fetch`: ok, invalid, 422, 413, network error.
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CalculationResult, SystemDescription } from '../model/schema'
import { calculate, CalculateError, CALCULATE_URL, ENGINE_UNREACHABLE_MESSAGE } from './client'

const DOC: SystemDescription = {
  version: 3,
  components: [],
  nodes: [],
  pipes: [],
  rooms: [],
  duct_nodes: [],
  ducts: [],
}

const ok: CalculationResult = {
  version: 3,
  status: 'ok',
  results: { P1: { kind: 'pipe', direction: 'a_to_b', mass_flow_lb_hr: 1, gpm: 2, temp_f: 3 } },
  errors: [],
  warnings: [],
}
const invalid: CalculationResult = {
  version: 3,
  status: 'invalid',
  results: {},
  errors: [
    { code: 'empty_system', message: 'The system has no components.', object_id: null, field: null, related_ids: [] },
  ],
  warnings: [],
}

function mockFetch(impl: () => Promise<Response>) {
  const f = vi.fn(impl)
  vi.stubGlobal('fetch', f)
  return f
}
const json = (body: unknown, status: number) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }))

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('calculate()', () => {
  it('POSTs the description as JSON to /api/v1/calculate', async () => {
    const f = mockFetch(() => json(ok, 200))
    await calculate(DOC)
    expect(f).toHaveBeenCalledTimes(1)
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/v1/calculate')
    expect(CALCULATE_URL).toBe('/api/v1/calculate')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body as string)).toEqual(DOC)
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json')
  })

  it('200 ok returns the result', async () => {
    mockFetch(() => json(ok, 200))
    await expect(calculate(DOC)).resolves.toEqual(ok)
  })

  it('200 invalid returns the result with its errors', async () => {
    mockFetch(() => json(invalid, 200))
    const r = await calculate(DOC)
    expect(r.status).toBe('invalid')
    expect(r.errors[0].code).toBe('empty_system')
  })

  it.each([422, 413])('%i returns the schema_violation result', async (status) => {
    const body: CalculationResult = {
      ...invalid,
      errors: [{ ...invalid.errors[0], code: 'schema_violation', message: 'bad body' }],
    }
    mockFetch(() => json(body, status))
    const r = await calculate(DOC)
    expect(r.errors).toHaveLength(1)
    expect(r.errors[0].code).toBe('schema_violation')
    expect(r.errors[0].object_id).toBeNull()
  })

  it('a network error is "engine not reachable"', async () => {
    mockFetch(() => Promise.reject(new TypeError('Failed to fetch')))
    const err = await calculate(DOC).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(CalculateError)
    expect((err as CalculateError).kind).toBe('unreachable')
    expect((err as CalculateError).message).toBe(ENGINE_UNREACHABLE_MESSAGE)
    expect(ENGINE_UNREACHABLE_MESSAGE).toBe('Engine not reachable — start it with `cargo run -p fluid-api`')
  })

  it.each([500, 502, 503, 504])('HTTP %i (the dev proxy with the engine down) is "engine not reachable"', async (status) => {
    mockFetch(() => Promise.resolve(new Response('', { status })))
    await expect(calculate(DOC)).rejects.toMatchObject({ kind: 'unreachable' })
  })

  it('an unexpected status is reported with the code', async () => {
    mockFetch(() => Promise.resolve(new Response('nope', { status: 404 })))
    await expect(calculate(DOC)).rejects.toMatchObject({
      kind: 'unexpected',
      message: expect.stringContaining('404'),
    })
  })

  it('a 200 whose body is not JSON or not a result is rejected, not displayed', async () => {
    mockFetch(() => Promise.resolve(new Response('<html>', { status: 200 })))
    await expect(calculate(DOC)).rejects.toMatchObject({ kind: 'unexpected' })
    mockFetch(() => json({ hello: 'world' }, 200))
    await expect(calculate(DOC)).rejects.toMatchObject({ kind: 'unexpected' })
  })
})
