# TEST_REPORT — P3.2-T4 Units: Inspector input and issue messages

PR #59, branch `feat/p3-2-t4-units-inspector`. Developer head `bff7600`; tester adds only `ui/src/inspector/units.tester.test.tsx` and this report.

## Commands (in `ui/`)
```
npm run lint        -> clean
npm run typecheck   -> clean
npm test            -> 82 files, 1710 tests passed (1700 developer + 10 tester)
npm run build       -> built
```
Real engine: `FLUID_ADDR=127.0.0.1:8099 cargo run -p fluid-api`; POST of AC5 with C1 `dt_f` = 180 returned `temperature_out_of_range`:
`Coil C1: with an inlet of 180.0 F and a dT of 180 F the outlet would be 0.0 F, outside the supported 32 to 250 F range. Lower the dT or change the supply temperature.`
This real text is the fixture of the last tester test; its SI text is `... inlet of 82.2 °C and a dT of 100.0 K ... -17.8 °C ... 0.0 to 121.1 °C range ...`.

## Tester cases (`units.tester.test.tsx`) — all PASS
| Handoff case | Test | Result |
|---|---|---|
| 1, 2 | B1 label `Supply temperature (°C)`, `82.2222`; typing `80` saves `supply_temp_f` 176 (file text) | PASS |
| 3, 4 | C1 `17.5843` / `11.1111`; typing 10 K saves `dt_f` 18, 3 kW saves 10236.4 BTU/hr; C2, B1 unchanged in file | PASS |
| 6 | C1+C2 multi edit: `mixed` placeholders, both coils get 18 and 10236.4; two undos restore 20/15/40000; C3 untouched | PASS |
| 7, 8, 10 | 0 → 32, 121.1 → 249.98 accepted; -0.01, 121.12, 130 show `Must be between 0 and 121.1 °C.`, Calculate disabled, last valid value kept; `abc` → `Enter a number.` | PASS |
| 9 / validation | `validateField` SI/IP messages, 31.99/251 IP refusal, snap at 32, negative load, empty | PASS |
| 11 | invalid 130 draft, switch to IP: shows `180`, no alert, Calculate enabled, doc same reference | PASS |
| 12, 15 | IP labels `(BTU/hr)`, `(F)`, values 60000/20; file equals the opened drawing; IP→SI→IP leaves history length and file text unchanged | PASS |
| 13 | mocked fetch: IP vs SI request bodies identical text, also after an SI edit (176 in body) | PASS |
| 14 | real engine message: Issues panel, Inspector Issues, node `title` in SI; IP verbatim after switching; store result keeps the IP text | PASS |

Note on method: typing "130" key by key commits the valid prefix "13" °C (55.4 F) before the invalid "130". That is expected behaviour (each valid keystroke commits as in IP), so invalid cases use a single change event.

## Acceptance criteria coverage
1 Input: units.test.tsx + tester. 2 Limits: both. 3 Switching: both. 4 Round trip/request: both. 5 Messages: `messagesInUnits.test.tsx` (panel, Inspector, node title, pipe `<title>`, `useShownResult` reference identity) + tester real message. 6 No regressions: full suite 1710 pass, lint/typecheck/build OK; CI below. 7 Browser: not run in a real browser (no browser test run here); its content is covered by the jsdom tests with a mocked fetch and a real engine error text. Uncovered: none by automated tests; manual real-browser DevTools/HAR capture not performed.

## Handoff issues
None wrong. The handoff expected counts (81 files / 1700 tests) match.

## CI
See the final verdict on the card (recorded after the watch).
