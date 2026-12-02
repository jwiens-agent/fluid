# T10 test handoff (card t_a69dc37e, branch wt/t_a69dc37e)

## Setup
```
cd ui
npm ci
npm run lint && npm run typecheck && npm test && npm run build
```
Expected: lint/typecheck clean, **252 tests pass in 18 files on the merged head (main + T10)**; T10 alone contributed 201 in 14 files (42 dev-new + 3 tester integration tests: validation 25, Inspector 14, JsonView 3), build succeeds.

## Automated cases
| Case | Input | Expected | AC |
|---|---|---|---|
| validation rule table | `validateField(field, text)` | load/dT: `0`, `-5`, ``, `abc`, `Infinity`, `NaN` rejected; supply temp 31.9 / 250.1 rejected, 32 / 250 accepted | AC2 |
| Inspector invalid | clear/type `0`, `-3`, `abc` in Load; `0`,`-2`,`x` in dT | inline `role=alert` message, `aria-invalid`, store params unchanged, `invalidFields["<id>.<field>"]` set | AC2 |
| Inspector fix | after clearing Load type `25000` | message gone, `invalidFields` `{}`, store load 25000 | AC2 |
| Supply temp | boiler, `300` then `200` | error "between 32 and 250 F", then committed 200 | AC2 |
| Name / mode | type name `AHU`; select `cooling` | committed to store | AC2 |
| Name length | paste 65 characters (also 65 emoji) into Name | input has `maxlength=64`; stored name has 64 code points; `serialize()` passes the v1 schema (ajv) | AC2 / schema contract |
| Empty selection | nothing selected | text "Select a component, junction or pipe to edit it." | hint |
| Stale entry | invalid field, then select another object | `invalidFields` becomes `{}` | AC2 |
| JsonView | store actions: add, edit params, connect, rename, delete | `<pre>` text equals `JSON.stringify(serialize(nodes,edges),null,2)` after each | AC3 |
| Copy | click Copy | clipboard receives that text; status "Copied" | AC3 |

## Manual (real browser, `cd ui && npm run dev`)
The canvas is T9 (not in this branch), so nodes cannot be created from the UI here. In the browser console you cannot reach the store directly; use the automated tests for AC2/AC3. If T9 has landed on main and is merged in: add a coil, click it, open Inspector, enter `0` in Load -> red message, value not saved; enter `15000` -> message clears; open JSON tab -> shows load 15000. Select nothing -> hint shown.

## Edge cases
- Whitespace-only input rejected; `1e3` accepted as 1000.
- Name cleared to empty removes `name` from the JSON.
- Pipes (edge ids) can be selected: id, name and Delete only.

## Note
`src/App.test.tsx` assertions changed only because the Inspector/JSON placeholder text was replaced.

- Round 1 CI note: `main` now has T11 persistence (App mount resets/loads the drawing), so `tester.integration.test.tsx` seeds its coil after render. After merging main (T9 canvas) the full suite is 252 tests in 18 files.
