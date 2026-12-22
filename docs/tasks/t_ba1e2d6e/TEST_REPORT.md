# Test report: V2.1.1-T8 Unplaced coils and the "Coils (n)" tab

Card t_ba1e2d6e, PR #108, developer head `76175a9`. Local verdict: **pass**. The CI verdict is read on the pushed head and recorded on the card.

## Results

| Cases | Where | Result |
|---|---|---|
| A1 tab, drag, Escape, drop outside, fields, Delete (18) | `ui/src/coils/coilsTab.test.tsx` | pass |
| A2 one-view placement, lens, type switches, undo (23) | `ui/src/model/placement.test.ts` | pass |
| A3 unplaced coils are calculated (2) | `ui/src/coils/unplacedCalc.test.tsx` | pass |
| T1 new ids do not collide with a waiting coil, both views (2) | `ui/src/coils/unplaced.tester.test.tsx` | pass |
| T2 Water edits leave an Airside-only coil unchanged | same | pass |
| T3 Airside-only coil is edited and deleted on the Airside canvas | same | pass |
| T4 cut with a canvas component and a tab coil selected cuts only the canvas one | same | pass |
| T5 a file with a pipe or duct on a coil not placed in that view opens with the end open | same | pass |
| T6 one-view coils round-trip through `parseDrawing` | same | pass |
| T7 owner's invariant over 40 seeded sequences (2400 steps) of place, switch, move, paste, delete, undo, redo | same | pass |
| T8 Delete on a tab row asks once with confirm-large-deletes on | same | pass |
| T9 drop on the palette or panel tab places nothing, nor does the next click | same | pass |
| T10 changing side tab or view during a drag cancels it | same | pass |
| T11 drop outside the drawing area is refused with the notice | same | pass |
| T12 type switches are one step each; the Airside count excludes Direct load | same | pass |
| Real Chromium, both views, against this branch's API (42 checks) | `browser/run.cjs` | 42 passed, 0 failed |

The manual cases M1 to M10 were not repeated by hand; the automated and browser cases cover their behaviour.

## Acceptance criteria

| Criterion | Covered by |
|---|---|
| 1 | A1, browser run |
| 2 | A2, T7, T12 |
| 3 | A1, T12 |
| 4 | A1, A2, T8 |
| 5 | A3 (mocked response) |

None uncovered.

## Commands and suite results

In `ui/`: `npm ci`, `npm run typecheck`, `npm run lint`, `npm run build`, `npx vitest run --silent=true`.

- Developer head: 157 files, 3003 tests passed.
- With the tester file: 158 files, 3016 tests passed; typecheck and lint clean.
- Combined tree (`76175a9` merged with main `0789025`, plus the tester file, in a scratch clone): typecheck, lint and build clean; 163 files, 3066 tests passed.

## Changes besides tests

`ui/.vitest/json/output.json`, a test-run artifact committed by the developer, is removed (PM note on the card). No application code changed.

## Handoff notes

- The API defaults to port 8080, which another card's `fluid-api` held during this run. My first server failed to bind, so the first browser run and the `curl` check reached that other API. A second browser run still went through my first Vite process, which had not stopped, so it reached that API too. The final browser run used a new Vite and this branch's API (`FLUID_ADDR=127.0.0.1:8181`, `FLUID_API_URL=http://127.0.0.1:8181`): 42 of 42. The handoff should say to check that both ports are free. The handoff's `curl` check was **not** repeated against this branch's API: the retry was stopped by a command deny rule. This branch changes nothing in `engine/` or `api/`.
- `npx vitest run --silent <file>` fails in this Vitest version; use `--silent=true`.
- Dragging a tab row with touch was not tested.
