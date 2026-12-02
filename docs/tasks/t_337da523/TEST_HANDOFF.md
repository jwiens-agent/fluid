# TEST_HANDOFF: T12 UI-engine integration and results display

Card: t_337da523. Branch: `wt/t_337da523`. PLAN section 11, T12. Base: main at 8118aca.

## Counts at the final head (verify before you start)

| Suite | Expected |
|---|---|
| `cd ui && npm test` | **296 passed, 21 test files** (main had 252 in 18 files; T12 adds 44 tests in 3 files: `src/api/client.test.ts` 12, `src/results/format.test.ts` 7, `src/results/results.test.tsx` 25) |
| `cargo test --workspace` | **196 passed, 0 failed** (no Rust code changed) |
| `npm run lint`, `npm run typecheck`, `npm run build` | no errors |

If you add tests, update these counts in your own push.

## Setup (exactly as typed)

```bash
git fetch origin && git checkout wt/t_337da523
cd ui && npm ci
npm run lint && npm run typecheck && npm test && npm run build
cd .. && cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
```

## Run the real engine and the UI together

Two terminals, from the repo root:

```bash
# terminal 1: engine on http://127.0.0.1:8080
cargo run -p fluid-api

# terminal 2: UI on http://localhost:5173, proxying /api to the engine
cd ui && npm run dev
```

Check the wire: `curl http://localhost:5173/api/v1/health` returns `{"status":"ok","engine_version":"0.1.0","schema_version":1}`.

Sandbox note: Vite dev may answer `504 (Outdated Optimize Dep)` on the first page loads of a fresh Chromium and not recover. If so, run `npm run build && npm run preview -- --port 4173` instead of `npm run dev` (the preview server inherits the same `/api` proxy) and use http://localhost:4173. The developer ran the browser checks below that way; behaviour is identical. Playwright + Chromium must live in /tmp, never in the repo (`npm i playwright-core` in a /tmp directory; Chromium is under /opt/playwright in the sandbox).

## Draw the AC5 system (PLAN section 5)

Boiler 180 F, three heating coils in parallel, with a supply and a return junction. In the browser:

1. Click **Boiler**, **Coil**, **Coil**, **Coil**, **Junction**, **Junction** in the palette. Nodes appear near the viewport centre and nudge off each other. Drag them to a layout with plenty of room: boiler on the left, a junction (supply, S) to its right, three coils stacked on the right, a second junction (return, R) below.
2. Select the boiler. Leave **Supply temperature** at 180 (default).
3. Select each coil and set (Load BTU/hr, Design dT F): C1 = 60000, 20; C2 = 40000, 15; C3 = 25000, 10. Mode stays heating.
4. Draw pipes by dragging from an `out` handle (right side of a component) to an `in` handle (left side). A junction has one centred dot that serves as both ends:
   - Boiler `out` -> S
   - S -> C1 `in`, S -> C2 `in`, S -> C3 `in`
   - C1 `out` -> R, C2 `out` -> R, C3 `out` -> R
   - R -> Boiler `in`
5. Click **Calculate**.

Shortcut to the same drawing without dragging: in devtools, run
`localStorage.setItem('fluid.drawing.v1', <contents of schema/examples/valid/ac5-parallel-coils.json as a string>)` and reload. The app loads it as a saved drawing.

## Test cases

### TC1: Calculate shows results on every component and pipe (SPEC AC4)
- Do: the AC5 drawing above, click Calculate.
- Expect: the toolbar status reads `Calculated`. Under each component and junction a small block shows mass flow, GPM and temperatures; every pipe has a one-line label `<lb/hr> lb/hr · <gpm> GPM · <T> F`. Select a component and the Inspector shows a **Results** section. No red outline anywhere, no banner. The Issues tab says `No issues.`
- Covers: AC4.

### TC2: AC5 values to display precision (SPEC AC5, PLAN T12 criterion 2)
Compare with PLAN section 5. The engine is within 0.1% of the oracle, so a displayed value can differ from the oracle's rounded value in the last digit. Pass criterion: **within 0.5%** of the oracle (SPEC AC5); temperatures to 0.1 F.

| Object | lb/hr (oracle) | GPM | T in -> out |
|---|---|---|---|
| C1 | 2,995 (2994.925) | 6.16 (6.1630) | 180.0 -> 160.0 |
| C2 | 2,662 (2661.556) | 5.48 (5.4770) | 180.0 -> 165.0 |
| C3 | 2,495 (2494.621) | 5.13 (5.1334) | 180.0 -> 170.0 |
| Boiler | 8,151 (8151.102) | 16.77 (16.7734) | return 164.7 -> 180.0, load 125,000 BTU/hr (Inspector) |

Developer's real-engine run showed: Boiler `8,154 lb/hr`, `16.78 GPM`, `164.7 -> 180.0 F`; C1 `2,996`, `6.17`; C2 `2,662`, `5.48`; C3 `2,495`, `5.13`. That is 0.00% to 0.04% from the oracle. Report your own deviations.
- Also check: supply pipe labels `180.0 F`, return pipe label `164.7 F`; the boiler GPM is at supply temperature.
- Covers: AC5 in the UI.

### TC3: errors on exactly the offending objects (SPEC AC7)
Draw or load each case, click Calculate:
- **a. Unconnected coil port.** AC5 drawing plus a fourth coil with only its `in` connected. Expect: status `1 error — see the Issues tab`; only that coil has a red outline; hovering it shows `Coil C4: the \`out\` port has no pipe. Connect a pipe to it, or delete the component.` No numbers are shown anywhere (the engine returns none next to errors).
- **b. Parallel-boiler header.** Two boilers whose `out` ports both feed one junction, returns from one junction, with a coil on the header. Expect: red outlines on the source-branch pipes (flow_undetermined), message `Pipe P6: the flow here is not set by any coil ...`. Nodes are not outlined. (The developer's run had 4 red pipes and 4 issues.)
- **c. dT of 0.** The Inspector refuses to commit dT = 0 (T10): typing `0` into Design dT shows an inline message, the Calculate button is **disabled** (tooltip: fix the invalid fields), and the engine is never called. A dT-0 coil also cannot be loaded from localStorage (the T11 schema check rejects it). So the engine's `invalid_parameter` path is checked by the unit tests that use `schema/examples/results/invalid.result.json`, and on the engine side with `curl -s -X POST localhost:8080/api/v1/calculate -d @schema/examples/invalid/dt-zero.json` (status invalid, error on the coil with `object_id` set). Judge AC7's dT-0 case by this plus the unit test.
- For every case the message appears verbatim in three places: the tooltip on the object (hover; `title` attribute), the Inspector's **Issues** section when the object is selected, and the **Issues** tab. In the Issues tab, click an issue: the object is selected on the canvas (blue selection) and the Inspector tab shows it. System-level issues (no object) are listed first and are not clickable.
- Warnings: a heating coil fed only by a chiller gives an amber outline and a warning in the Issues tab, numbers still shown (status `Calculated, 1 warning`).
- Covers: AC7.

### TC4: engine not running (PLAN T12 criterion 4)
- Stop the engine (Ctrl-C in terminal 1). With the UI still running, click Calculate.
- Expect: a red banner next to the button reading exactly ``Engine not reachable — start it with `cargo run -p fluid-api` ``. Old results are cleared. The button is enabled again. Start the engine, click Calculate: the banner disappears and results show.

### TC5: editing clears every result (PLAN T12 criterion 5)
- After a calculation: change a parameter (Inspector), move a node, add or delete an object, rename, or connect a pipe. Expect: all result blocks, pipe labels and outlines disappear at once, the status text empties, and the Issues tab shows `No calculation yet. Press Calculate.`
- Selecting an object or clicking an issue must NOT clear results.
- Edit during a calculation is hard by hand; covered by a unit test (a result arriving after an edit is dropped).

### TC6: Calculate button states
- Disabled while any Inspector field is invalid, enabled again when fixed.
- Disabled with status `Calculating…` while the request is in flight.
- An empty drawing: Calculate is allowed and gives the system-level issue `empty_system` in the Issues tab (no outlines).

### TC7: grid geometry unchanged (T9)
- Result blocks sit below nodes, outside the 80x40 box. Add a node, drag it, check the JSON tab positions are multiples of 20, before and after a calculation.

## Edge cases and failure paths
- A pipe label can overlap neighbours on short pipes (it is one line of text). Spread the drawing out; a known limit, not a defect.
- 422/413 from the engine cannot be produced from the UI; the client tests cover them, and the UI shows the `schema_violation` as a system-level issue.
- A reply that is not a result (for example another server on port 8080) gives a generic `The engine sent an unexpected reply (HTTP n).` banner unless the status is 5xx (then the engine-not-reachable text).

## Full-suite commands and expected results

```bash
cd ui && npm test                 # 296 passed (21 files)
cd .. && cargo test --workspace   # 196 passed
```

Shared shell test changed: `ui/src/App.test.tsx` only for the placeholder text (`Issues panel placeholder (T12)` -> `No calculation yet. Press Calculate.`). No other assertion was touched.
