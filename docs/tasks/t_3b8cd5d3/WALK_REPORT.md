# V2.1.1-T14 walk report (tester, round 1)

Branch `feat/v2-1-1-t14` at `65df6c5` (application code equals main `e8344b2`).
Date 2026-12-24. Headless Chromium 1600 x 1000, real API (`cargo run -p fluid-api`)
and UI dev server, mouse and keyboard.

**Round 2 (commit `10b1c74`): PASS.** Both guide errors below are fixed; see
`TEST_REPORT.md`. The text below is the round 1 record.

**Verdict: changes requested.** The product passes every criterion walked. Two
sentences in the owner guide do not hold on main (below).

## Guide errors

1. **21.4 step 6.** "Try Switch in/out, then Vertical, then Same side with Top,
   Bottom, Left and Right. *Expected:* the triangles move each time." After
   **Same side**, **Top** is already selected, so clicking **Top** moves nothing.
   Steps: open `schema/examples/v4/valid/rc-r2.json`, Airside, click `R1`,
   Inspector, then click the controls in the written order.
   Screenshot `walk/guide-21-4-6-top.png`.
2. **21.5, last paragraph.** "To click a junction itself, click its edge." Only
   the **top** edge does that here. On the practice drawing of 21.3, a click on
   the left, right or bottom edge of `J1` selects a pipe (pipes `P1`, `P2`, `P3`
   leave on those three sides). Measured over the 20 x 20 px junction: the top 5
   rows select the junction, the middle and bottom edge select a pipe, apart from
   a few pixels at the two lower corners.

## Criteria

| Criterion | Result | Screenshot | What was checked |
|---|---|---|---|
| V2.1.1-1 | pass | `walk/v1.png` | New coil is Air side; Coils (1) then Coils (0); duct connects; Airside to Water too |
| V2.1.1-2 | pass | `walk/v2.png` | Direct load leaves Airside with an open duct end; one undo restores; set back by hand it waits in Coils (1) |
| V2.1.1-3 | pass | `walk/v3.png` | Built in the UI, equals the pinned result (below) |
| V2.1.1-4 | pass | `walk/v4.png` | Room layouts; two layouts of `C1` differ and survive Save, reload, Open |
| V2.1.1-5 | pass | `walk/v5.png` | Type changes keep connections under the new id; Room gives the water pipe an open end; one undo |
| V2.1.1-6 | pass | `walk/v6.png` | Segment drag and arrow key move the junction, pipes stay connected and square; one undo |
| V2.1.1-7 | pass | `walk/v7.png` | Click, window box and crossing box in Water and Airside |
| V2.1.1-8 | pass | `walk/v8.png` | Guide 21.6 A to D and Ctrl+X; placing rules as written; Airside notice |
| V2.1.1-9 | pass | `walk/v9.png` | v3 `rc-s` CH1 5,229 lb/hr, 10.44 GPM, 54.7 → 44.0 F; v2 AC5 B1 8,154 lb/hr, 16.78 GPM, 164.7 → 180.0 F |
| V2.1.1-11 | pass | `walk/v11.png` | Moving the boiler leaves the pipe and reports the open end; moving back connects; one undo per move |
| V2.1.1-12 | pass | `walk/v12.png` | No Mode field on coil, room, boiler, chiller; guide 21.7 all steps; CH1 Results without Duty |

PM decision on V2.1.1-3: accepted for this walk that `C2` and `C3` need a Coil
type change in Water (they are Direct load in `ac5-two-rooms`). The two-room Air
side coil `C1` needed no type change.

## V2.1.1-3 comparison with the pinned result

`node compare-pinned.mjs` on the file saved from the UI:
`PASS: 87 numbers equal the pinned result; largest relative difference 0`.

Displayed after Calculate, all equal to the pinned values as shown:

| View | Object | Mass flow | Flow | Temperatures | Duty |
|---|---|---|---|---|---|
| Airside | C1 | 7,932 lb/hr | 1,778 CFM | 73.9 → 55.0 F | Cooling |
| Airside | R1 | 4,994 lb/hr | 1,080 CFM | 55.0 → 75.0 F | Cooling |
| Airside | R2 | 2,938 lb/hr | 635 CFM | 55.0 → 72.0 F | Cooling |
| Water | CH1 | 8,491 lb/hr | 16.96 GPM | 55.9 → 44.0 F | none |
| Water | C1 | 3,334 lb/hr | 6.66 GPM | 44.0 → 54.8 F | Cooling |
| Water | C2 | 2,662 lb/hr | 5.32 GPM | 44.0 → 59.0 F | Cooling |
| Water | C3 | 2,495 lb/hr | 4.98 GPM | 44.0 → 54.0 F | Cooling |

## Card and Duty at zoom 0.5, 1 and 2

`zoom-check.mjs`, card of `C1` in `rc-s.json`: exit 0. Measurements in
`walk/zoom-check.json`, screenshots `walk/zoom-*.png`.

| Zoom | Card | Duty text height (px) | Centre offset (px) | Text overlap (px) |
|---|---|---|---|---|
| 1 | all four | 15 | 0 | 0 |
| 1 | Duty only | 15 | 0 | n/a |
| 0.5 | all four | 15 | 0 | 0 |
| 0.5 | Duty only | 15 | 0 | n/a |
| 2 | all four | 15 | 0 | 0 |
| 2 | Duty only | 15 | 0 | n/a |

At zoom 0.5 ducts, labels and neighbouring cards of `rc-s` run into each other.
The guide lists crowded drawings as a known limit (21.9).

## Other checks (all pass)

- Guide 19.16 parts A to E, 15.2 steps 4 and 5, 15.4 "Try it".
- `t_08891cd5` step 1 and `t_ba1e2d6e` steps 9 to 11 (tabs named, New drawing).
- Ctrl+Z right after Coil type does nothing; after a canvas click it undoes.
- Self-connected pipe message; wrong-sign error; room load 0 error.
- The `mode_conflict` text still mentions a mode (guide 21.9; PM knows).
- No "dimmed" Direct load coil, Mode field or "Direct load by default" left.

## Scripts

`browser/walk*.mjs` and `browser/lib.mjs` (copy next to `compare-pinned.mjs`,
run with `CHROME` set). Defaults: UI on port 15324, API on port 18324.
