// V2.1.1-3: calculates a drawing saved from the app and compares every number with the pinned engine result.
// Object ids must match the fixture (they do if you follow the build order in TEST_HANDOFF.md).
// Usage: node compare-pinned.mjs <api url> <repo root> <saved drawing.json>
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const [api, repo, file] = process.argv.slice(2)
const response = await fetch(`${api}/api/v1/calculate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: readFileSync(file) })
const got = await response.json()
assert.equal(response.status, 200, JSON.stringify(got))
const pinned = JSON.parse(readFileSync(`${repo}/schema/examples/v4/results/ac5-two-rooms.result.json`))
let count = 0
let worst = 0
const compare = (a, b, path) => {
  assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort(), `different entries at ${path}`)
  for (const key of Object.keys(b)) {
    if (typeof b[key] === 'number') {
      count += 1
      const error = Math.abs(a[key] - b[key]) / Math.max(1, Math.abs(b[key]))
      worst = Math.max(worst, error)
      assert(error < 1e-6, `${path}.${key}: got ${a[key]}, pinned ${b[key]}`)
    } else if (b[key] && typeof b[key] === 'object') compare(a[key], b[key], `${path}.${key}`)
  }
}
compare(got.results, pinned.results, 'results')
assert(count > 0)
console.log(`PASS: ${count} numbers equal the pinned result; largest relative difference ${worst}`)
