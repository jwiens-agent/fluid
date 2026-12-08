# WIP notes: Plan amend T15 round 1 (card t_81fedd3a)

Paused for the gateway restart. PLAN.md has not been edited yet. These notes record the analysis so far. Delete this file in the final commit.

## Inputs read
- PR #83: review (issuecomment-7520715708), my DESIGN ISSUE (7520830657, Q1–Q3 and rulings 1–6), my CHANGES pointer (7522642337).
- SPEC R19.4, R19.5, R21.3 (signs fixed), R21.6 (the last two bullets are new: the Calculated follower warning, and a Transfer branch judged on real flows), "Planned next" (allow or disallow reverse flow).
- T15 head 239a94b, engine/src/orient.rs: `Kind::{Coil,Source,Free}`. The stage-3 sign check is `f < 0 && kind == Source` → `reverse_flow`, judged on proxies (Transfer text at about line 1141).
- lib.rs `calculate_traced` (water) and system.rs (air) stage-4 loops: a free reversal re-orients; `only_reversals` also re-orients, so that stage 3 can report source reversals on the real flows of that pass.
- No fixture or golden under schema/examples or engine/tests/golden contains `reverse_flow`. Water tests (direction.rs:984, orient.rs:762, api direction_live_binary_tester.rs:559) check only the code, ids P1/P4, related [B1] and the substring "backwards". None pins a number.
- ui/src/units/messages.test.ts:23 has a synthetic "run backwards through it" sample. It is not a real engine template.

## Design decided (to write into §67 and §15)
1. **General classification by declared role.** For each stream: *fixed-flow* (at least one flow-fixing element, a load), *sensed* (no flow-fixing element, but at least one element with an in → out sense: a source, a Transfer room, any future pass-through), or *open* (no element).
2. **Stage 3** solves on proxies and only orients open streams. It never judges a sign: a negative proxy on a sensed stream is not an error, and the stream keeps its drawn sense into stage 4. The proxy-zero rule (owner 12-03, kept by the approved Q1 B text) still applies to every unknown stream.
3. **Stage 4** judges every sign on real flows. A pass with a reversal on an open stream re-orients (today's rule). A pass whose reversals are all on sensed streams is final: `reverse_flow` on the links of the stream, related_ids the sensed elements, real lb/hr quoted. Implementation hint: re-run stage 3 with the pass's flows and `judge_sensed = true`. This is today's `only_reversals` path. The proxy run then has `judge_sensed = false`. lib.rs needs a one-line change; water goldens stay byte-identical because no fixture has `reverse_flow`.
4. **Water effect.** A source stream whose proxy is negative but whose real flow is positive now solves, as in v1. This follows R19.5, and the card says "whatever kinds of element sit on it". Edit the §15.2 exception text.
5. **New general reverse message (R19.5).** It names the elements and the tail junction (in drawn sense), with in/out totals: "At {J} the other links take out X but bring in only Y …". It replaces the 67.3 Transfer text ("Reconnect the ducts" is wrong advice).

## Reference cases to add (series_rooms_ref.py / .out.txt)
- RC-V16, the reviewer's three-stream case: DJ1→C1→R1→DJ2, DJ2→R2→DJ1, DJ2→R3(T)→DJ1. R1 12000@65 cooling, R2 16000@85, R3 Transfer 1000@68. m1·cp = 1200, m2·cp = 800, m3·cp = 400, so R3 = 400/cp = 1664.73 forward and returns 67.5. The miss is exactly 0.5, under the 0.5 + 1e-9 threshold, so there is no warning. The DJ1 mix is 79.1667 and the C1 load is 29000.
- RC-V17, the owner's example (reversed): the same layout with R2 30000@85. m2·cp = 1500 > 1200, so R3 = −300/cp = −1248.55. This gives `reverse_flow` on R3's ducts, related [R3].
- RC-V18, Q2(b): a tiny ring stream. A Calculated follower cooling @102 at a 72 F inlet, with the stream about 1.00 CFM and its need about 1.49 CFM, returns about 116.7 and gets `room_setpoint_missed` (lead "it carries … CFM, the flow Room {g} sets", field parameters.airflow_mode, related [g]).
- Optional RC-V19 (known limitation): equal room loads (R2 12000@85 in the RC-V16 layout) give equal proxies of 600/600, so R3 gets a proxy zero → `zero_flow`, although its real flow is 2497 forward.

## R19.4 audit list (draft)
- L45 lead-in: recast by role. Walk upstream through pass-through elements (neither load nor source); the rule applies to a load whose flow rule targets an outlet state. It is general and stays in T15 (key the walk on role, not `is_transfer`).
- 67.2.9: put `flow_undetermined` on the pass-through elements by role. Rule 2 (drop the other undetermined issues) is a reporting heuristic; keep it.
- 67.2.6: warn on every room whose return misses by more than 0.5 F. A governor never misses, so the mode condition goes away (Q2 b).
- Stage-3 proxy sign: removed (above).
- Proxy zero on air (proxies Q/20 are not proportional to real flows): a KNOWN LIMITATION. Propose a follow-up (judge sensed streams' zero on real flows, or seeded real proxies). It touches the owner's 12-03 ruling, so it is an owner question on the PR, not T15.
- series_rule WithinTolerance (per pass, water v1) vs MustMatch (at convergence): two timings by role. Known limitation kept for L3; propose unifying later.
- 58.4 Air side coils in series (SPEC R23.4): a SPEC-mandated kind rule. Record it with a Phase-2 proposal.
- Message wording per kind/medium (55.4) and the 58.2 coil_no_air_flow mapping: a reporting layer; detection is general. Compliant.
- Early-pass transient reversal on a sensed stream ends the calculation (risk). Phase 2 signed-flow thermal removes it.

## Phase 2 note (allow reverse flow)
The policy is one point: the sensed-reversal judgment in stage 4. Under Allow, a sensed stream is oriented like an open one from real flows, and each element declares its reverse behaviour (pass-through: symmetric; load: never reversed). The stage-2 `direction_conflict` and `node_no_outlet/inlet` checks become policy checks too.

## Still to do
Write the §67 and §15 edits, update the reference script and outputs, list the T15 fix round items (rulings 1, 2, 4, 5, 6, the AC4 split, Q1 B, Q2 b), open the PR, then complete the card.
