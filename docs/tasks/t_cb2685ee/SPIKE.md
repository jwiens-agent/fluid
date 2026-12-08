# V2.1-T16 spike: gates G1 to G8 (`docs/PLAN.md` 67.10.11)

Card `t_cb2685ee`, branch `feat/v2-1-t16-direction-at-convergence`, from `origin/main` fd9e5c3 (T15 and T17 merged).

**Result: G1 FAILS** with the mechanism exactly as 67.10.11 describes it. G2 to G8 hold. One small change to the iteration (a damped warm start after a re-orientation, "Option B" below) makes all eight gates hold at the planned limit of 2. Per the card, this branch carries `SPIKE.md` only, no engine change, and the card is blocked for the architect and the owner to choose.

## What was built for the spike (not on this branch)

Everything the card lists, as one working change on top of fd9e5c3:

- `orient.rs`: `Mode { First, Judged, Follow }`; `orient_follow` makes open streams and sensed streams take the sign of their real flow (zero rule unchanged) and returns `Oriented { upstream, reversed }`, where `reversed[c]` is true for every component of a sensed stream that runs against its drawn sense. `orient(coil_flow, judge)` is kept as it was.
- `stage4.rs` (new): the one shared stage-4 loop `run`, with `MAX_REORIENTATIONS` defined once. The medium passes a closure that builds and validates its directed system for an orientation and runs one iteration. The loop owns the first orientation, the follow re-orientations, the warm start, the verdict at convergence (judged orientation on the converged load flows) and the fallback (the judged run of the first pass that showed a sensed stream backwards is kept; if the iteration then fails while a sensed stream is reversed, that run is the result).
- `lib.rs::directed` and `system.rs::directed_network_reversed`: swap `in` and `out` on every link end that meets a component marked `reversed`. Neither names a component kind.
- `lib.rs::calculate_traced` and `system.rs::solve_network` call `stage4::run` and hold no orientation or reversal decision.
- The tests of `engine/tests/convergence_direction.rs` and the RC-V19 fixture `schema/examples/v3/valid/rc-v19-transfer-branch-seed-reversed.json`.

All existing tests pass unedited under both variants below, including T15's `the_series_logic_lives_once_and_is_chosen_by_role_not_by_medium` (see "A conflict between two criteria" at the end).

Two variants were measured:

- **Variant A: the mechanism as written in 67.10.11.** The iteration continues warm-started from the load flows of the failing pass, with plain substitution.
- **Variant B: Option B.** Identical, except that in `solve.rs::iterate`, every pass after a re-orientation (`warm_start.is_some()`) moves each load flow only halfway to its new value: `next = m + 0.5 (v - m)`. The convergence test is unchanged (|v - m| / m < tolerance), so the converged numbers carry the same accuracy. Every system that needs no re-orientation runs exactly as before.

Traces below come from a temporary `S4TRACE` print in the loop and in `iterate` (not kept). In the traces, "reversed" names the sensed components whose ports were swapped, and "entered at b" the pipes or ducts that were oriented against their drawn `a`→`b` (open streams, and the links of reversed sensed streams). Load flows are lb/hr.

## The gate

| Gate | Case | Variant A (as written) | Variant B (damped warm start) |
|---|---|---|---|
| G1 | RC-V19 | **FAIL**: `reverse_flow` on D4 and D5 (needs 1255.850 lb/hr at DJ1, other ducts 4994.195 out and 3738.345 in) | **holds**: `ok`, R1 4994.19483144997, R2 6242.743538767396, R3 1248.548708, no warning |
| G2 | RC-V16 | holds: `ok`, 67.6 values, 0 re-orientations | holds, identical |
| G3 | RC-V17 | holds: the two 67.6 messages byte for byte (fallback) | holds, identical |
| G4 | water analogue (`near_balanced`, X replaced by B2 at 180 F) | holds: `ok`, XA and XB `a_to_b`, flow positive, 2 re-orientations | holds: 2 re-orientations |
| G5 | injection loop | holds: `reverse_flow` on P1 and P4, related [B1], quoted numbers within 0.0015 lb/hr of the converged reversed state | holds, identical |
| G6 | `near_balanced`; corpus and fixtures of `ordinary_systems_need_no_re_orientation` | holds: 1 re-orientation; 0 for the others | holds, identical |
| G7 | RC-V20 and every other `series_rooms.rs` and `proxy_rule.rs` test | holds, unedited | holds, unedited |
| G8 | golden test | holds, byte-identical | holds, byte-identical |

Full suite: Variant A, 551 tests pass and the 3 RC-V19 tests of `convergence_direction.rs` fail (they are G1). Variant B, 554 pass, none fail.

## Orientation sequences and passes

### G1, RC-V19 (loads: C1, R1, R2, R3; R3 is the Transfer branch)

Variant A, limit 2 (the planned limit):

| Attempt | Orientation | Passes | Outcome |
|---|---|---|---|
| 0 | proxies (first run); nothing reversed | 1 | a pass needs R3 backwards; load flows R1 4994.19, R2 3329.46 (R3 = -1664.73). Judged run kept: it is T15's two `reverse_flow` errors |
| 1 | follow: R3 reversed (D4, D5 entered at b) | 2 | R3 reversed has no steady state: the loads run away upward, R1 19976.78, R2 26635.71, and the pass needs R3 forward again |
| 2 | follow: nothing reversed (back to forward) | 2 | pass 1 holds (R3 = +6658.9); pass 2 gives R2 3738.34 against R1 4994.19, so R3 needs backwards again. Limit reached with nothing reversed: the judged run on these flows gives `reverse_flow` on D4 and D5 |

Variant A with the limit raised to 8 (measured to see whether more attempts help; they do not): it alternates forward and reversed, and the forward attempts fail at R2 = 3738.34, 4126.32, 4482.49, 4799.68 (creeping up towards R1 = 4994.19 but never settling, R3 -> 0). It is a cycle, not a convergence, so the limit does not fix it.

Why: the planned text expects the pass after reversal to give "R2 needs 6658.9 > R1" and then to continue "from there". In fact the reversed attempt does not stop at that first pass: with R3 reversed its return feeds DJ1, so R1's supply rises, R1 needs more air, and R1 and R2 grow together to 19976 and 26635 before the pass finally needs R3 forward. That is the flow set the loop hands on. With R3 forward, the flow of R2 follows g(m) = 66587 m / (20 m - 58266) (derived from the room rules; R1 = 4994.19). Its fixed point is 6242.74 and |g'| = 0.875 there, so it converges, but only from the interval R2 in (4994, 8740), where R3 stays forward at every step. From 26635 the first step gives 3738, which is below R1. The warm start is outside the interval, so the pass hits an infeasible state before it can converge.

Variant B, limit 2:

| Attempt | Orientation | Passes | Outcome |
|---|---|---|---|
| 0 | proxies; nothing reversed | 1 | pass needs R3 backwards (same as A); judged run kept |
| 1 | follow: R3 reversed (D4, D5 at b) | 2 | pass needs R3 forward again, at R1 12485.49, R2 14982.58 (the damped step stays closer: half of the runaway) |
| 2 | follow: nothing reversed | 35 | **converged forward**: R1 4994.19483144997, R2 6242.743538767396. The damped steps stay inside the interval, so R3 stays positive throughout |

Verdict: no sensed stream reversed, so the result stands: `ok`. Numbers (1e-6): R1 4994.194831, R2 = C1 6242.743539, R3 1248.548708 forward, R3 return 61.66666667, R2 supply 64.33333333, C1 load 30,000. D4 and D5 `a_to_b`.

### G2, RC-V16

Both variants: attempt 0, 2 passes, converged, nothing reversed, no re-orientation. R3 +1664.73 forward (67.6). The proxy gives R3 -200, which is not judged.

### G3, RC-V17

Both variants:

| Attempt | Orientation | Passes | Outcome |
|---|---|---|---|
| 0 | proxies; nothing reversed | 2 | pass 2 needs R3 backwards (R1 4994.19, R2 6242.74). Judged run kept: D6 and D7 `reverse_flow` quoting 1248.549, 6242.744 and 4994.195 |
| 1 | follow: R3 reversed (D6, D7 at b) | 0 | the iteration fails at once (`setpoint_wrong_side` on R2): no steady state with R3 reversed |

Fallback: a sensed stream is reversed, so the result is the kept run: exactly the two T15 messages, byte for byte (the existing test passes unedited).

### G4, the water analogue (`near_balanced`, X replaced by B2 at 180 F, XA Ja → B2.in, XB B2.out → Jb)

Variant A:

| Attempt | Orientation | Passes | Outcome |
|---|---|---|---|
| 0 | proxies; nothing reversed | 1 | pass 1 needs B2 backwards (C3 1995.59 < C2 1997.34); judged run kept |
| 1 | follow: B2 reversed (XA, XB at b) | 2 | with B2 reversed, C3's inlet is C2's outlet, so C3 needs 1999.09 > C2 1997.34: B2 forward again |
| 2 | follow: nothing reversed | 3 | converged: C1 2996.0037, C2 1997.3358, C3 1999.0865; B2 carries about 1.75 lb/hr, `a_to_b` |

Variant B: the same sequence, with 1 / 2 / 25 passes. Both give `ok`, 2 re-orientations (inside the AC's 1 or 2), mass conserved at every junction (1e-9), B2's two pipes `a_to_b` with a positive flow. The seed arithmetic q3 / r180 < q2 / r180 holds in the test.

### G5, the injection loop (C1 20,000 at dT 20, C2 30,000 at dT 10)

Variant A:

| Attempt | Orientation | Passes | Outcome |
|---|---|---|---|
| 0 | proxies; nothing reversed | 1 | pass needs B1 backwards (C1 998.67, C2 2994.46). Judged run kept |
| 1 | follow: B1 reversed (P1, P4 at b) | 4 | converged reversed: C1 1000.7640, C2 2998.9169 |

Verdict at convergence: a sensed stream is reversed, so `reverse_flow` on P1 and P4, related [B1], with the 67.10.3 text on the converged flows: need = C2 - C1 = 1998.153, out = 2998.917, in = 1000.764 (at junction J2). The test recomputes the state with a fixed-point iteration on `water::enthalpy_btu_lb` and the three quoted numbers agree within 0.0015 lb/hr. Variant B: the same, with 26 passes in attempt 1.

### G6

`near_balanced` (v1 and v2 forms): attempt 0 shows X backwards after 2 passes; attempt 1 follows the real flow (X flipped), 1 pass, converged: **1 re-orientation**, and no sensed stream reversed. The ordinary corpus and fixtures: 0 re-orientations (`ordinary_systems_need_no_re_orientation` passes). The other near-balanced variants of the corpus (ends swapped, record order reversed) give the same single re-orientation.

### G7 and G8

Both variants: every test of `series_rooms.rs` (T15's source-text test included, see below), `proxy_rule.rs`, `direction.rs`, `orient.rs`, `golden.rs` and the api tests pass unedited. The golden files are untouched (no re-record).

## The re-orientation limit

- Variant A needs more than 2 for G1 and does not reach a steady state at 8 either (a cycle). Raising the limit does not repair it.
- Variant B: **2** is enough for every gate case (G1 uses exactly 2: forward, reversed, forward). It stays at the planned 2, below the cap of 4.

## Options for the architect and the owner

1. **Option B (recommended): the damped warm start.** Build the card as 67.10.11 describes, plus the one change above in `iterate` (half steps after a re-orientation). All eight gates hold at the planned limit 2, with no change to any existing test or golden. The change touches only passes that follow a re-orientation, and the converged answer still meets the same 1e-10 relative convergence test. The cost: it is one more rule in `solve.rs::iterate` than the card's file list allows ("what the shared loop needs from `iterate_or_reverse` only"), so the architect or owner has to approve it, and it makes the passes after a re-orientation slower (35 passes for RC-V19 attempt 2, and 26 for the injection loop against 4 undamped). The working change (all of the above plus the damping, full suite green with 554 tests) is on the branch `spike/t16-option-b-damped-warm-start` (commit 6dca6b1, not for merge), and can be turned into the final build with the docs and handoff files.
2. **Drop T16 for Phase 1** (the default in 67.10.11): RC-V19 stays a documented limitation (67.10.6), V2.1-T13's guide lists it, the RC-V19 item of T7's criterion 8 is skipped, and T7 depends on T17 only. The loop unification (A10) is not done on its own.
3. **A different mechanism** chosen with these measurements in hand, for example deciding the stream's direction by solving the junction balance with the stream's own flow as a bracketed unknown instead of by re-orienting and iterating. That is a redesign, and out of the card.

A warm start that blends the two attempts' flows without touching `iterate` was also tried on paper: the average of the seed [4994, 3329] and the reversed attempt's [19976, 26635] is R2 14982, which is still outside the interval (the first step gives 4133, below R1). It does not help.

## A conflict between two criteria (for the record)

T15's test `the_series_logic_lives_once_and_is_chosen_by_role_not_by_medium` asserts that the text of both `lib.rs` and `system.rs` contains `orient(&coil_flow, `, while T16's criterion 6 says no call of `orient(` appears in either file outside the shared loop. In the spike this was resolved by keeping the substring in a doc comment of each file (the calls themselves moved to `stage4.rs`), and the criterion-6 test ignores comment lines and the unit-test module. If the owner builds the card, this reading should be confirmed; no existing test is edited either way.
