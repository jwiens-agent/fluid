# V2.1.1-T14 tester handoff: the Phase 1.1 acceptance walk

Card `t_3b8cd5d3`, branch `feat/v2-1-1-t14`, base `e8344b2`. Documents only.

You do the walk and write the report. Work in a real browser with the real API.

- **Guide error** (a step is wrong or unclear): `kanban_request_changes`.
- **Product bug:** block this card with kind `needs_input` and exact steps. The
  developer cannot change code on this card.
- **PASS:** `kanban_complete`.

## 0. Round 2: what to retest

Only guide text changed since your round 1 report. No application code changed, so
the rest of the walk stands. Use the setup in section 1; the API is not needed.

| Guide text | Do this | Expected |
|---|---|---|
| 21.4 step 6 | Word for word on `rc-r2.json` | The triangles move on each of the 7 clicks. **Top** is already selected after **Same side**. The ducts do not move |
| End of 21.5, practice drawing | Click the top edge of `J1` | The Inspector says **Junction**, `J1` |
| End of 21.5, practice drawing | Click the centre, left, right and bottom of `J1` | Each selects a pipe |
| End of 21.5, the rule | Junction with pipes left, right and **top**; click the top, then the bottom edge | Top selects the pipe, bottom selects the junction |
| End of 21.5, the rule in Airside | The same with a **Duct junction** and three ducts | The same |
| 21.9, new limit | Junction with pipes on all four sides (then a duct junction with ducts): click the middle of each side, then draw a solid box from 1 square above left to 1 square below right | The clicks select pipes or ducts. The box selects only the junction |

With all four sides in use, only a gap of about 3 px at some corners of the dot still
selects the junction at zoom 1. That is why the guide gives the box instead.

## 1. Setup

```bash
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_3b8cd5d3
git branch --show-current     # feat/v2-1-1-t14
export REPO="$PWD"
export W="$HOME/scratch/t_3b8cd5d3-test"
mkdir -p "$W/tmp" "$W/pw" "$W/out"
export TMPDIR="$W/tmp" NODE_COMPILE_CACHE="$W/tmp/ncc"
(cd ui && npm ci)
```

Terminal 1, the API:

```bash
FLUID_ADDR=127.0.0.1:18314 cargo run -p fluid-api
```

Terminal 2, the UI:

```bash
cd ui
FLUID_API_URL=http://127.0.0.1:18314 npm run dev -- --host 127.0.0.1 --port 15314 --strictPort
```

Terminal 3, Playwright. `CHROME` is the newest installed headless shell, whatever
its revision:

```bash
export CHROME="$(find /opt/playwright -type f -name chrome-headless-shell | sort -V | tail -n 1)"
"$CHROME" --version
cd "$W/pw" && npm init -y >/dev/null && npm install playwright-core
cp "$REPO"/docs/tasks/t_3b8cd5d3/browser/*.mjs .
```

Use a window of at least 1600 x 1000. Accept the dialogs that replace or clear
the drawing. Stop both servers at the end.

## 2. The walk

Follow the steps in `docs/OWNER_GUIDE.md` **word for word**. Every *Expected* in a
step must hold. Take at least one screenshot per criterion that really shows it.

| Criterion | Do this | It passes when |
|---|---|---|
| V2.1.1-1 | Guide 21.2 steps 1 to 4, and 7 | New coil is Air side; **Coils (1)** then **Coils (0)**; the duct connects; the same from Airside to Water |
| V2.1.1-2 | Guide 21.2 steps 5, 6. Then set `C1` to Direct load and back to Air side | Direct load: not on the Airside canvas or in its tab, duct end open. Undo restores all. Set back by hand: `C1` waits in **Coils (1)** |
| V2.1.1-3 | Section 3 below | Every number equals the pinned result |
| V2.1.1-4 | Guide 21.4 steps 6, 7. Then **Save**, reload the page, **Open** the saved file | All room layouts work; the two layouts of `C1` differ and survive |
| V2.1.1-5 | Guide 21.3. In Airside also change a coil with a duct and a water pipe to **Room** | Connections follow to the new id; the water pipe gets an open end; one undo restores |
| V2.1.1-6 | Guide 21.5 steps 1, 2. Then select that piece and press an arrow key | Junction moves, pipes stay connected and square; one undo |
| V2.1.1-7 | Guide 21.5 steps 3 to 5, then the same in Airside with `rc-s.json` | Click selects; solid box takes only enclosed objects; dashed box takes what it touches |
| V2.1.1-8 | Guide 21.6 A to D. Repeat A with **Ctrl+X** | Results as in section 4 below; internal pipes connected; the notice appears |
| V2.1.1-9 | Guide 21.8. Also open `schema/examples/v2/valid/ac5-parallel-coils.json` and Calculate | `rc-s`: CH1 `5,229 lb/hr`, `10.44 GPM`, `54.7 → 44.0 F`. AC5: B1 `8,154 lb/hr`, `16.78 GPM`, `164.7 → 180.0 F` |
| V2.1.1-11 | Guide 21.4 steps 1 to 5. Also move the boiler away and Calculate, then move it back | Open end is reported in **Issues**; moving back connects; one undo per move |
| V2.1.1-12 | Guide 21.7, and section 5 below | No Mode field on any coil, room, boiler or chiller; Duty as described |

Plan criterion 1 (CH1 without Duty) is guide 21.7 step 7. V2.1.1-10 is the suite,
this walk, the guide and CI; see sections 6 and 7.

## 3. V2.1.1-3: build `ac5-two-rooms` in the UI

Use only the mouse and keyboard. Keep this order, because it sets the ids.
Positions are grid squares; any place on the grid works if the spacing is kept.

1. **New drawing**, **Water**. Place, in this order: Chiller (8, 8); Coil
   (22, 4), (22, 8), (22, 12); Junction (14, 8), (28, 8).
2. `C2`: Coil type **Direct load**, Load `40000`, Design dT `15`.
   `C3`: Coil type **Direct load**, Load `25000`, Design dT `10`.
3. `C1` stays Air side. Capacity `60000`, Water flow `12`, Air flow `2500`.
   Leave the rest at the defaults.
4. Pipes, in this order. "via" means click that empty grid point.

   | Pipe | From | Via | To |
   |---|---|---|---|
   | P1 | CH1 out | | J1 |
   | P2 | J1 | (14, 4) | C1 in |
   | P3 | J1 | | C2 in |
   | P4 | J1 | (14, 12) | C3 in |
   | P5 | C1 out | (28, 4) | J2 |
   | P6 | C2 out | | J2 |
   | P7 | C3 out | (28, 12) | J2 |
   | P8 | J2 | (32, 8), (32, 16), (4, 16), (4, 8) | CH1 in |

5. **Airside**. Drag `C1` from **Coils (1)** to (8, 8). Place Room (22, 4), Room
   (22, 12), Duct junction (14, 8), Duct junction (28, 8).
6. `R1`: Sensible load `24000`. `R2`: Room setpoint `72`. Leave the rest.
7. Ducts, in this order:

   | Duct | From | Via | To |
   |---|---|---|---|
   | D1 | C1 out | | DJ1 |
   | D2 | DJ1 | (14, 4) | R1 in |
   | D3 | DJ1 | (14, 12) | R2 in |
   | D4 | R1 out | (28, 4) | DJ2 |
   | D5 | R2 out | (28, 12) | DJ2 |
   | D6 | DJ2 | (32, 8), (32, 16), (4, 16), (4, 8) | C1 in |

8. **Calculate**. Expected cards:

   | View | Object | Mass flow | Flow | Temperatures | Duty |
   |---|---|---|---|---|---|
   | Airside | C1 | 7,932 lb/hr | 1,778 CFM | 73.9 → 55.0 F | Cooling |
   | Airside | R1 | 4,994 lb/hr | 1,080 CFM | 55.0 → 75.0 F | Cooling |
   | Airside | R2 | 2,938 lb/hr | 635 CFM | 55.0 → 72.0 F | Cooling |
   | Water | CH1 | 8,491 lb/hr | 16.96 GPM | 55.9 → 44.0 F | none |
   | Water | C1 | 3,334 lb/hr | 6.66 GPM | 44.0 → 54.8 F | Cooling |
   | Water | C2 | 2,662 lb/hr | 5.32 GPM | 44.0 → 59.0 F | Cooling |
   | Water | C3 | 2,495 lb/hr | 4.98 GPM | 44.0 → 54.0 F | Cooling |

9. **Save** the file and compare all numbers with
   `schema/examples/v4/results/ac5-two-rooms.result.json`:

   ```bash
   node compare-pinned.mjs http://127.0.0.1:18314 "$REPO" <saved file>
   ```

   Expected: a line that starts with `PASS:`, largest relative difference below 1e-6.
   Put both the script line and the displayed digits in the report.

**Wording note.** SPEC says "without changing any coil type", but the fixture has
`C2` and `C3` as Direct load (PLAN Q-V2.1.1-3), and new coils are Air side. So
step 2 is needed. The PM is told on the card; it is not a guide error.

## 4. V2.1.1-8: where pasted objects land

Read the positions in the **JSON** tab.

| Case | Expected |
|---|---|
| A: canvas objects | the group is centred on the pointer; the copied pipe joins the copies |
| A in Airside | one coil only; "2 copied objects don't belong in the Airside view and were not pasted." |
| B: one waiting coil | on the pointer |
| C: waiting coil and a boiler | boiler on the pointer, coil 6 squares right, same row |
| D: two waiting coils | first on the pointer, second 3 squares below |

## 5. V2.1.1-12 and R14: Duty at zoom 0.5, 1 and 2

```bash
node zoom-check.mjs http://127.0.0.1:15314/ "$REPO" "$W/out"
```

It opens `rc-s.json`, calculates, and measures the card of `C1` at the three zooms,
first with all four values and then with Duty alone. It writes screenshots and the
measurements to the output folder and exits 0 on a pass.

My run: text 15 px at each zoom, Duty centred to 0 px, overlap 0, Duty alone 15 px.
Look at the screenshots too, and copy them and the measurements into the report.

## 6. Edge cases and failure paths

| Check | Expected |
|---|---|
| Change Coil type with the mouse, press Ctrl+Z at once | Nothing happens. Click the canvas, press Ctrl+Z: undone |
| Draw a pipe whose ends are 4 squares apart, then move a boiler so both connectors land on them; Calculate | "Pipe P1: both of its ends are on `B1`. Connect the pipe to two different objects." |
| Guide 21.7 step 8 (wrong sign) | Error on `R1` that starts as quoted |
| Room load `0` in Calculated mode; Calculate | "Room R1: load must not be zero. ..." |
| Guide 19.16 E (heating coil from an old file) | The numbers in that section |
| `docs/tasks/t_08891cd5/OWNER_GUIDE.md` step 1 | CH1 is clicked in Water and has no Duty line |
| `docs/tasks/t_ba1e2d6e/OWNER_GUIDE.md` steps 9 to 11 | They name the tabs, and step 11 starts with New drawing |

Known, not a failure: the `mode_conflict` text still says "Change the coil's mode"
(guide 21.9). It is reported to the PM on the card.

## 7. Suite, documents and CI

```bash
cd "$REPO"
cargo test --workspace -q            # 673 passed, 0 failed
(cd ui && npm test --silent)         # 3266 passed, 174 files
bash tests/portability/check_docs_vs_workflow.sh   # exit 0
git diff --stat e8344b2              # only docs/OWNER_GUIDE.md and docs/tasks/**
grep -n -i "dimmed" docs/OWNER_GUIDE.md            # nothing about Direct load coils
```

`ci` and `portability (windows)` both ignore `docs/**` and `**/*.md`, so this pull
request should start no run. If one starts, it must be green on the exact head.

## 8. What to write

In `docs/tasks/t_3b8cd5d3/`: `TEST_REPORT.md` and the walk report, with one
screenshot per criterion, the V2.1.1-3 comparison to the displayed digits, and the
measurements at the three zooms. Do not commit `ui/.vitest/` or other run output.
