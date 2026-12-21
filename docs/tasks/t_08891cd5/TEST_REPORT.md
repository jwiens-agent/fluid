# Test report: V2.1.1-T7 Results show the derived duty

Card t_08891cd5 · tested head 80ad3a06 · PR #107

## Verdict: FAIL (changes requested)

The Inspector part works. The PLAN V2.1.1-T7 **Build** item "Result cards show Duty: Cooling / Heating / None" is not built: the canvas result cards show no duty. In SPEC, "result cards" means the cards under components on the canvas (SPEC P3 "Result text", R16.3), separate from the Inspector's Results.

The handoff and card comment say this needs a plan change because existing tests fix the card lines. That is not the case. In a throwaway clone, a `Duty:` element added in `canvas/nodes/ComponentNode.tsx` as a sibling of `.node-result` (about 4 lines) left all 2983 existing tests passing unedited, typecheck clean, and made the canvas case below pass. `ComponentNode.tsx` is outside the 71.1 T7 list but not in T8's list, so it only needs flagging on the card.

## Failing case

RC-S canvas cards of C1, C2, R1, R2 and R3 show "Duty: Cooling": **fail** on 80ad3a06. Not committed, so CI reports on the rest of the head.

```
AssertionError: C1: expected 'coilAHU-1 CW coil7,932 lb/hr1,778 CFM…' to contain 'Duty: Cooling'
(same for C2, R1, R2, R3)
```

Test used (`ui/src/results/`):

```tsx
const doc = parseDrawing(read('valid/rc-s.json'))          // schema/examples/v4
st.resetDocument(doc.doc); st.setView('airside')
st.setResult(read('results/rc-s.result.json'))
render(<Canvas />); await screen.findByTestId('pipe-layer'); await act(async () => {})
for (const id of ['C1', 'C2', 'R1', 'R2', 'R3'])
  expect.soft(document.querySelector(`.react-flow__node[data-id="${id}"]`)?.textContent, id).toContain('Duty: Cooling')
```

The fix should cover rooms, Direct load coils and Air side coils, in both views where a card shows. Rooms reach `ComponentNode` as placement objects, so take the load from the drawing's room (`doc.rooms`).

## Live cases (headless Chromium, dev server and live API)

| # | Case | Result |
|---|---|---|
| 1 | rc-s C1, C2, R1, R2, R3: "Duty: Cooling" once | pass |
| 2 | ac5-parallel-coils C1-C3: Heating, Load positive | pass |
| 3 | ac5-two-rooms C2, C3: Cooling | pass |
| 4 | rc-r2 C1, R1: Heating; air 70.0 to 95.0 F | pass |
| 5 | rc-s, R2 User 600 CFM load 0: R2 None, C1 Cooling | pass |
| 6 | rc-s CH1, P1, D1: no duty | pass (DJ1 had no clickable point; covered by the developer's unit test) |
| 7 | rc-s canvas cards: no duty, as the handoff says | matches the handoff, but contradicts the PLAN Build item (above) |

The Duty line reads well under the Results heading.

## Automated tests added

`ui/src/results/duty.tester.test.tsx` with `duty.tester.fixtures.json` (live API results), 8 cases, all pass: cases 2, 4, 5; no `air_side` block; an edit clears the duty; duty is not a result row. Tolerance, ±0, SI and the zero-duty Air side coil are already covered by the developer's tests.

## Criteria coverage

| AC | Covered by | Result |
|---|---|---|
| 1 | `duty.test.ts`, `dutyDisplay.test.tsx`, live 1-3 | pass in the Inspector; fail on the canvas cards |
| 2 | `duty.test.ts`, `dutyDisplay.test.tsx` (made-up result) | pass in the Inspector |
| 3 | existing tests, unedited | pass |

No criterion lacks a test case.

## Commands and results

| Command | Result |
|---|---|
| `cd ui && npm test` (before tester tests) | 156 files, 2983 passed |
| `cd ui && npm test` (with tester tests) | 157 files, 2991 passed |
| `npm run lint`, `typecheck`, `build` | clean |
| `cargo test --workspace` | 673 passed, 0 failed |
| `git diff c92d139 --stat -- engine api schema` | empty |
| `git diff c92d139 --stat -- '*.test.ts' '*.test.tsx'` (80ad3a06) | only the two new developer files |

CI results are in the card's review comment (run on the head that contains this report).
