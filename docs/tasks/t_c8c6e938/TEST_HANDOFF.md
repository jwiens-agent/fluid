# TEST_HANDOFF — P3.2-T4 Units: Inspector input and issue messages

Branch `feat/p3-2-t4-units-inspector` (worktree branch `wt/t_c8c6e938`). Push fixes with `git push origin HEAD:feat/p3-2-t4-units-inspector`.
CI: `ci` and `portability (windows)` must be green on the final head; ignore `portability (macos)`.
Before PASS: `headRefOid` of the PR equals your local HEAD and CI finished green on that sha (quote the job conclusions).

## Setup
```
cd ui && npm ci
npm run lint && npm run typecheck && npm test && npm run build
```
Expected: lint and typecheck clean; **81 test files, 1700 tests pass** (1679 before + 14 in `inspector/units.test.tsx` + 7 in `results/messagesInUnits.test.tsx`); build succeeds.

## Run the app in SI (no dialog yet)
Start the engine and the UI as in README (`npm run dev` in `ui/`, engine on the proxy port). In the browser console:
```
localStorage.setItem('fluid.preferences.v1', JSON.stringify({units: 'si'})); location.reload()
```
Back to IP: `localStorage.setItem('fluid.preferences.v1', JSON.stringify({units: 'ip'})); location.reload()` (or `localStorage.removeItem('fluid.preferences.v1')`).
Use the AC5 example (`schema/examples/v2/valid/ac5-parallel-coils.json`, Drawing menu → open file): B1 boiler 180 F; C1 60000 BTU/hr, dT 20 F; C2 40000 BTU/hr, dT 15 F; C3 25000, dT 10.

## Test cases (SI selected unless stated)
| # | Do | Expected | AC |
|---|----|----------|----|
| 1 | Select B1 | Label `Supply temperature (°C)`, value `82.2222` | 1 |
| 2 | Replace the value with `80` | Drawing menu → Save to file: file has `"supply_temp_f": 176` for B1 | 1,4 |
| 3 | Select C1 | Labels `Load (kW)`, `Design dT (K)`; values `17.5843` and `11.1111` | 1 |
| 4 | Type `3` in Load, `10` in Design dT | Saved file: `load_btu_hr` ≈ 10236.4 (3 / 0.000293071…, see below), `dt_f` exactly `18` | 1,4 |
| 5 | Ctrl+Z after typing in one field | The whole typing session is undone in one step | 1 |
| 6 | Select C1 + C2 (Shift/marquee): the multi-edit view | Same SI labels; Load shows `mixed`; type `3` kW and `10` K → both coils store the same IP values as case 4 | 1 |
| 7 | B1 Supply: `0` and `121.1` | Accepted, no message. File: `32`, and `249.98` | 2 |
| 8 | B1 Supply: `-0.01`, `121.12`, `130` | Each shows `Must be between 0 and 121.1 °C.`; value not saved; Calculate disabled | 2 |
| 9 | C1 Load `0` kW; Design dT `0` K | `Must be greater than 0.` each; Calculate disabled | 2 |
| 10 | Letters in a field | `Enter a number.` | 2 |
| 11 | Leave an invalid draft (130) and switch to IP via localStorage + reload | Field shows `180`, no message, Calculate enabled | 3 |
| 12 | IP: B1 field `180`, C1 `60000`/`20`; labels `(F)`, `(BTU/hr)`; limit message `Must be between 32 and 250 F.` | Exactly as before this change | 2 |
| 13 | Open DevTools → Network. Press Calculate in IP, then in SI | The two `POST /api/v1/calculate` request bodies are identical text | 4 |
| 14 | Make an error that quotes values: C1 Design dT `100` K (stored 180 F) with B1 at 180 F | Calculate: Issues panel, node tooltip and pipe tooltip show SI text e.g. `with an inlet of 82.2 °C and a dT of 100.0 K the outlet would be -17.8 °C, outside the supported 0.0 to 121.1 °C range`; in IP the same issue reads `180.0 F … 180 F … 0.0 F … 32 to 250 F` | 5 |
| 15 | Switch back to IP | All values show the originals (`180`, `60000`, `20`); Save to file has the original numbers | 3 |

Hand-computed: 80 °C = 80×9/5+32 = 176 F. 10 K = 18 F (delta, no 32). 3 kW = 3 / 0.000293071… ≈ 10236.4 BTU/hr (1 BTU/hr = 1055.05585262/3 600 000 kW = 0.000293071 kW). 121.1 °C = 249.98 F. 180 F = 82.2222 °C. 60000 BTU/hr = 17.5843 kW. 20 F delta = 11.1111 K.

## Edge cases
- Select a coil, type an SI value, switch units: draft re-syncs, no history entry.
- Undo/redo in SI re-syncs the field to the SI text of the stored value.
- Switching units never changes the document or autosave (`fluid.drawing.v2`).

## Not covered by unit tests
The real-browser cases 13 and 14 (request capture, real engine error text).
