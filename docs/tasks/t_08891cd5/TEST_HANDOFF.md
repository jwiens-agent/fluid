# Test handoff: V2.1.1-T7 Results show the derived duty

Card t_08891cd5 · Branch `feat/v2-1-1-t7` · base main c92d139 · PLAN V2.1.1-T7, L82 · SPEC R31.4

Round 2: the duty now also shows on the canvas cards (tester finding 1). The PM granted `ui/src/canvas/nodes/ComponentNode.tsx` and `ui/src/canvas/canvas.css` beyond the 71.1 T7 file list.

## Setup

```
git fetch origin && git checkout feat/v2-1-1-t7
cd ui && npm ci && cd ..
```

For the live cases, start the API first, then the UI, each in its own terminal from the repo root:

```
cargo run -p fluid-api
cd ui && npm run dev
```

## Full suite

| Command | Expected |
|---|---|
| `cd ui && npm test` | 158 files, 3001 tests passed |
| `cd ui && npm run lint && npm run typecheck && npm run build` | no errors |
| `cargo test --workspace` | 673 passed, 0 failed |
| `cd ui && npx vitest run duty` | 4 files, 43 tests passed |

## Live cases (real browser)

Files are in `schema/examples/v4/valid/`. Open the file (accept the confirm dialog), press Calculate, click the object, and read the line under the **Results** heading in the Inspector.

| # | Input | Object | Expected | AC |
|---|---|---|---|---|
| 1 | `rc-s.json` | C1, C2, R1, R2, R3 | "Duty: Cooling", once each | 1 |
| 2 | `ac5-parallel-coils.json` | C1, C2, C3 | "Duty: Heating"; Load stays positive (C1: 60,000 BTU/hr) | 1 |
| 3 | `ac5-two-rooms.json` | C2, C3 | "Duty: Cooling" | 1 |
| 4 | `rc-r2.json` | C1, R1 | "Duty: Heating"; C1 air 70.0 F to 95.0 F | L82 |
| 5 | `rc-s.json` with R2 set to User airflow, 600 CFM, load 0 | R2, C1 | R2 "Duty: None"; C1 "Duty: Cooling" | L82 |
| 6 | `rc-s.json` | CH1, any pipe, duct or junction | no Duty line | 3 |
| 7 | `rc-s.json`, Airside view | canvas cards of C1, C2, R1, R2, R3 | "Duty: Cooling" as the last line; the other lines as on main; no duty on junctions or ducts | 1, 3 |
| 8 | `rc-s.json`, Water view | canvas cards | "Duty: Cooling" on C1 and C2; no duty on CH1 | 1, 3 |
| 9 | `ac5-parallel-coils.json`, Water view | canvas cards | "Duty: Heating" on C1, C2, C3; none on B1 | 1, 3 |
| 10 | `rc-r2.json`, Airside view | canvas cards of C1, R1 | "Duty: Heating" | L82 |
| 11 | `rc-s.json`, zoom 0.5, 1 and 2 | canvas cards | the duty stays 10 pt on screen and directly below the last card line, without covering it | R14 |
| 12 | `rc-s.json`, Show results off, then on | canvas cards | the duty goes and comes back with the cards | R14 |
| 13 | `rc-s.json`, Preferences: untick one card value, then all | canvas cards | one unticked: the duty moves up one line; all unticked: no card and no duty | R16.3 |
| 14 | `rc-s.json`, edit a load after Calculate | canvas cards | every card and duty disappears | 3 |

I sent the documents of cases 1 to 5 to the live API: all five return `status: ok`, with the air temperatures the table relies on. For round 2 I ran cases 7 to 12 in headless Chromium against the dev server and live API: all as expected. The duty text measured 13.32 px at zoom 0.5, 1 and 2 (10 pt is 13.33 px), centred under the card, with a 0.05 px gap below it and no overlap. Cases 13 and 14 are unit-tested only.

On crowded drawings the card, now one line taller, can run into a pipe, duct or component below it. Examples: a duct crosses R2's duty in `rc-s.json` at zoom 1, and C2 and C3 cover parts of the cards above them in `ac5-parallel-coils.json`. Moving cards is out of scope in SPEC Phase 3.1.

## Acceptance criterion 2 (zero-duty Air side coil)

Covered by unit tests with a made-up result (RC-S, C1 leaving air = entering air): `duty.test.ts` and `dutyDisplay.test.tsx` expect None. I found no live drawing that shows it. `rc-r1.json` with R1 as User airflow, 1000 CFM, load 0 gives `status: invalid` with `zero_flow` on P1 and P2, so there are no results to show (risk 72.1-2, engine behaviour from T3).

## Edge cases

- Tolerance: an air temperature difference of 5e-10 F is None; 2e-9 F is Heating or Cooling (the engine's `ZERO_DUTY_TOL_F` is 1e-9).
- Loads 0 and -0 are None.
- An Air side coil whose result has no `air_side` block shows no Duty line and does not crash.
- Any edit clears the results, and the Duty line goes with them.
- SI units: the Duty line is unchanged.

## Criterion 3: nothing else changes

- `git diff c92d139 --stat -- '*.test.ts' '*.test.tsx'` lists only new files: `duty.test.ts`, `dutyDisplay.test.tsx`, `duty.tester.test.tsx` and `canvas/nodes/dutyCard.test.tsx`.
- `git diff c92d139 --stat -- engine api schema` is empty.
- The duty is a separate line, not an `.object-results-row`, because `cardValues.test.tsx` fixes the exact rows of a coil. On the canvas it is a separate element (`.node-duty`) next to `.node-result`, because `airsideCards.test.tsx` and `cardValues.test.tsx` fix the exact lines of `.node-result`.

## Open question for the architect

SPEC R16.3 asks for one Preferences checkbox per value the cards can show. T7 does not mention one for Duty, so none was added (PM decision). Should Duty get its own checkbox? Today it shows whenever the card has at least one other line.
