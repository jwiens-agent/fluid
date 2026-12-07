# TEST_HANDOFF: P3.2-T7 Result values: card values, decimal places, SI results

Branch `feat/p3-2-t7-result-values` (PR: draft "P3.2-T7: Result values: card values, decimal places, SI results").
Units stay display-only: IP is stored, result data and the engine request are unchanged.

## Setup (exactly as typed)
```
cd ui
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```
Expected: lint and typecheck clean; `npm test` = 87 files, 1771 tests, all pass (new: `src/results/displayOptions.test.ts` `src/results/cardValues.test.tsx`); build succeeds.

Real browser run (repo root, two terminals):
```
cargo run -p fluid-api          # terminal 1, http://127.0.0.1:8080
cd ui && npm run dev            # terminal 2, http://localhost:5173
```

## Unit-test cases (AC1-AC3)
- `displayOptions.test.ts`: defaults equal today's output (`2,995 lb/hr`, `6.16 GPM`, `180.0 → 160.0 F`; junction `8,151 lb/hr`, `164.7 F`; pipe label `2,995 lb/hr · 6.16 GPM · 180.0 F`); all 8 checkbox combinations in order (junction has no flow line); all off gives `[]` / `''`; decimals standard/0/1/2/3 in IP and SI table; `resultRows` always has all rows (coil 5, pipe 3, junction 2).
- `cardValues.test.tsx` (AC5 + AC5_RESULT): Flow off removes every GPM; all off removes every `.node-result` and `text.pipe-label`; decimals 3 -> `2,994.925 lb/hr`; SI -> `kg/s`, `L/s`, `°C`; Inspector (`ObjectResults` for C1) shows all five rows in every case; `doc`, `history`, `result` keep references.

## Real-browser cases (AC5.5), Chromium with real fluid-api
Open the app, load/build the AC5 drawing (boiler + 3 coils, `schema/examples/v2/valid/ac5-parallel-coils.json` via Open), press Calculate. Preferences dialog (toolbar "Preferences").
1. Defaults: coil C1 card `2,995 lb/hr / 6.16 GPM / 180.0 → 160.0 F`, junction J2 `8,151 lb/hr / 164.7 F`, pipe labels `... · ... · 180.0 F`.
2. Untick each of Mass flow, Flow, Temperature in the dialog: that line disappears from every card and label; junction cards have no Flow line. Untick all three: no cards, no pipe labels (no empty boxes). Select coil C1: Inspector Results still shows 5 rows.
3. Decimal places 0 and 3 and Standard: cards, labels, Inspector rows use that many decimals (e.g. 3: `2,994.925 lb/hr`, `6.163 GPM`, `180.000 → 160.000 F`, Load `60,000.000 BTU/hr`). Input fields unchanged.
4. Units SI: cards/labels/Inspector show `kg/s`, `L/s`, `°C`, `kW`. Hand-check: C1 mass 2994.925 lb/hr x 0.45359237/3600 = 0.377 kg/s; flow 6.163 GPM x 3.785411784/60 = 0.389 L/s; temps (180-32)x5/9 = 82.2 °C, (160-32)x5/9 = 71.1 °C; load 60,000 BTU/hr x 1055.05585262/3,600,000 = 17.58 kW. Take screenshots of the same drawing in IP and SI.
5. Calculate again in SI: results equal the IP results converted by the factors (spot-check three values in `TEST_REPORT.md`). Switch back to IP: the original IP values return, the saved file is unchanged.
6. Reload the page: units, decimals and card values persist.

## Edge cases
- Show results off hides everything regardless of card values.
- Changing these settings does not make the drawing dirty, add an undo step or clear the result.
- A value that rounds to zero never shows `-0`.

## Full suite
`cd ui && npm test` -> 87 test files passed, 1771 tests passed. CI: `ci` and `portability (windows)` must be green on the exact head (macOS ignored).
