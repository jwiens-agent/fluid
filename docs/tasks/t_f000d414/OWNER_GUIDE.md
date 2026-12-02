# T4 owner guide: engine validation and graph

Card: t_f000d414. Branch: `wt/t_f000d414`.

## What changed and why

The engine can now check a parsed system description and say, per object,
what is wrong: bad version, no components, repeated ids, out-of-range numbers,
pipes pointing at things that do not exist, wrong ports, a pipe that loops back
on itself, unconnected or doubly connected ports, junctions with no inlet or
outlet, and objects with no boiler or chiller feeding them. It collects every
problem it can in one pass instead of stopping at the first. The one
exception: if the pipes and ports themselves are broken (a missing pipe, a bad
reference, and so on), it does not also report "nothing feeds this", because
that would just repeat the same gap everywhere downstream. Bad numbers or a
wrong version do not count as broken wiring, so they are reported together with
"nothing feeds this". When the system is fine
it returns a `Graph`, an indexed view of components, junctions and pipes that
the flow solver (T5) will use. For each coil the graph also records which
boilers or chillers feed it, which later drives the mode-conflict warning.

Nothing calls this from the UI or API yet; `calculate` is still the T2 stub
(T6 wires it up). No new dependencies. UI files are untouched.

## How to run it on the Mac

```
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_f000d414
cargo test --workspace
```

Expect `112 passed` across the workspace (93 developer-side + 19 tester-added in `validation_tester.rs` and `validation_gating_tester.rs`), 39 of them new in
`engine/tests/validation.rs`. Also run `cargo fmt --all --check` and
`cargo clippy --workspace --all-targets -- -D warnings` (both silent).

## Manual checks

1. `cargo test -p fluid-engine --test validation` -> `39 passed`.
2. `cargo test -p fluid-engine --test validation every_valid_fixture` -> passes:
   all six valid fixtures validate with no issues.
3. `cargo test -p fluid-engine --test validation three_unrelated_errors` -> passes:
   several mistakes in one document are all reported.
4. `cargo test -p fluid-engine --test validation coil_downstream_of_boiler_and_chiller` -> passes:
   a coil after a boiler and a chiller in series lists both.
5. `cargo test -p fluid-engine --test validation every_message` -> passes:
   every message names the object and says what to do.
6. Gating: `cargo test -p fluid-engine --test validation parameter_errors_do_not_hide_no_source`
   -> passes: two bad numbers plus an unfed loop give 2 `invalid_parameter`
   and 4 `no_source`. `cargo test -p fluid-engine --test validation reachability_waits`
   -> passes: a missing pipe gives a port issue and no `no_source`.
7. Messages: `every_message_names_the_object_and_says_how_to_fix_it` (check 5)
   asserts each message names its object and gives an instruction. The tests
   print nothing on success. To read a message, temporarily break an assertion
   in `invalid_parameter_each_field` so it fails and prints the issues.
   Example message: "Coil C2: design dT must be a number greater than 0 F
   (got 0). Enter a positive dT."

## Files worth reading, in order

1. `engine/src/graph.rs`: the `Graph` types and lookups; the module docs list
   what is guaranteed once you hold a `Graph`.
2. `engine/src/validate.rs`: `validate()` runs the checks in plan order;
   `check_pipe`/`resolve_end` do reference and port rules; `check_reachability`
   and `upstream_sources` do the graph work.
3. `engine/tests/validation.rs`: the builders at the top, then one test per
   code, then the acceptance-criteria tests.

## Decisions worth knowing

- **Two stages.** Document checks (everything except reachability) run
  together. `no_source` runs unless those found a topology issue
  (`empty_system`, `duplicate_id`, `unknown_reference`, `invalid_port`,
  `invalid_pipe`, `port_unconnected`, `port_multiple_pipes`, `node_no_inlet`,
  `node_no_outlet`), because a missing pipe would otherwise flag everything
  downstream as unfed. `invalid_parameter` and `unsupported_version` do not
  suppress it; the issues come back together, document checks first.
- **Bad pipes do not cascade.** A pipe end that is invalid is not counted
  against the component it touches.
- **Duplicate ids** are reported once per later object that reuses an id.
- **System-level issues** (`unsupported_version`, `empty_system`) have no
  `object_id` or `field`. `invalid_pipe` carries the object in `related_ids`.
- **Upstream sources** follow plan section 4.1 (stop at a source's outlet) but
  also pass through the source's inlet, never crossing a coil, so a chiller fed
  by a boiler lists both (acceptance criterion 4) while parallel loops sharing
  a return header do not list each other. This extends the plan's one-line
  description; flagging it for the architect.

## Known limits, not tested

- No flow, temperature or warnings yet (T5/T6). `mode_conflict` will use the
  upstream lists but is not produced here.
- Not property- or fuzz-tested beyond the documents in the test file and the
  schema fixtures.
- CI result for the final head is reported in the pull request.
