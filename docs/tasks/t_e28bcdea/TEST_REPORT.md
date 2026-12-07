# Test report: P3.2-T1 Preferences store (t_e28bcdea)

Tester file: `ui/src/prefs/prefs.tester.test.ts` (44 tests, independent of the developer's file; each case loads a fresh module via `vi.resetModules()`).

| Case | Result |
|---|---|
| 1 Defaults (fresh load, `readPreferences(null)`) | pass |
| 2 Validation: corrupt raw strings (6), partial object, 24 per-field invalid values with other fields kept, range ends, per-sub-field `cardValues`, unknown keys dropped, `decimals` 0 | pass |
| 3 Persistence: reload shows stored value, key order, invalid `setPref` no write, throwing get/setItem | pass |
| 4 Reset: state, storage, theme -> 'system', reload | pass |
| 5 CSS binding: initial, update, unsubscribe | pass |
| 6 Isolation: `doc`, `revision`, `history` same refs, `fluid.drawing.v2` null, no other keys written | pass |

## Commands
- `cd ui && npx vitest run src/prefs`: 111 pass (67 developer + 44 tester)
- `npm run lint`, `npm run typecheck`: clean
- `npm test`: 1612 passed
- `npm run build`: succeeds

## Criteria coverage
All six PLAN P3.2-T1 criteria covered; none uncovered.

## Handoff notes
Handoff was accurate and followable. Test count 1568 + 44 tester = 1612 matches.

## CI
See the card summary for check results on the final head.
