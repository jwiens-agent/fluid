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
| 5 | Browser: `cd ui && npm run dev`; follow OWNER_GUIDE manual checks 1–8 | Each expected result holds. In 8, Open file on `schema/examples/v4/engine-invalid/self-connected-pipe.json` loads, and Calculate shows an engine error, not a crash. | all |

## Edge cases and failure paths
- A v4 file with `mode` on a room, a Direct load coil or an Air side coil is refused (`schema/examples/v4/invalid/*-with-mode.json`).
- A v4 Direct load coil with `load_btu_hr` 0 is refused (`direct-load-load-zero.json`). A Direct load with `airside` is refused.
- `Unsupported drawing version 5. Expected 1, 2, 3 or 4.` for version 5.
- `coil-without-position.json` is refused with "Coil C1 has no Water view position…" (T8 scope, by design).
- Route repair only happens in File > Open; `parseDrawing(json)` with no option still refuses diagonal or off-connector routes.
- The geometric pass keeps duct ends off unplaced coils (T9): switching a Direct load coil to Air side leaves its duct ends open.
- Windows/CRLF: the new tests read JSON only; no line-ending sensitive comparisons.

## For the reviewer
- The v4 schema trips ajv `strictTypes` and `strictRequired`; the UI relaxes both for v4 (`checkDrawing.ts`). `schema/` and `engine/` are untouched.
- Edited existing tests are listed in OWNER_GUIDE.md under L87.
