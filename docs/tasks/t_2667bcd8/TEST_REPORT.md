# V2.1.1-T10 Type dropdown: test report

Tester card `t_a44ce2d6`, developer head `62a17a991f4f0a596e61e692b24020e3dc20344a`, PR #110.

## Verdict: FAIL (one finding)

## Finding 1: a type change opens a connection on a point shared with a second connector

Breaks criterion 1 ("each pipe on a connector of the same grid point stays connected"),
R26.4 ("keeps each attached pipe or duct on its connector where the new type has the
matching connector") and L78. It happens in both views.

Steps (real browser, reproduced with a mouse drag):

1. Water view. A boiler B1 with a pipe P1 on B1.out.
2. Drag a second boiler B2 so that B2.in lands on B1.out (the boxes touch). P1 stays on
   B1.out (70.3 rule B, R30.5).
3. Select B1 and set Type to Chiller.

Expected: `P1.a = {CH1, out}`. Actual: P1 has no `a`; an open-end marker appears on CH1.out,
although CH1.out is on the same grid point. Undo restores the old document.
Airside, same cause: two touching rooms, duct D1 on R1.out, R1 to Coil gives D1 no `a`.

Likely cause (`ui/src/model/ops.ts`, `changeType`): `open()` removes every reference to the
old id before `connectByGeometry` runs. With two targets on the point, rule B needs the
stored reference to break the tie, so the end is left open. A possible fix is to rewrite
those references to the new id (same port) and let the geometric pass drop the ones that no
longer match. The delete cascade of the lens must still not remove any route.

Failing tests: `ui/src/model/changeType.tester.test.ts`, describe "a type change keeps a
connection on a point shared with a second connector (70.3 rule B)" (2 cases).

```
Water: boiler → chiller keeps P1 on the new id
AssertionError: expected undefined to deeply equal { id: 'CH1', port: 'out' }
Airside: room → coil keeps D1 on the new id
AssertionError: expected undefined to deeply equal { id: 'C1', port: 'out' }
```

## Automated cases added

| Case (file) | Result |
|---|---|
| 8 directed conversions, one each: new prefixed id, L86 defaults, name/colour/position, both routes kept on the new id, other view, one history step, no dangling pipe/duct reference, exact undo and redo (`model/changeType.tester.test.ts`) | 8 pass |
| Three rooms to coils and back; unplaced coils have no pipes after undo and redo | pass |
| Next free number; bystanders not renumbered | pass |
| Direct load coil in Water to boiler | pass |
| Shared connector point, Water | **FAIL** |
| Shared connector point, Airside | **FAIL** |
| Every placed type, single and multi, offers only current-view types (`inspector/typeField.tester.test.tsx`) | pass |
| Component plus pipe selected: no Type | pass |
| Invalid draft does not carry over to the new type | pass |
| Name typed just before the change is kept | pass |

## Real browser

Headless Chromium (Playwright outside the repo), own API on 127.0.0.1:18391 and Vite on
127.0.0.1:15391. Fixtures were loaded through **Open file**, components selected by clicking,
Type chosen in the Inspector, undo/redo by keyboard. State was read from the store.

- All 8 directed type changes in both views, with exact undo/redo: pass.
- Three boilers (Ctrl-click) to chillers in one step, exact undo/redo: pass.
- Boiler plus chiller selected: no Type: pass.
- Delete and undo while the Type dropdown has focus do nothing: pass.
- Shared connector point after a mouse drag: **FAIL** (finding 1).
- No page errors.

13 of 14 checks passed. macOS Safari and Windows desktop were not exercised.

## Criteria coverage

All of criteria 1 to 5 have at least one test case. Criterion 1 fails in the shared-point
case; 2, 3, 4 and 5 pass.

## Existing test edits (L87)

- `inspector/t11.tester.test.tsx`: only the Type row is removed from a clone before the HTML
  comparison (the test throws if the row is missing). The coil type assertion is unchanged.
  Not weaker.
- `coils/unplaced.tester.test.tsx`: title only. Not weaker.

## Commands and results

Run from `ui/`:

| Command | Result |
|---|---|
| `npm test --silent` (developer head) | 3078 passed, 165 files |
| `npm test --silent` (with tester tests) | **3093 passed, 2 failed**, 167 files |
| `npm run typecheck --silent` | pass |
| `npm run lint --silent` | pass |
| `npm run build --silent` | pass (existing >500 kB warning) |

The Rust suite was not run locally (no Rust change); CI covers it.

## Handoff notes

The handoff could be followed. Its oracles do not include a point shared by two connectors.

## CI

The result for the final head is recorded on the tester card. The two failing cases above are
expected to make the UI test step red.
