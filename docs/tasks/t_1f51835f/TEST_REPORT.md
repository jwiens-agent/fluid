# TEST_REPORT: P3.2-T7 Result values (card t_1f51835f, PR #62)

Tested developer commit 5f6fa79 in real Chromium (Playwright) with the real `fluid-api` (`target/debug/fluid-api`, :8080) and Vite dev UI (:5302), drawing `schema/examples/v2/valid/ac5-parallel-coils.json`, Calculate pressed (6 cards, 8 pipe labels). Settings were changed through the real Preferences dialog.

## Commands
```
cd ui && npm run lint && npx tsc -b && npm test && npm run build   # lint clean, tsc clean, 87 files / 1771 tests pass, build ok
cargo build -p fluid-api && ./target/debug/fluid-api
cd ui && npx vite --port 5302
NODE_PATH=/tmp/pw/node_modules node docs/tasks/t_1f51835f/tester/t7-browser.js   # all 12 steps + reload checks
node .../t7-edge.js ; node .../t7-undo.js
```
Evidence: `tester/t7-results.json` (every card, label and Inspector text per step), `tester/*.png`, `t7-edge.log`, `t7-undo.log`.

## Cases (all PASS)
| Case | Result |
|---|---|
| Defaults IP: C1 card `2,996 lb/hr / 6.17 GPM / 180.0 → 160.0 F`; junction `8,154 lb/hr / 164.7 F`; pipe label `8,154 lb/hr · 16.78 GPM · 180.0 F` (old format) | PASS |
| Untick Mass flow / Flow / Temperature: that part disappears from all cards and labels; junction cards never have Flow | PASS |
| Untick all three: 0 cards, 0 pipe labels (no empty boxes); Inspector C1 still shows all 5 rows | PASS |
| Decimals 0/1/2/3 in IP on cards, labels, Inspector (e.g. 3: `2,996.004 lb/hr`, `6.165 GPM`, `180.000 → 160.000 F`, Load `60,000.000 BTU/hr`); thousands separators kept | PASS |
| SI standard on cards, labels, Inspector: `0.377 kg/s / 0.389 L/s / 82.2 → 71.1 °C`, Load `17.58 kW` | PASS |
| SI + decimals 3 and 0 | PASS |
| Recalculate in SI: results equal; the engine request body still IP (`supply_temp_f":180`, `load_btu_hr":60000`, `dt_f":20`) | PASS |
| Back to IP: original IP text returns exactly | PASS |
| Reload: SI, decimals 3, card values persist (and Flow unticked persists) and cards follow after recalculation | PASS |
| Show results off hides everything though Flow/Temperature ticked | PASS |
| Settings change: no extra POST, results kept, no extra undo step (Ctrl+Z behaves the same with and without a settings change) | PASS |

## Hand-computed SI checks (C1, decimals 3)
- mass 2,996.004 lb/hr x 0.45359237 / 3600 = 0.37747 -> `0.377 kg/s` ✓
- flow 6.165 GPM x 0.0630902 = 0.38897 -> `0.389 L/s` ✓
- (180-32) x 5/9 = 82.222; (160-32) x 5/9 = 71.111 °C ✓
- load 60,000 x 0.000293071 = 17.584 kW ✓
- boiler 8,153.836 lb/hr -> 1.027 kg/s ✓; 16.779 GPM -> 1.059 L/s ✓; 164.694 F -> 73.719 °C ✓

## Uncovered criteria
None found (unit tests by developer, re-run: pass; browser cases above).

## Handoff notes
- The handoff's example numbers (`2,995 lb/hr`, `6.16 GPM`, `8,151`, `2,994.925`, `6.163`) differ slightly from the real engine output for this file (`2,996`, `6.17`, `8,154`, `2,996.004`, `6.165`); they match the unit-test fixture, not this drawing. Behaviour is correct; the doc is imprecise.
- Dark/light, zoom not re-tested (T5 scope).
