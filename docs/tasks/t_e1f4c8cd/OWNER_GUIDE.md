# P3.2-T2: Units conversion module

Kanban card: t_e1f4c8cd

## What changed and why
Adds the pure conversion code behind the new IP/SI units preference (SPEC R18, PLAN section 48): converting a stored IP value to SI and back, formatting it, producing and parsing input-field text, and rewriting engine issue messages to SI. The module is not wired into the app yet (later cards P3.2-T4 and T7 do that), so nothing on screen or in the saved file/engine request changes. IP stays the stored system.

## How to run
```
cd ui
npm ci
npx vitest run src/units
```
Expected: 2 files, 44 tests passed. Full suite: `npm test` (1556 passed). `npm run lint`, `npm run typecheck`, `npm run build` are clean.

## Manual checks
There is no UI yet. In a scratch test or REPL you can check:
1. `fromIP('temp', 180, 'si')` -> 82.2222 (°C).
2. `formatQuantityUnit('load', 60000, 'si', 'standard')` -> `17.58 kW`.
3. `parseInput('temp', '80', 'si')` -> 176.
4. `messageInUnits('the 20 F entered', 'si')` -> `the 11.1 K entered`; in IP the same string comes back.

## Files to read, in order
1. `ui/src/units/units.ts`: constants, conversions, formatting, input text/parse.
2. `ui/src/units/messages.ts`: `messageInUnits`, regex rewrite of `N unit` tokens (ranges, dT detection, `(got N)`).
3. `ui/src/units/units.test.ts`: factors, seeded round trip, format.ts parity, input.
4. `ui/src/units/messages.test.ts`: one sample per engine message template.

## Known limits
- Message rewrite is lexical: only `number<space>unit` followed by space, `.`, `,`, `)` or end. Wordings the engine adds later are not converted until a test row is added.
- SI message numbers use standard decimals (mass flow 3 places), so very small flows may show as `0.000`.
- Not tested: use inside the app (wired in later cards).
