import { readFileSync } from 'node:fs'
import Ajv2020 from 'ajv/dist/2020'
import { describe, expect, it } from 'vitest'

const schemaDir = `${process.cwd()}/../schema`
const resultSchema = JSON.parse(
  readFileSync(`${schemaDir}/calculation-result.v1.schema.json`, 'utf8'),
) as object
const validateResult = new Ajv2020({ strict: true, allErrors: true }).compile(resultSchema)

function issue(code: string) {
  return {
    code,
    message: 'A readable message.',
    object_id: null,
    field: null,
    related_ids: [],
  }
}

describe('result contract failure cases', () => {
  it('rejects incomplete result entries and malformed issue objects', () => {
    const ok = { version: 1, status: 'ok', results: {}, errors: [], warnings: [] }

    expect(
      validateResult({
        ...ok,
        results: { P1: { kind: 'pipe', mass_flow_lb_hr: 1, gpm: 1 } },
      }),
    ).toBe(false)

    expect(
      validateResult({
        ...ok,
        status: 'invalid',
        errors: [{ ...issue('schema_violation'), extra: 'not allowed' }],
      }),
    ).toBe(false)
  })
})
