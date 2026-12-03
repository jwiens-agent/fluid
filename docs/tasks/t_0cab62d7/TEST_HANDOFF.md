# TEST_HANDOFF: P2-T17 Owner guide, README, traceability (docs only)

Kanban card: t_0cab62d7. Branch: `docs/p2-t17-owner-guide` (from main 4531bd5).
Changed files: `README.md`, `docs/OWNER_GUIDE.md` (plus the two files under
`docs/tasks/t_0cab62d7/`). No code, no workflow changes. CI skips this PR by
design (Markdown only): that is expected, do not add commits to trigger it.

## Setup (fresh clone in /tmp)

```
git clone https://github.com/jwiens-agent/fluid.git /tmp/fluid-t17
cd /tmp/fluid-t17
git checkout docs/p2-t17-owner-guide
git fetch origin main:main
cd ui
npm ci
cd ..
```

Terminal 1 (repo root): `cargo run -p fluid-api` (wait for `fluid-api listening on 127.0.0.1:8080`).
Terminal 2: `cd ui`, then `npm run dev` (wait for `Local: http://localhost:5173/`).
If the sandbox has no Rust, say so in the report and use a recorded engine
response (route `/api/v1/calculate` in Playwright) for the Calculate step.

## T1. Docs vs workflow script (criterion: PR #16 portability rules)

Command, from the repo root of the branch:

```
bash tests/portability/check_docs_vs_workflow.sh
```

Expected: every line starts with `PASS`, no `FAIL`, exit code 0. (The developer
ran it: all PASS.) It needs a local `main` ref (`git fetch origin main:main`).

Also check by eye: `grep -n '&&' README.md docs/OWNER_GUIDE.md` returns exactly
one line in each file, both prose (the README line about `&&` is the existing
one; the guide line is the troubleshooting row about PowerShell 5.1). No
command block uses `&&`. Every `npm` command that runs on Windows has the
`npm.cmd` note next to it (guide section 2 and 10, README Quickstart).

## T2. Walk-through: draw, calculate and save AC5 (criterion: tester draws, calculates and saves AC5 with the Pipe tool)

Open http://localhost:5173 in headless Chromium (Playwright), viewport at least
1400×900, fresh profile. Follow guide section 4 literally.

1. Section 4.1: click Boiler, Junction, Coil ×3, Junction, each at the offsets in
   the table (origin = any empty grid crossing; counting 20 px squares at the
   starting zoom). Expected ids: `B1`, `J1`, `C1`, `C2`, `C3`, `J2`. Each click
   places exactly one object (ghost follows the pointer first).
2. Section 4.2: set loads/dTs as in the table. Expected: Calculate enabled.
3. Section 4.3: click Pipe (it stays highlighted), draw the eight pipes with the
   exact click lists. Expected: no refused-click notice for any click; `P1` to
   `P8` exist; the JSON tab shows 8 pipes: P1 B1.out→J1, P2 J1→C1.in,
   P3 J1→C2.in, P4 J1→C3.in, P5 C1.out→J2, P6 C2.out→J2, P7 C3.out→J2,
   P8 J2→B1.in. Then Esc: the Pipe button un-highlights. No red open circles,
   no Drawing group in the Issues tab.
   (The developer replayed exactly these clicks through the store's `pipeClick`
   in a throwaway Vitest run: all eight pipes created, no refusals, and the
   engine returned `status: ok` for the resulting document. A real-browser
   click run was not possible in the developer sandbox.)
4. Section 4.4: click Calculate. Expected: status `Calculated`; boiler about
   8,154 lb/hr, 16.78 GPM; C1 2,996 / 6.17; C2 2,662 / 5.48; C3 2,495 / 5.13;
   supply pipes `180.0 F`, return pipe `164.7 F`; an arrow on every pipe.
5. Click Save to file. Expected: a download `fluid-drawing.json`; its contents
   equal the JSON tab text plus a trailing newline.
6. Reload the page: the drawing is still there (autosave, key `fluid.drawing.v2`).
   New drawing (confirm), then Open file… with the downloaded file, confirm:
   same drawing; Ctrl+Z once returns to the empty drawing.

If a coordinate in the guide does not land on a connector (a refused-click
notice appears), report which row; that is a guide bug.

## T3. Shortcut: Open file (criterion: guide replaces localStorage shortcut)

New drawing, then Open file… with `schema/examples/v2/valid/ac5-parallel-coils.json`.
Expected: dialog `Replace the current drawing with ac5-parallel-coils.json?`, OK
loads B1, C1–C3, J1, J2, P1–P8; Calculate gives the same numbers as T2.4.
`grep -n "localStorage.setItem" docs/OWNER_GUIDE.md` must return nothing.

## T4. Guide claims spot-check (criterion: no invented behaviour)

In the same browser session check one claim from each guide section:
- 7.1: click, Ctrl/Cmd+click adds, Shift+click removes, empty click clears, box drag selects.
- 7.2/7.3: select J1, press each arrow: exactly one grid square each, page does not scroll. Ctrl+Z, Ctrl+Y, Ctrl+C, Ctrl+V (copies appear at the pointer), Delete.
- 7.6: drag the vertical piece of P8; one Ctrl+Z restores it.
- 8: System/Light/Dark switch; colour row (8 swatches + Default) on a coil and pipe.
- 6: with the Pipe tool click an empty grid point, click a different empty grid point, press Esc: red open circle and a `Drawing` row in Issues; hover text `Open end: connect it or delete the pipe`. Press Esc again: the Pipe tool turns off. (One click then Esc discards the draft.)
- 9.3: in the console set `localStorage['fluid.drawing.v1']` to the contents of `schema/examples/valid/ac5-parallel-coils.json`, remove `fluid.drawing.v2`, reload: AC5 appears; the v1 value is unchanged. Reset check (guide 9.4): removing only v2 and reloading brings the v1 drawing back; **New drawing** leaves it empty.
- 4.3 notes: draw a pipe across another (break on the vertical one, no dot), end one on another (dot, no break).
- 9.2: open a text file that is not JSON: a message, no confirm, drawing unchanged.

## T5. Commands

- Linux commands in the guide (sections 2, 3, 10, 11) run as written in your sandbox where tools exist: `git clone`/`npm ci`/`npm run dev`/`cargo run -p fluid-api`, and the `curl http://localhost:5173/api/v1/health` check. Expected health body: `{"status":"ok","engine_version":"0.1.0","schema_version":2}`.
- macOS and Windows commands: compare with `.github/workflows/portability.yml` using T1 (the script does this). The Windows variants must be `curl.exe`, `npm.cmd`, and the `$env:FLUID_ADDR="127.0.0.1:9000"; cargo run -p fluid-api` / `$env:FLUID_API_URL="http://127.0.0.1:9000"; npm.cmd run dev` forms.

## T6. Traceability (criterion: table covers P2-1 to P2-12)

Guide section 14. Expected: rows P2-1, P2-2, P2-3, P2-4, P2-5, P2-6, P2-7,
P2-8, P2-8a, P2-8b, P2-8c, P2-9, P2-10, P2-11, P2-12 (15 rows); every row has
tests and a manual step. Every path in backticks in the guide exists:

```
grep -o '`[a-zA-Z0-9_./-]*\.\(ts\|tsx\|rs\|yml\|sh\|json\)`' docs/OWNER_GUIDE.md | tr -d '`' | sort -u
```

Check each listed path with `ls`. Expected: all exist except `fluid-drawing.json`
and `.json` (the downloaded file name and a regex artefact). Check the table
against `docs/PLAN.md` section 21: every task named there appears in the same row.

## T7. Counts and known issue

- Guide section 10 and README: 298 Rust tests, 1159 UI tests in 54 files. Verify:
  `cargo test --workspace` (sum of passed = 298), `cd ui`, `npm test` (1159, 54 files).
- Guide section 12 contains the PR #34 known issue: a neighbouring pipe's result
  label can sit over another pipe's crossing gap; the break itself is always drawn.
- Guide limitations also state: no obstacle avoidance, deleting a junction removes
  its pipes (Q-P2-2), collinear overlaps/bend touches allowed (Q-P2-3), 8 swatches
  no free picker (Q-P2-4).

## Full suite

No automated tests changed. Expected unchanged: 298 Rust, 1159 UI (54 files).
```
cargo test --workspace
cd ui
npm test
```
