# RC-V19 sweep (architect, card t_caef2464)

This is evidence for PLAN 67.10.12 (Q-V2.1-16) and the gate definition for the V2.1-T18 placeholder. It is not production code and CI does not run it (`docs/**` is ignored).

- `zz_arch_probe.rs.txt`: the probe test. To run it, copy it to `engine/tests/zz_arch_probe.rs` on a checkout of `spike/t16-option-b-damped-warm-start` (6dca6b1), because it needs that branch's `stage4.rs` and `schema/examples/v3/valid/rc-v19-transfer-branch-seed-reversed.json`.
- `instrument.diff`: temporary instrumentation for that checkout. It reads the damping factor (`ZZ_DAMP`), the re-orientation limit (`ZZ_LIM`) and damping on every pass (`ZZ_ALL`) from the environment, and records per-attempt traces. Apply it with `git apply`.
- `sweep_output.txt`: the output of `cargo test -p fluid-engine --test zz_arch_probe sweep_rc_v19_family -- --nocapture` (2026-12-08, rustc 1.100.1, Linux arm64).

Variants in the output:
- `A 1.0 lim2` is the 67.10.11 mechanism as written.
- `B 0.5 lim2` is the developer's Option B.
- `0.5 lim4`, `0.75 lim2` and `0.25 lim4` vary the factor and the limit.
- `ALL 0.5 lim2` damps every pass, first attempts included, so it changes golden digits.

Keys read `<truth> reoriented=<bool> <outcome>`:
- `rev`: the closed form gives m_R3 ≤ 0.
- `fwdOK`: a valid forward state exists.
- `fwdBad`: m_R3 > 0, but a room check fails at the forward state.
- `ok+w`: `ok` with a warning.

The probe's classification uses cp = 0.2403. PLAN 67.10.12 gives the exact closed form (cp_a = 0.240278972) and the class table.
