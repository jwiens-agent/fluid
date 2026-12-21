# Test handoff: V2.1.1-T7 Results show the derived duty

Card t_08891cd5 · Branch `feat/v2-1-1-t7` · base main c92d139 · PLAN V2.1.1-T7, L82 · SPEC R31.4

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
| `cd ui && npm test` | 156 files, 2983 tests passed |
| `cd ui && npm run lint && npm run typecheck && npm run build` | no errors |
| `cargo test --workspace` | 673 passed, 0 failed |
| `cd ui && npx vitest run src/results/duty` | 2 files, 25 tests passed |

## Live cases (real browser)

Files are in `schema/examples/v4/valid/`. Open the file, press Calculate, click the object, and read the line under the **Results** heading in the Inspector.

| # | Input | Object | Expected | AC |
|---|---|---|---|---|
| 1 | `rc-s.json` | C1, C2, R1, R2, R3 | "Duty: Cooling", once each | 1 |
| 2 | `ac5-parallel-coils.json` | C1, C2, C3 | "Duty: Heating"; Load stays positive (C1: 60,000 BTU/hr) | 1 |
| 3 | `ac5-two-rooms.json` | C2, C3 | "Duty: Cooling" | 1 |
| 4 | `rc-r2.json` | C1, R1 | "Duty: Heating"; C1 air 70.0 F to 95.0 F | L82 |
| 5 | `rc-s.json` with R2 set to User airflow, 600 CFM, load 0 | R2, C1 | R2 "Duty: None"; C1 "Duty: Cooling" | L82 |
| 6 | `rc-s.json` | CH1, any pipe, duct or junction | no Duty line | 3 |
| 7 | `rc-s.json` | canvas cards, both views | same lines as on main, no duty | 3 |

I sent the documents of cases 1 to 5 to the live API: all five return `status: ok`, with the air temperatures the table relies on. I did not look at the page in a real browser, so please check that the line reads well in the Inspector.

## Acceptance criterion 2 (zero-duty Air side coil)

Covered by unit tests with a made-up result (RC-S, C1 leaving air = entering air): `duty.test.ts` and `dutyDisplay.test.tsx` expect None. I found no live drawing that shows it. `rc-r1.json` with R1 as User airflow, 1000 CFM, load 0 gives `status: invalid` with `zero_flow` on P1 and P2, so there are no results to show (risk 72.1-2, engine behaviour from T3).

## Edge cases

- Tolerance: an air temperature difference of 5e-10 F is None; 2e-9 F is Heating or Cooling (the engine's `ZERO_DUTY_TOL_F` is 1e-9).
- Loads 0 and -0 are None.
- An Air side coil whose result has no `air_side` block shows no Duty line and does not crash.
- Any edit clears the results, and the Duty line goes with them.
- SI units: the Duty line is unchanged.

## Criterion 3: nothing else changes

- `git diff c92d139 --stat -- '*.test.ts' '*.test.tsx'` lists only the two new files `duty.test.ts` and `dutyDisplay.test.tsx`.
- `git diff c92d139 --stat -- engine api schema` is empty.
- The duty is a separate line, not an `.object-results-row`, because `cardValues.test.tsx` fixes the exact rows of a coil. `airsideCards.test.tsx` fixes the canvas card lines, so the canvas cards are unchanged.
