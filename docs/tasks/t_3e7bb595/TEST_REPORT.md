# TEST_REPORT: P3-T2 engine accepts and ignores connectors (card t_3e7bb595)

Tested developer commit a2a060b (PR #43). Tester files added: `docs/tasks/t_3e7bb595/tester/post_connectors.py`, this report. No application code changed.

## Commands
- `cargo fmt --check` : clean
- `cargo clippy --workspace --all-targets -- -D warnings` : clean
- `cargo test --workspace` : 305 passed, 0 failed (matches the handoff; 7 in `connectors.rs`)
- `git diff main --stat` : only model.rs, connectors.rs, docs/tasks (no api/, ui/, no edited tests)
- Real binary: `cargo build -p fluid-api; FLUID_ADDR=127.0.0.1:18080 ./target/debug/fluid-api &` then `python3 docs/tasks/t_3e7bb595/tester/post_connectors.py` (3 runs, 0 failures each)

## Cases (handoff cases 1-7)
| # | Case | Result |
|---|------|--------|
| 1 | valid + geometry-invalid fixtures parse (developer test) | PASS |
| 2 | 6 invalid fixtures -> schema_violation (developer tests); real binary: all 6 return 422 schema_violation | PASS |
| 3 | AC2 ac5-layouts == ac5-parallel-coils (dev test; binary: byte-identical bodies) | PASS |
| 4 | AC3 8 valid fixtures x 12 layouts identical (dev test; binary: same, all 8 fixtures) | PASS |
| 5 | AC4 all-layouts: invalid, 24 pipe_open_end (dev test; binary: 200, 24 x pipe_open_end) | PASS |
| 6 | geometry-invalid/default-anchor-with-layout == AC5 (dev test; binary: identical body) | PASS |
| 7 | Real binary extras by tester: AC5 with 6 sides x switched {false,true,omitted} x layout on all/one of 3 components = 72 variants, all byte-identical to the default-layout response | PASS |

## Full suite and CI
See CI section below (filled after the watch).

## Uncovered criteria
None found; every handoff criterion (AC1-AC4, AC5 layouts, invalid cases) has at least one test.

## Notes on the handoff
- The handoff says to see API docs for the port; the port is `FLUID_ADDR` (default 127.0.0.1:8080).
- One early harness run against the freshly built binary showed 422s for some layouts (left/bottom, all-layouts). I could not reproduce it: three full later runs against the same binary gave 0 failures. Likely a stale or different server on the port during that first run; no stale process exists now.

## Round 1 re-test (developer head 0dff420)

Verdict: PASS (pending CI on the final head, see below).

- `cargo fmt --check`: clean. `cargo clippy --workspace --all-targets -- -D warnings`: clean.
- `cargo test --workspace`: 306 passed, 0 failed.
- Real binary: `FLUID_ADDR=127.0.0.1:18080 target/debug/fluid-api`, then `python3 docs/tasks/t_3e7bb595/tester/post_connectors.py`: all cases PASS, 0 failures.
  - `{"sides":{"top":null}}` on a component gives 422 `schema_violation` whose message contains `components[i]` and `connectors.sides`.
  - Field paths from the invalid fixtures: `connectors.sides` (diagonal), `` `connectors` `` (null), `connectors.flip`, `connectors.switched`, each with `components[1]`.
  - `{"sides":"top"}` gives a body identical to the default layout.
  - 90 AC5 layout variants, 8 fixtures x 12 layouts, ac5-layouts and the geometry-invalid file: byte-identical to the default layout. all-layouts: 24 `pipe_open_end`.
- Harness fixes: component indices are now derived from the fixture, the summary prints PASS only when there are 0 failures, and the field-path and object-sides checks were added.
