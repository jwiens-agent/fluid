# TEST_HANDOFF: P3.2-T2 Units conversion module (t_e1f4c8cd)

Branch `feat/p3-2-t2-units` (from main, contains 63161e7). Pure module; no existing file changed.
New files: `ui/src/units/units.ts`, `ui/src/units/messages.ts`, `ui/src/units/units.test.ts`, `ui/src/units/messages.test.ts`.

## Setup
```
cd ui
npm ci
```

## Full suite
```
cd ui && npm run lint && npm run typecheck && npm test && npm run build
```
Expected: lint and typecheck clean; `npm test` = 1556 passed (1512 before + 44 new: 2 files in `src/units`); build succeeds.
Only the units tests: `npx vitest run src/units` -> 2 files, 44 tests.

## Test cases (PLAN P3.2-T2 criteria)
1. **Factors (AC1).** `fromIP('temp',32,'si')`=0, 212->100, 180->82.2222…, -40->-40; `fromIP('deltaT',18,'si')`=10; 10,000 BTU/hr -> 2.930710701722 kW; 3,600 lb/hr -> 0.45359237 kg/s; 60 GPM -> 3.785411784 L/s. Constants equal their defining expressions. In IP `fromIP`/`toIP` return the argument (`Object.is`, including -0 and NaN).
   Independent checks to write: 20 F dT = 11.1111 K; 60,000 BTU/hr = 17.5843 kW; 1 gpm = 0.0630902 L/s; 1 lb/hr = 0.000125998 kg/s.
2. **Round trip (AC2).** 1,000 seeded values per quantity, SI->IP->SI within 1e-12 relative (test timeout 30_000).
3. **Formatting (AC3).** IP + `'standard'` equals `formatMassFlow/formatGpm/formatTemp/formatLoad` for 0, -0, negatives, -0.04 (`0.0`), 1,234,567.891. SI standard decimals: temp 1, dT 1, load 2, mass 3, vol 3. Decimals 0-3 override in both systems. `formatQuantityUnit` appends the label (e.g. `82.2 °C`, `125,000 BTU/hr`).
4. **Input (AC4).** `inputText`: 180 F -> `82.2222`, 10,000 BTU/hr -> `2.9307`, dT 20 F -> `11.1111`, 212 F -> `100`; IP -> `String(v)`. `parseInput` returns null for `''`, `'  '`, `'abc'`, `'1e999'`; `80` °C -> 176, `10` K -> 18, `3` kW -> `3 / KW_PER_BTU_HR`.
5. **Messages (AC5).** Each row of PLAN 48.5 has one sample (13 cases). SI text expected exactly as in `messages.test.ts`; IP returns the same string (`toBe`). Message without quantities unchanged; ids (`B1`, `CH2`, `P10`) and percentages never converted.

## Edge cases to try
- `messageInUnits('x 5 F entered', 'si')` -> dT (K); `'dT of 20 F'`, `'dT is 20 F'` -> K; any other `F` -> °C.
- `(got N)` after a range -> °C, after BTU/hr -> kW, after the dT phrase -> K, each with the unit added.
- `5F` (no space), `P3 F`, `F2`, `12 %` stay untouched.
- Negative result, e.g. 0 F -> `-17.8 °C`.
- `formatNumber(NaN)` and `Infinity` -> `–`; `-0.001` at 1 decimal -> `0.0`.
- `inputText` of tiny values gives `0`, never `-0`.
