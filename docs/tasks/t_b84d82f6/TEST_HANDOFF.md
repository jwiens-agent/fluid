# TEST_HANDOFF — V2.1.1-T6 (card t_b84d82f6), branch `feat/v2-1-1-t6`

## Setup
```
git fetch origin && git checkout feat/v2-1-1-t6
cd ui
npm ci
```

## Full suite
`npx vitest run` → expected **2801 passed, 0 failed** (650 suites; the count may differ by a few if the base moves). Also `npx tsc -b`, `npx eslint .` and `npm run build` must be clean. CI gate: `ci` and `portability (windows)` green; macOS ignored.

## Test cases
| # | Test | Expected | Criterion |
|---|------|----------|-----------|
| 1 | `npx vitest run src/model/migrate.v4.test.ts` | 80 pass. Every v1/v2/v3 fixture opens, is migrated, validates against the v4 schema and has no `mode`. Direct load coils have no `airside`; Air side coils keep theirs. Cooling → +Q, heating → −Q; 0 stays +0. | 1, 2 |
| 2 | `npx vitest run src/inspector/signedLoads.test.tsx` | 8 pass: no Mode in any Inspector; room −5000 commits −5000; room 0 accepted; Direct load 0 refused with `Must not be 0.`; help texts word for word; L86 defaults. | 3, 5 |
| 3 | `npx vitest run src/storage/persistence.v4.test.tsx` | 2 pass: saved file has `"version": 4`, validates, reopens identically; an autosaved v3 drawing reopens as v4. | 4 |
| 4 | Self-connected example: in `migrate.v4.test.ts`, "self-connected-pipe.json loads without a crash" | Passes. | owner case |
| 5 | Browser: `cd ui && npm run dev`; follow OWNER_GUIDE manual checks 1–8 | Each expected result holds. In 8, Open file on `schema/examples/v4/engine-invalid/self-connected-pipe.json` loads with PSELF as a loop, and (engine started with `cargo run -p fluid-api` in a second terminal) Calculate shows an `invalid_pipe` error, not a crash. | all |

## Edge cases and failure paths
- A v4 file with `mode` on a room, a Direct load coil or an Air side coil is refused (`schema/examples/v4/invalid/*-with-mode.json`).
- A v4 Direct load coil with `load_btu_hr` 0 is refused (`direct-load-load-zero.json`). A Direct load with `airside` is refused.
- `Unsupported drawing version 5. Expected 1, 2, 3 or 4.` for version 5.
- `coil-without-position.json` is refused with "Coil C1 has no Water view position…" (T8 scope, by design).
- File Open is strict: there is no route repair. The four fixed v4 examples open because their routes were corrected.
- The geometric pass keeps duct ends off unplaced coils (T9): switching a Direct load coil to Air side leaves its duct ends open.
- Windows/CRLF: the new tests read JSON only; no line-ending sensitive comparisons.

## For the reviewer
- The v4 schema trips ajv `strictTypes` and `strictRequired`; the UI relaxes both for v4 (`checkDrawing.ts`). Schema *definitions* and `engine/` are unchanged; six example files had route-only edits (four v4, two v3/invalid; see F5).
- Edited existing tests are listed in OWNER_GUIDE.md under L87.

## Fix round 1 (architect comment 7738774357)
Setup: `cd ui && npm ci`. Full suite: `cd ui && npx vitest run` — expected 154 files, 2957 tests pass. `npx tsc --noEmit -p .` and `npx eslint src` are clean.

| # | Test | Command | Expected |
|---|------|---------|----------|
| F1 | An unplaced coil stays unplaced (rename, single and multi parameter edit, Water-view move and merge). C1 has no `airside`, is not in the Airside viewDoc, D1.a and D6.b stay open. | `npx vitest run src/t6.round1.test.ts -t "unplaced"` | 6 pass. With `git stash push ui/src/model/ops.ts ui/src/model/views.ts ui/src/model/clipboard.ts` they fail (4 fail). |
| F2 | (a) every `v4/valid` and `v4/engine-invalid` file opens with plain `parseDrawing` and keeps every pipe/duct end (D1.a, D6.b of coil-without-airside open by design). Exempt: coil-without-position, coil-unplaced-water (T8), duplicate-id-across-networks (invalid), and the ends of duct-end-at-chiller and pipe-end-at-room that the geometric pass rewrites (named in `connect.compat.test.ts`). The exempt files are asserted refused where they are refused. (b) v2 geometry-invalid is refused, no prompt, drawing unchanged. (c) ac5-two-rooms and self-connected-pipe open; PSELF keeps a=B1 out, b=B1 in. | `npx vitest run src/storage/fileio.round1.test.tsx` | all pass |
| F3 | Independent AC1 over `valid`, `v2/valid`, `v2/engine-invalid`, `v3/valid`, `v3/engine-invalid`: expected values read from the original JSON, no `migrate*` call. Load sign, other parameters, ids, types, ends; asserts >10 files and >10 loads checked; the only allowed refusal is v3 duplicate-id. | `npx vitest run src/t6.round1.test.ts -t "independent AC1"` | pass |
| F4 | Mutants: in `ui/src/model/migrate.ts` (a) line 107 `: q` to `: q * 2`; (b) line 107 `0 - q` to `q`; (c) line 131 `dt_f: p.dt_f,` removed. Restore after each. | `npx vitest run src/t6.round1.test.ts` | each mutant fails the AC1 test (32, 26 and 23 failures). |
| F5 | The only changes in schema and engine are the four routes. | `git diff origin/main -- schema/examples/v4/results engine api` | empty. `git diff --stat 73ecda0 -- schema` lists only route changes: the four v4 files plus `v3/invalid/coil-without-airside.json` and `v3/invalid/room-load-zero.json` (the engine test `contract_v4` requires them to equal the v4 files). `cargo test -q` passes. |
| F6 | `connect.compat.test.ts` now also lists D1.a and D6.b of `v4/valid/coil-without-airside.json` (open by design, 70.1.3). | `npx vitest run src/model/connect.compat.test.ts` | pass |

Also changed: `ops.ts` (`makeComponent` no longer invents `airside`; new `withInterimAirside` used for palette placement, paste, Direct load to Air side switch via `setCoilType` and `updateParameters`), `views.ts` (`withAirside` only for new coils or coils that were not Air side), `checkDrawing.ts` and `fileio.ts` (repair removed).

## Fix round 2 (architect comment 7739789817)
> **R2-1 and R2-3 changed in V2.1.1-T8 (card t_ba1e2d6e, L87).** The pasted coil has no `airside` (no interim copy), and only `duplicate-id-across-networks` is still refused.

Tests and docs only. `git diff a6c777a --name-only` lists only `ui/src/t6.round1.test.ts`, `ui/src/storage/fileio.round1.test.tsx` and `docs/tasks/t_b84d82f6/**`.

| # | Test | Input | Expected |
|---|---|---|---|
| R2-1 | Paste (t6.round1.test.ts) | Load `v4/valid/coil-without-airside.json`, Water view, copy C1, paste at (40,40) | C1 still has no `airside` and is not in the Airside `viewDoc`; the pasted coil has `airside.position` equal to its `position` (interim 70.1.5 copy; T8/T13 will change it) |
| R2-2 | fileio.round1 F2(a) | Open every v4 valid and engine-invalid example except the three refused | Pipe and duct ID lists equal the raw file; every end equals the raw file, except D1.a and D6.b open in coil-without-airside, `duct-end-at-chiller` D1.a = `{C1,out}` and `pipe-end-at-room` P1.b = `{J1}` (L91) |
| R2-3 | fileio.round1 refusal | `coil-without-position`, `coil-unplaced-water`, `duplicate-id-across-networks` | refused (T8 interim; T8 interim; 16.15) |
| R2-4 | t6.round1 independent AC1 | Every v1, v2, v3 valid and engine-invalid example | Ordered pipe and duct ID lists equal; v1 `from`/`to` equal v4 `a`/`b`; `a` and `b` compared independently; only the two named L91 triples in `v3/engine-invalid` are exempt (`exempt` count is 2) |
| R2-5 | Mutants | See TEST_REPORT.md | each mutant makes `t6.round1.test.ts` fail |

Commands (in `ui/`): `npx vitest run` gives 154 files and 2958 tests passed. `npx tsc --noEmit -p .` and `npx eslint src` are clean.

Fix round 3 (docs only): OWNER_GUIDE line 41 and the PR body now use the architect's wording (palette or paste; the copied original stays unplaced). This file already agreed (R2-1). No code or test changes; test counts are unchanged from round 2.
