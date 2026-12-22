# T10 tester handoff

Card: `t_2667bcd8` · branch: `feat/v2-1-1-t10` · base: `3aee0e1`

## Fix round 1 (card `t_660cbb61`): retest this first

Fixes Finding 1 of `TEST_REPORT.md`. The cause was confirmed: `changeType` cleared
the old references before the geometric pass, so 70.3 rule B had no stored
reference to break the tie on a shared point. Now, in the current view, each end on
a changed component gets the new id with the same port. It opens only if the new
type has no such port. References in the other view are still cleared, because the
component leaves that view. All of this happens before the lens runs, so its delete
cascade finds no old id. Only `ui/src/model/ops.ts` changed in production code.

From `ui/` (after Setup below):

```bash
npm test --silent -- src/model/changeType
```

Expected: **34 passed (3 files)**. `changeType.tester.test.ts` is unedited; its two
"shared with a second connector" cases now pass.

New file `ui/src/model/changeType.shared.test.ts` (15 cases). Every case also checks:
one history step, the same route ids and points in both networks, a file that
reopens unchanged, and exact Undo and Redo.

| Test/input | Exact expected result | Acceptance |
|---|---|---|
| Boiler → chiller, coil → boiler (Water), room → coil, coil → room (Airside). Components 1–4 at x = 10, 14, 30, 34, y = 10; one route from 1.out (shared with 2.in) to 4.in (shared with 3.out). Change 1 and 4 | a = new id 1, `out`; b = new id 2, `in` | 1, 2, 3, 4 |
| Same, change all four | a = new id 1, `out`; b = new id 4, `in` | 1, 2, 3, 4 |
| Same, change only 2 and 3 | a and b stay on the old 1.out and 4.in | 1, 2, 4 |
| New type without `out`: B1 and B2 → chiller, with the registry entry narrowed by a test stub (every real type has both ports) | P1 on lone B1.out opens; P2 on B2.out, shared with B3.in, becomes `{B3, in}`; P3 on B1.in becomes `{CH1, in}`; no route deleted | 1, 4 |
| C1.out on C2.in in both views; C1 → chiller in Water, and C1 → room in Airside | Current view: both ends follow to the new id. Other view: the shared end becomes `{C2, in}`, the lone end opens; no route deleted | 1, 2, 4 |

Browser retest (not repeated by the developer), servers as in "Real-browser checks":

1. Water: place a boiler B1 and draw a pipe P1 from B1.out to empty grid.
2. Drag a second boiler B2 so that B2.in lands on B1.out. P1 stays on B1.out.
3. Set B1's Type to Chiller. Expected: `P1.a = {CH1, out}` in the saved JSON.
4. Undo once. Expected: B1 is back and `P1.a = {B1, out}`.
5. Set B2's Type to Chiller instead. Expected: P1 stays on `{B1, out}`.
6. Repeat in Airside with two rooms, a duct D1 on R1.out, and Type Coil.
   Expected: `D1.a = {C1, out}`.

## Setup (Mac, bash/zsh)

```bash
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_2667bcd8
git branch --show-current
# Must print feat/v2-1-1-t10
mkdir -p "$HOME/scratch/t_2667bcd8/tmp"
export TMPDIR="$HOME/scratch/t_2667bcd8/tmp"
cd ui
npm ci
```

Node 24 LTS and the repo-pinned Rust toolchain are prerequisites (README).
Windows: use `npm.cmd` instead of `npm`; line-ending-sensitive tests must work
with CRLF too. No new tests compare raw on-disk line endings.

## Automated acceptance

From `ui/`:

```bash
npm test --silent -- src/inspector/typeField.test.tsx src/model/changeType.test.ts
npm test --silent
npm run typecheck --silent
npm run lint --silent
npm run build --silent
cd ..
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace -q
```

Expected: focused suite **12 passed (2 files)**; full UI **3110 passed (168 files)**
after fix round 1; Rust **673 passed, 0 failed, 0 ignored** over 56 test targets
including empty/doc targets. All other commands exit 0. Vite's >500 kB bundle warning
is pre-existing and non-fatal. The UI count is from the fix round; the Rust count is
from the first implementation run and was not rerun, because no Rust code changed.

### Test coverage / exact oracles

| Test/input | Exact expected result | Acceptance |
|---|---|---|
| Model: B1 at (10,10), switched left-right; P1 starts (8,10), P2 starts (10,8); change to coil | C1, original name/colour/layout/position, registry Air side defaults; P1.a `{id:'C1',port:'out'}`, P2.a absent; both routes kept; Airside unplaced; 1 history entry | 1, 4; L77/78/86, R25/R30 |
| Model: C1 placed Water (10,10), Airside (30,20), switched top-bottom air layout; P1/D1 attached; Water → chiller | CH1 at Water position, chiller defaults, P1 remains connected; D1 kept, old end open; exact Undo/Redo snapshots | 1, 4 |
| Same model, Airside → room | R1 keeps Airside layout/position, room defaults; D1.a refers to R1 out; P1 remains with open end; exact Undo/Redo | 2, 4 |
| Model: R1 named Study, #abcdef, top/switched air layout; C1 already exists in other view; → coil | C2, no Water position; retains Study/colour/air layout; registry Air side defaults; no pipe references C2; room removed; exact Undo | 2, 4; ids across document |
| Model: B1/B2/B3 with distinct names/temperatures → chillers | CH1/CH2/CH3 selected, 44 F each, one history entry; whole-document deep equality on Undo and Redo | 3, 4 |
| Model: same kind, mixed kinds, empty/duplicate/unknown ids, type from other view, unplaced coil | Exact same document reference; no partial edit | 3, 5; failure/no-op paths |
| Inspector: Water B1 → coil | Options exactly boiler/chiller/coil; selected C1; separate Type=coil and Coil type=air_side; waiting in Airside | 1, 5 |
| Inspector: Airside R1 → coil → room | Options exactly room/coil; coil waits in Water; after placing there, conversion to room removes it there | 2, 5 |
| Inspector: B1/B2/B3 → chillers, then mixed CH1/C1 | All three CH ids selected; one history entry; mixed selection has no Type | 3, 5 |
| Inspector: two Air side coils, then one switched to Direct load | Both homogeneous component-kind selections offer Type, without enabling Air side multi-parameter fields; both can become chillers | R26.4 multi-edit |
| Inspector: Water C1 with P1 and D1 → chiller | P1.a `{id:'CH1',port:'in'}`; D1 unchanged route, no a reference | 1 |
| Inspector: waiting coil and junction | No Type dropdown | Placed-only rule |

## Real-browser checks to repeat

Start these two processes in separate terminals. Verify ports first; **do not
use an already-listening API from another card**:

```bash
lsof -nP -iTCP:18081 -sTCP:LISTEN
lsof -nP -iTCP:15173 -sTCP:LISTEN
# Expected: no listeners. If occupied, choose another pair and set both commands accordingly.
```

Terminal 1:

```bash
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_2667bcd8
FLUID_ADDR=127.0.0.1:18081 cargo run -p fluid-api
```

Terminal 2:

```bash
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_2667bcd8/ui
FLUID_API_URL=http://127.0.0.1:18081 npm run dev -- --host 127.0.0.1 --port 15173 --strictPort
```

```bash
curl http://127.0.0.1:15173/api/v1/health
# Expected: {"status":"ok","engine_version":"0.1.0","schema_version":4}
```

1. Open http://127.0.0.1:15173 and follow **OWNER_GUIDE.md, Walkthrough 1–8**
   literally, reopening `type-demo.json` before each case and accepting the
   replacement prompt. It specifies the input, expected ids, fields and
   connection changes for criteria 1–5. Start the API before Calculate; this
   deliberately incomplete fixture must report connectivity issues, not solve.
2. In addition, create one fresh Boiler and try both Chiller and Coil from Type;
   create one fresh Chiller and try Boiler and Coil. Reopen/recreate between
   checks. Expected new id prefixes B/CH/C, new defaults (180 F / 44 F / Air
   side 55 F), same name/colour/position/layout, and only Water types offered.
   Do the analogous Room ↔ Coil in Airside (Room defaults +12000 BTU/hr, 75 F).
   All directed pairs were checked in Chromium, not just the four main examples.
3. After a type change, move focus off the native select to the canvas **before**
   using Cmd-Z / Cmd-Shift-Z (Ctrl equivalents outside macOS). Expected one Undo
   and one Redo, restoring both networks. With Type still focused, Delete and
   Undo must do nothing to the editor. PLAN 16.12 is unchanged.
4. For both newly unplaced coil cases, inspect JSON: no pipe may name a coil
   without Water position; no duct may name one without airside placement.
   Repeat after Undo and Redo. The automatic model tests enforce these snapshots.
5. Test a same-kind multi-selection of Air side coils and of mixed Coil types:
   Type must exist and apply to all; do not expect Air side parameter multi-edit.
   Mixed component kinds, components plus pipes/junctions, and waiting-tab coils
   must not offer Type.
6. Cancel opening the demo file: expected current document unchanged. Choosing
   the already-selected Type is also a no-op with no history step.

### Recorded Chromium evidence

`BROWSER_RESULTS.json` records Chromium version and 12 passing checks: isolated
API health, all 8 directed conversions in both views, three-at-once, mixed
selection, and select-focus suppression. Each conversion asserts original routes,
new ids, retained common fields, correct other-view behavior, one history step,
and whole-document exact Undo/Redo. Fixture/setup and snapshot reads used the
real store via Vite imports; Type changes used native select interactions and
Undo/Redo used real keyboard events. `browser-*.png` contains 10 corresponding
screenshots, plus `browser-demo-open.png` from the actual file-input check.
The demo open was separately validated as v4 with all four components/networks.
Playwright and Chromium were installed/executed outside the repo in scratch.
8080 was occupied; 18081/15173 were explicitly bind-checked free before startup.
No page errors occurred. Developer's temporary servers were stopped; scratch
cleanup was denied by the sandbox's recursive-delete approval policy (its
normal retention cleanup can remove it). Tester should start their own instances.

## Existing-test edits (L87) and scope

- `inspector/t11.tester.test.tsx`: the old all-fields-identical-across-views rule
  is replaced only for Type by **R26.4**. A cloned DOM excludes just Type's row;
  all other HTML equality and the Coil type assertion remain. New tests enforce
  the exact view-specific options.
- `coils/unplaced.tester.test.tsx`: PM-requested title-only correction from
  “from the Inspector” to “through the store”; no rule/assertion changed.
- README, these guides, tiny manual fixture and browser evidence are supporting
  docs. No engine/api/schema code, generated Vitest output or lockfiles changed.

## CI and review gate

Check exact branch head using `git rev-parse HEAD`, `gh pr view --json headRefOid`
and `gh pr checks`. Required green jobs: **ci** and **portability (windows)**;
macOS is ignored for this card. Developer commits carry `[skip ci]` per the
profile's budget policy, so the tester must trigger the final workflows if no
checks run (do not infer green from local tests). For explicit dispatch:

```bash
gh workflow run ci.yml --ref feat/v2-1-1-t10
gh workflow run portability.yml --ref feat/v2-1-1-t10
```

Verify those runs' `headSha` equals the PR's exact head before reporting green.
Do not merge. Native Safari/Windows UI and the Mac focus shortcuts remain tester
manual checks, not claims from the Linux Chromium execution.
