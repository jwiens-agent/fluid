# P3-T10 round 1: tester re-walk of OWNER_GUIDE sections 15.1, 15.3, 15.4 (PR #50)

Tested head: `44948b3` (developer round 1), fresh clone of `docs/p3-t10-owner-guide`,
headless Chromium (Playwright 1.65.3), Vite dev server from the clone, real Rust engine on :8080.
Only the guide's own clicks on the canvas were made (no hidden clear-selection clicks or Escapes
except the "Press Esc" the text names). Script: `walkthrough_r1.py`; raw results: `results_r1.json`;
screenshots: `shots_r1/`.

## Result: 35 of 35 checks pass

Command: `REPO=<clone> URL=http://127.0.0.1:5199/ python3 walkthrough_r1.py` (exit 0)

| Guide step | Result |
|---|---|
| 15.1 setup: Open file ac5-bent.json, replace prompt accepted | PASS |
| 15.1.1 click a vertical segment: thick halo, thin halo on pipe, pipe in Inspector | PASS |
| 15.1.2 Ctrl+click vertical segment of another pipe, Ctrl+click coil: `3 objects selected`, 2 halos | PASS |
| 15.1.3 press coil, drag right: all three move, highlights stay, pipes stay orthogonal (P1, P2, P5 changed) | PASS |
| 15.1.4 one Ctrl+Z (no extra click): drawing exactly as before | PASS |
| 15.1.5 reselect the same three per steps 1 and 2 (after undo the selection was only the coil), click coil without moving: only coil selected | PASS |
| 15.3 setup: boiler, coil 23 squares right and 9 rows lower, Pipe tool, out then in: L of two sections (3 route points), Esc | PASS |
| 15.3.1 select boiler, Same side: notice exactly `Connector layout changed: 1 pipe section removed.`, boiler-to-bend section gone, open end with a red circle at the bend (screenshot `shots_r1/15_3_step1.png`) | PASS |
| 15.3.2 Ctrl+Z straight after the Same side click (focus on the radio button): layout and pipe restored together | PASS |
| 15.3.3 boiler still selected after undo; tick Switch: triangles swap, pipe attached, no notice | PASS |
| 15.3.4 select the pipe: Ends row `B1 in <-> C1 in` (other port of boiler) | PASS |
| 15.4.1 three coils, different Load, same dT, box-select: `3 coils selected`, dT 20, Load empty with `mixed` | PASS |
| 15.4.2 type 15: all three change; click empty canvas, Ctrl+Z, box-select again: all three 20 | PASS |
| 15.4.3 `0`: red message `Must be greater than 0.`, Calculate disabled; `25`: message gone | PASS |
| 15.4.4 Switch applies to all three; click empty canvas, Ctrl+Z: all three back in one step | PASS |
| 15.4.5 boiler + pipe + coil: boiler and coil Ctrl+click: `2 objects selected`, colour, Delete only | PASS |
| 15.4.5 coil, Ctrl+click second coil and the pipe: count-only view (`3 objects selected`) | PASS |
| no page errors in any of the three walks | PASS |

## Docs check

`bash tests/portability/check_docs_vs_workflow.sh` on the clone: 25 PASS, 0 FAIL, exit 0.
(The check's `ci.yml unchanged vs main` step needs a local `main` ref; in a bare clone it
fails with `bad revision 'main'` until `git branch main origin/main` is run. This is a
clone-setup matter, not a defect in the branch.)

## Architect's required changes 1 to 5: text check

Each replacement was read in `docs/OWNER_GUIDE.md` at `44948b3` and matches the decision text
(15.3 L-shaped pipe, step 1 notice, "Select the boiler again if needed, then"; 15.4 steps 2, 4, 5;
15.1 accept prompt, vertical, left or right, step 5; section 16 P3-6 and P3-7 cells; section 16 notes).
`git diff 601d965..44948b3 --stat` touches only `docs/OWNER_GUIDE.md`.

## Observations (not failures)

- In 15.3 step 2 Ctrl+Z works right after the Same side click without clicking the canvas, because
  that control is a radio button. The guide's empty-spot click in 15.4 step 4 is needed only for the
  Switch checkbox (the `isEditableTarget` follow-up the architect assigned to the owner).
- 15.1 step 5: after the step 4 undo only the coil stays selected, as the guide's parenthesis says.

## CI

None by design: PR #50 changes only `docs/`, both workflows ignore it.
