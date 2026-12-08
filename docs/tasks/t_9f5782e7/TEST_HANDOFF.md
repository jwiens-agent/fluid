# Test handoff: V2.1-T13 Owner guide and traceability (card t_9f5782e7)

Branch `feat/v2-1-t13-owner-guide` (from origin/main 7d2b69d). Docs only. The
diff touches `docs/OWNER_GUIDE.md` and this folder, nothing else. No code, no
tests, no other doc. **CI:** the change is under `docs/**` and `*.md`, so
`ci` and `portability` skip it by `paths-ignore`; the owner's rule still says
the final head needs green `ci` and `portability (windows)` **if CI runs**
(`portability (macos)` is ignored).

## What was written (the card's build list, `docs/PLAN.md` Part 6, V2.1-T13)

In `docs/OWNER_GUIDE.md`: the title and contents line, the health check
(`schema_version` 3), the Water-view palette sentence, the test counts of
section 10, and two new sections.

- **Section 19, "v2 Phase 1: the Airside view"**: 19.2 the two views and the
  switch; 19.3 rooms; 19.4 ducts and duct junctions; 19.5 coils in both views
  and the coil types; 19.6 every Air side input with its default and meaning
  (including Maximum water flow); 19.7 how the calculation runs; 19.8 the
  maximum water flow limit and `coil_capacity_exceeded`; 19.9 rooms in series
  and the three airflow modes (0.5 CFM, 0.5 °F, Transfer, no pre-fill); 19.10
  how directions are decided (R19.4, R19.5, the phase 2 setting); 19.11 Enter or
  blur and Esc (48.7), ids (66.4), migration; 19.12 units (CFM, L/s); 19.13
  every new error and what to do, RC-V17 example; 19.14 attribution; 19.15 the
  owner's answers (63.1, Q-V2.1-10 to 16); **19.16 the walk-through (24 steps)**;
  19.17 limitations (including RC-V19, T18 planned).
- **Section 20, traceability**: 20.1 R19.1 to R24.3 (plus the id rule and
  48.7), 20.2 V2.1-1 to V2.1-10, with real test files, test function names and
  `docs/tasks/<card>/` folders.

## Setup (exactly as typed, on a fresh clone of this branch)

```
git clone https://github.com/jwiens-agent/fluid.git
cd fluid
git checkout feat/v2-1-t13-owner-guide
cd ui
npm ci
cd ..
```

Terminal 1 (repo root): `cargo run -p fluid-api`. Terminal 2: `cd ui`, then
`npm run dev`. Open http://localhost:5173. (Windows PowerShell: `npm.cmd`.)

## Cases

**T1 (AC2): walk-through, literally, in a real browser.** Follow section 19.16
steps 1 to 24 with no extra action. Record every step (what you did, what you
saw) in `TEST_REPORT.md` and keep screenshots under `docs/tasks/t_9f5782e7/`
(at least steps 3, 4, 7, 8, 10, 12, 14, 16 and 21). Expected results are in the
guide; the engine numbers below were produced by the real engine on this
branch while writing it (curl, `POST /api/v1/calculate`):

| Step | Expected |
|---|---|
| 2 | `rc-s.json`: status ok, no issues; C1 3,334 lb/hr, 6.66 GPM, 44.0 → 54.8 F; CH1 5,229 lb/hr |
| 3, 4 | R1 4,994 lb/hr, 1,080 CFM, 55.0 → 75.0 F; C1 air 7,932 lb/hr, 1,778 CFM, 73.9 → 55.0 F; effectiveness 0.632, UA 2,451 |
| 7 | `rc-v1-series-pair.json`: ok; R1 5,876 / 1,271 CFM / 55.0 → 72.0; R2 5,876 / 1,313 CFM / 72.0 → 74.8 |
| 8 | R2 Airflow 1250: two `flow_conflict`; R2 text quotes 1312.6 CFM |
| 9 | R2 Transfer: ok, R2 room temperature 74.8 F |
| 10 | `rc-v4-setpoint-miss.json`: ok with one `room_setpoint_missed` on R2 (76.3 F against 75.0 F) |
| 11 | `rc-v12-all-transfer-ring.json`: two `flow_undetermined` (R1, R2); R1 set to Calculated then solves |
| 12, 13 | `rc-v17-...json`: two `reverse_flow` (D6, D7); R2 load 16000: ok, R3 1,665 lb/hr, 65.0 → 67.5 F |
| 14 to 16 | `rc-k-capacity-exceeded.json`: `coil_capacity_exceeded` (20.00 GPM (2 × nominal), 116.1 F); leaving air 110: ok, C1 7,218 lb/hr, 14.80 GPM, 170.0 → 156.7 F, effectiveness 0.429; max flow 14.5: error "14.50 GPM (set on the coil)", 109.7 F |
| 17 to 21 | `water-only.json` converted by hand: R1 3,329 lb/hr, 776 CFM, 95.0 → 70.0 F; C1 air 3,329 lb/hr, 741 CFM, 70.0 → 95.0 F; Water view C1 645 lb/hr, 1.33 GPM, 180.0 → 149.0 F; water dT 31.0 F, effectiveness 0.281, UA 244 |

Everything that is **not** a number the engine returns (button labels, field
labels, which marker to click, the click coordinates of step 20, the
Inspector field order) was written from the per-task owner guides and the UI
source, **not** from a browser: the developer sandbox refuses `localhost` in the
browser tool, so no step was clicked through. Any step that does not work as
written is a FAIL of the guide: record the exact sentence, what happened, and
what the correct instruction is. Likeliest spots: step 6 (typing and Esc),
step 20 (the clicks of duct 2), step 22 and 23 (Ctrl+Z focus, delete
confirmation).

**T2: every traced name exists.** On the branch, from the repo root:

```
sed -n '/^## 20\. /,$p' docs/OWNER_GUIDE.md | grep -oE '[A-Za-z0-9_./-]+\.(rs|tsx?|json|md)' | sort -u
```

Check each path exists (`ls`); every `docs/tasks/t_xxxxxxxx/` folder named in
20 exists; every backticked Rust function name in section 20 exists
(`grep -rw "fn <name>" engine api`). Expected: all exist. Names without a
directory (`TEST_HANDOFF.md`, `TEST_REPORT.md`, `OWNER_GUIDE.md`,
`airside-demo.json`) refer to the files inside each task folder. Pick five rows
of 20.1 and run the named tests, for example:
`cargo test -p fluid-engine --test series_rooms rc_v17`,
`cargo test -p fluid-engine --test proxy_rule`,
`cargo test -p fluid-engine --test coupled rc_k_max_at_14_5`. Expected: pass.

**T3: scope.** `git diff --name-only origin/main...HEAD` lists only
`docs/OWNER_GUIDE.md` and files under `docs/tasks/t_9f5782e7/` (plus your own
evidence there).

**T4: the docs check.** `git fetch origin`, then confirm local `main` equals
`origin/main` (`git rev-parse main origin/main`; if not,
`git branch -f main origin/main` in a clone where `main` is not checked out),
then `bash tests/portability/check_docs_vs_workflow.sh`. Expected: every line
`PASS`, exit code 0.

**T5: content against the card.** Read the build list of V2.1-T13 in
`docs/PLAN.md` and tick each bullet against the sections above. Notes: the
ids sentence is in 19.11; the RC-V19 example is in 19.17 and uses the numbers
1,249 forward and 1,664.732 first guess (the engine gives
`reverse_flow` on D4 and D5 for that drawing; the guide does not ship a fixture
for it, by design: no test pins it).

**T6: head and CI.** Before PASS, confirm `gh pr view <n> --json headRefOid`
equals your final local HEAD, then quote either the job conclusions (CI
finished green on that sha: `ci` and `portability (windows)`) or the fact that
CI skipped the docs-only change. Push your evidence with
`git push origin HEAD:feat/v2-1-t13-owner-guide`.

## Full suite (unchanged by this task; run to prove nothing moved)

```
cargo test --workspace
cd ui
npm test
```

Expected: `cargo test --workspace` 597 passed, 0 failed (sum of the `test
result` lines); `npm test` 2424 passed in 119 files. Developer run on this
branch, 2026-12-08: both as stated.

## Edge cases and things to watch

- Section 3 now says `schema_version":3` for the health check (it was 2 and
  wrong since T4): confirm `curl http://localhost:5173/api/v1/health` returns 3.
- The guide never contains `cd ui && npm` (the portability script forbids it).
- Section 10 counts were updated to 597 / 2424 (119 files).
- Nothing outside `docs/` changed. If another file seems wrong, list it in the
  report (see "Other files that may need a fix" in the owner guide of this
  card).
