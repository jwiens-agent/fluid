# Test handoff: P3.2-T1 Preferences store (t_e28bcdea)

Branch: `feat/p3-2-t1-prefs-store`. Files: `ui/src/prefs/prefs.ts`, `ui/src/prefs/prefs.test.ts` (plus these docs). No UI.

## Setup
```
cd ui
npm ci
```

## Full suite
```
cd ui && npm run lint && npm run typecheck && npm test && npm run build
```
Expected: lint and typecheck silent, 1568 tests pass (67 of them in `src/prefs/prefs.test.ts`), build succeeds.

## Cases (PLAN P3.2-T1 criteria)
You may add `ui/src/prefs/prefs.tester.test.ts` (PR #42 ruling). Clear localStorage in `beforeEach`.

1. **Defaults (crit 1).** `readPreferences(null)` deep-equals `DEFAULT_PREFERENCES`: resultTextPt 10, showResults true, cardValues all true, decimals 'standard', labelTextPt 8, showGrid true, defaultLayout `{sides:'left-right',switched:false}`, nudgeStep 5, confirmDeletes false, confirmDeleteOver 5, units 'ip'.
2. **Validation (crit 2).** For each field, stored value 7, 17, 9.5, `"10"`, wrong type or unknown enum gives that field's default and other valid fields are kept. `cardValues` `{massFlow:false, flow:"x", temperature:false}` gives `{false,true,false}`. Raw strings `{oops`, `null`, `[1,2]`, `42`, `"text"` give all defaults. Unknown keys ignored and dropped on next write.
3. **Persistence (crit 3).** `setPref('resultTextPt',14)` writes the full object (keys in interface order) under `fluid.preferences.v1`; `vi.resetModules()` + re-import shows 14. `setPref('resultTextPt',99)` changes nothing and does not call `setItem`. `getItem` throwing: defaults. `setItem` throwing: state still updates, no exception.
4. **Reset (crit 4).** After several changes plus theme 'dark', `resetPreferences()` gives all defaults in state and storage, and `useTheme` preference 'system'.
5. **CSS (crit 5).** `bindPrefsCss(el)`: `--result-font: 10pt`, `--label-font: 8pt`; after `setPref('resultTextPt',14)` and `setPref('labelTextPt',12)` they read 14pt / 12pt; after the returned unsubscribe, further changes do not alter `el`.
6. **Isolation (crit 6).** After a `setPref` sequence and a reset, `useFluidStore.getState()` `doc`, `revision`, `history` are the same references and `localStorage['fluid.drawing.v2']` is null.

## Edge cases
- Valid range ends (8, 16, 2, 10, 50) accepted; NaN, 9.5 rejected.
- `decimals` 0 is valid (falsy but allowed); 4 and `'2'` are not.
- A returned preferences object is fresh: mutating it does not alter `DEFAULT_PREFERENCES`.

## CI
`ci` and `portability (windows)` must be green on the exact head; ignore `portability (macos)` (owner decision).
