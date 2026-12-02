# TEST_HANDOFF: P2-T7 UI model: routing (move, nudge, segment drag)

Branch `wt/t_8dcfa156` (PR title "P2-T7: UI model: routing (move, nudge, segment drag)"). Files: `ui/src/model/routing.ts`, `ui/src/model/routing.test.ts` (plus these docs). Pure model, no UI yet.

## Setup
```
cd ui
npm ci
```

## Full suite
```
cd ui && npm run lint && npm run typecheck && npm test && npm run build
```
Expected: lint and typecheck clean, **785 tests pass** (678 before + 35 in `routing.test.ts` + 72 tester property tests in `routing.property.test.ts`), build succeeds. Run only the new file: `npx vitest run src/model/routing.test.ts` → 35 passed.

CI: `ci` and `portability (windows)` must be green on the final head. `portability (macos)` is ignored (owner decision).

## API
- `moveObjects(doc, selection: string[], delta: {x,y}) → SystemDescription` (PLAN 16.4)
- `dragSegment(doc, {pipeId, index}, offset) → SystemDescription` (PLAN 16.5)
Both return a new doc, never mutate; delta (0,0) / offset 0 / unknown pipe / bad index return the same doc object.

## Test cases (all in routing.test.ts) and acceptance criteria
Every output is checked by `invariant()`: orthogonal, non-zero segments (G1), alternating H/V (G2), ends at anchors (G3), integer and no -0, and `parseDrawing` (P2-T5 checkDrawing) ok with doc equal to the input (so already normalized).

| # | Case | Input | Expected | AC |
|---|---|---|---|---|
| 1 | positions | move ['C1','J1'] by (-3,2) on ac5-bent | C1 (19,13), J1 (10,12), C2 unchanged, input not mutated | 1 |
| 2 | single segment | small(): move B1 by (0,3) | P1 = defaultRoute((6,8),(10,5)) | 2 |
| 3 | end follow, horizontal first segment | ac5-bent: move B1 by (0,2) | P1 = (9,13)(10,13)(10,8)(13,8)(13,10); P8 = (13,20)(15,20)(15,22)(5,22)(5,13) | 2 |
| 4 | vertical first segment | move B1 by (2,0) | P8 = (13,20)(15,20)(15,22)(7,22)(7,11) | 2 |
| 5 | collapse | move B1 by (1,0) | P1 = (10,11)(10,8)(13,8)(13,10) | 2 |
| 6 | junction end | move J1 by (0,-2) | P2, P3 start at (13,8) | 2 |
| 7 | both ends move | move ['B1','J1'] by (1,1) | P1 translated by (1,1) | 2 |
| 8 | moving + open end | move J1 by (2,-1) in small() | P2 translated | 2 |
| 9 | selected open pipe | select P3 (open) and P1 (fixed end) | P3 translated; P1 unchanged | 2 |
| 10 | coincident ends | move B1 by (4,0) in small() | P1 = defaultRoute detour | 2 |
| 11 | nudge x100 | 100 mixed ±1 moves of B1,C2,J1,J2 (60 biased left/up, going negative) | each moves exactly by the sum; C1, C3 never move; invariant after each step | 4 |
| 12 | nudge junction alone | J1 by each of ±1 in x,y | J1 moves exactly one step each direction | 4 |
| 13 | nudge junctions + components | B1,J1,J2,C1 by each ±1 | B1 and J2 move exactly one step | 4 |
| 14 | segment interior (H) | drag P1 segment 2 by -2 | (9,11)(10,11)(10,6)(13,6)(13,10) | 3 |
| 15 | segment interior (V) | drag P1 segment 1 by +1 | (9,11)(11,11)(11,8)(13,8)(13,10) | 3 |
| 16 | jog at connector end | drag P1 segment 0 by +2 | (9,11)(9,13)(10,13)(10,8)(13,8)(13,10) | 3 |
| 17 | jog at junction b end | drag P1 segment 3 by +1 | ...(14,8)(14,10)(13,10) | 3 |
| 18 | both ends attached | small() P1 segment 0 by +2 | (6,5)(6,7)(10,7)(10,5) | 3 |
| 19 | open end | small() P2 segments 1 and 0; open-a variant | open end moves with segment; attached end gets jog | 3 |
| 20 | zero length / collinear | drag P1 segment 2 by +3 | (9,11)(13,11)(13,10) | 3 |
| 21 | a/b untouched | drag P5 segment 2 by 3 | a, b equal; other pipes deep-equal | 3 |
| 22 | no-ops | offset 0, unknown pipe, index 9, index -1 | same doc object | 3 |
| 23 | randomized | 500 seeded moves/drags over ac5-bent (chained) | invariant after every step; more than 100 of each kind | 1 |
Also: zero delta returns the same doc; unrelated pipes keep object identity.

## Edge cases for the tester to add
Property-style tests with your own seed: random moves, nudges, segment drags on other fixtures (`schema/examples/v2/valid/*`), junction-only and junction+component nudges, negative coordinates. Check `a`/`b` never change.

## Round 1 (R-VALID) additions
- `npx vitest run src/model/routing.test.ts -t boundary` → 9 passed. Each case pairs an in-range control (result !== input, parseDrawing ok, exact position) with a refusal (`result === doc`): junction at +x/+y/-x/-y limits; port anchor reaching 1,000,001 with centre in range; coincident-end `(999999,0)→(1000000,0)` left junction +1 refused, mirrored layout accepted; `dragSegment` `(0,1000000)→(2,1000000)` +1 refused / -1 accepted; two-end jog refused; mixed selection refused whole.
- `routing.property.test.ts` gains `boundary property` (2 tests per fixture, 8 fixtures): every step is `=== prev` or passes parseDrawing; input never mutated.
- Full suite: 785 passed. Refusal shape: return the input `doc` reference; no clamping.
