# OWNER GUIDE — P3.2-T4 Units: Inspector input and issue messages

## What changed and why
When the Units preference is SI, the Inspector now shows and accepts °C, kW and K. Whatever you type is converted to IP on the spot, so the drawing, the saved file, autosave, undo history and the request to the engine stay in IP and never change. Engine issue messages ("outlet would be 0.0 F…") are rewritten into SI for display (Issues panel, Inspector Issues list, node and pipe tooltips). With IP selected nothing looks or behaves differently.

## How to run it on the Mac
```
cd ui && npm ci && npm run dev
```
There is no Units dialog yet (that is P3.2-T3). In the browser console run:
`localStorage.setItem('fluid.preferences.v1', JSON.stringify({units:'si'})); location.reload()`
Back: same with `'ip'`.

## Manual checks
1. Open the AC5 example, select the boiler B1: field reads `Supply temperature (°C)` = `82.2222`. Type `80`, Save to file: B1 holds `176`.
2. Select coil C1: `Load (kW)` `17.5843`, `Design dT (K)` `11.1111`. Type `10` K: file holds `18`.
3. Type `130` as the boiler temperature: message `Must be between 0 and 121.1 °C.`, Calculate disabled.
4. Switch back to IP: the original values return and Calculate is enabled.
5. Calculate with a coil dT of 100 K: the issue text is in °C / K.

## Files to read, in order
1. `ui/src/inspector/validation.ts`: `validateField` takes a unit system, converts to IP then applies the old IP rules (with a 1e-9 snap at the limits); SI limit text derived from the IP limits.
2. `ui/src/results/issues.ts`: `useShownResult()` returns the store result in IP, a copy with SI messages otherwise; `useObjectResult` uses it.
3. `ui/src/inspector/Inspector.tsx`: `NumberField` draft/commit in the chosen units, labels from `UNIT_LABEL`, `Details` keyed on units.
4. `ui/src/inspector/SameTypeView.tsx`: same for multi-edit.
5. `ui/src/results/IssuesPanel.tsx`, `ui/src/canvas/PipeLayer.tsx`: one-line switch to `useShownResult()`.
6. `ui/src/inspector/units.test.tsx`, `ui/src/results/messagesInUnits.test.tsx`: the new tests (21).

## Known limits
- The setting is only reachable through localStorage until P3.2-T3 lands the dialog.
- Result cards and pipe labels are not converted here (later card).
- Unit tests use a mocked `fetch`; the real engine and browser checks are for the tester.
- Validation 1700 tests, lint, typecheck and build pass locally.
