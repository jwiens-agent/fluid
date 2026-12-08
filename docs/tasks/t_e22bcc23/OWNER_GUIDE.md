# Owner guide: V2.1-T4 Contract v3 (schemas, model, codes, interim)

Card: t_e22bcc23. Branch: `feat/v2-1-t4-contract-v3`. **This changes the contract, so it needs your approval before merge.**

## What this is, in plain words

The tool talks to its calculation engine through a fixed document format. So far there were two formats (version 1 and version 2) and they only describe the water side: boilers, chillers, coils, pipes. This card adds **version 3**, which can also describe the **air side**: rooms, ducts and duct junctions, and a second kind of coil.

It adds the format, the checks and the new error codes. It does **not** add the air calculation yet. That arrives in later cards (V2.1-T6 and T7). Until then, any v3 drawing that actually uses the air side is refused with a clear "not available yet" message (see "What a v3 drawing with a room returns").

## What v3 adds

1. **Three new lists** in the document: `rooms`, `duct_nodes` (duct junctions) and `ducts`. They must be present, but may be empty.
2. **Two new fields on every coil:**
   - `airside`: where the coil sits on the Airside drawing (and its air-port layout).
   - `parameters.coil_type`: either `direct_load` (today's coil: a load and a temperature drop) or `air_side` (a rated coil with a leaving-air temperature, a rating point, a configuration and flow exponents).
3. **An optional maximum water flow on Air side coils**, `max_water_gpm` (your decision on open question 2). If it is left out, the limit is 2 × the nominal water flow. If it is set, it must be above 0, and at least the nominal water flow. `null`, 0 and negative values are refused.
4. **New result kinds** for the air side: `room`, `duct_junction`, `duct`, and an `air_side` block on an Air side coil. These exist in the format and the code but nothing produces them yet.
5. **Result envelope `version: 3`** for v3 requests.

## The six new error codes and their messages

All six are errors. They appear only in the v3 result schema. **No engine path raises them yet** (V2.1-T6 and T7 do), so there is nothing to see in this build; the codes and the schema are what you approve here. The messages below are the wording in the plan (docs/PLAN.md section 58), so you can judge them now.

| Code | When | Message (plan wording) |
|---|---|---|
| `setpoint_wrong_side` | a room's supply air, or a coil's leaving-air setpoint, is on the wrong side of the air | "Coil C1: it is set to heating with a leaving air temperature of 60.0 F, but the air entering it is already 72.0 F. …" (room wording is written in T7) |
| `room_dt_too_small` | a room's air temperature difference is under 0.1 F | wording written in T7 |
| `coil_capacity_exceeded` | an Air side coil cannot reach its setpoint even at its maximum water flow | "Coil C1: even at its maximum water flow of 20.00 GPM (2 × nominal) it can only heat the air to 116.1 F, short of its 120.0 F leaving air temperature. Raise the supply water temperature, increase the nominal capacity or the maximum water flow, or lower the setpoint." (with `max_water_gpm` set it says "(set on the coil)") |
| `coil_water_temp_unusable` | the entering water cannot heat or cool the air to the setpoint | "Coil C2: its entering water is 58.0 F, which cannot cool the air to its 55.0 F leaving air temperature. Lower the chilled water temperature or raise the leaving air temperature." |
| `coil_no_air_flow` | an Air side coil has no duct, or no room on its air loop | wording written in T6/T7 |
| `airside_coils_in_series` | two or more Air side coils share one water stream | "Coil C2: it is in series with Air side coil C1 on the water side. Air side coils in series are not supported yet; put them in parallel." |

With the new codes there are 32 in total: 29 errors and 3 warnings.

## v1 and v2 drawings and results are unchanged

- A v1 or v2 drawing returns exactly the same result as before, still with `version: 2`. The golden test (from T1) compares every v1 and v2 fixture byte for byte, and passes without any change to the golden files.
- The v2 result schema keeps its 26 codes. A v1 or v2 request can never produce a new code.
- Migration: a v2 drawing turned into v3 (every coil becomes `direct_load`, three empty air lists, nothing else touched) gives the **same numbers and issues**, only with `version: 3` on the result. A test checks this for every v1 and v2 fixture.
- Only one number changes in the API: `GET /api/v1/health` now says `schema_version: 3` (the newest request version accepted; it was 2).
- A document with `version: 4` (any version other than 1, 2 or 3) is `unsupported_version`: "This engine understands system description versions 1, 2 and 3, but the document says version 4. Set `version` to 3." A v2-shaped document gets it in a `version: 2` result; a v3-shaped one in a `version: 3` result (HTTP 200). A body neither shape can read (for example a v1-shaped one labelled 4) stays one `schema_violation`.
- Golden comparisons are byte-exact on Linux and macOS. On Windows only, floats are compared with a 1e-12 relative tolerance (`golden.rs` and `contract_v3.rs`).

## What a v3 drawing with a room returns for now (the interim)

- **A v3 drawing with no air objects** (no rooms, ducts, duct junctions, and all coils `direct_load`) calculates through today's water code. You get the normal result with `version: 3`.
- **A v3 drawing with a room, a duct, a duct junction or an Air side coil** returns `status: "invalid"`, with no numbers, and one `invalid_parameter` error on **each** such object. For a room:

  > Room R1: the Airside calculation is not available in this build yet. Remove the Airside objects to calculate the water side.

  For an Air side coil the message starts "Coil C1: it is an Air side coil, but the Airside calculation is not available in this build yet. …". This is an interim gap, not a defect: T6 and T7 remove it.
- While in the interim, the engine also reports the simple input mistakes it can already see: an id used twice across the six lists (`duplicate_id`), a pipe or duct end on the wrong network (`invalid_port`), and bad numbers on Air side coils and rooms (`invalid_parameter`), including a `max_water_gpm` below the nominal water flow.

## How to run it on the Mac and what to look at

From the repo folder on this branch (`feat/v2-1-t4-contract-v3`):

1. `cargo test --workspace` should end with 367 tests passed and none failed.
2. Start the API: `cargo run -p fluid-api` (listens on 127.0.0.1:8080). In another terminal:
   - `curl -s localhost:8080/api/v1/health` shows `"schema_version":3`.
   - `curl -s -X POST --data-binary @schema/examples/v3/valid/water-only.json localhost:8080/api/v1/calculate` shows `"version":3`, `"status":"ok"` and the same numbers as the v2 single loop.
   - `curl -s -X POST --data-binary @schema/examples/v3/valid/rc-s.json localhost:8080/api/v1/calculate` shows `"version":3`, `"status":"invalid"`, `"results":{}` and the "not available in this build yet" message on C1, C2, R1, R2, R3, DJ1, DJ2 and D1 to D8.
   - `curl -s -X POST --data-binary @schema/examples/v2/valid/single-loop.json localhost:8080/api/v1/calculate` shows `"version":2`, as before.
3. Stop the API with Ctrl-C.

## Manual checks

| Check | Expected |
|---|---|
| Post `schema/examples/v3/invalid/max-water-gpm-null.json` | HTTP 422, `schema_violation` naming `parameters.max_water_gpm` |
| Post `schema/examples/v3/invalid/max-water-gpm-zero.json` | HTTP 200, `invalid`, an `invalid_parameter` on C1, field `parameters.max_water_gpm` |
| Post `schema/examples/v3/engine-invalid/max-water-below-nominal.json` | `invalid_parameter` on C1: "Coil C1: its maximum water flow of 11.00 GPM is below its nominal water flow of 12.00 GPM. Enter at least the nominal flow, or clear the field to use 2 × nominal." |
| Post `schema/examples/v3/invalid/missing-rooms.json` | HTTP 422, one `schema_violation`, result `version: 3` |
| Change `"version": 2` to `4` in `v2/valid/single-loop.json` and post it | HTTP 200, result `version: 2`, one `unsupported_version` with "versions 1, 2 and 3" |
| Change `"version": 3` to `4` in `v3/valid/water-only.json` and post it | HTTP 200, result `version: 3`, one `unsupported_version` with "versions 1, 2 and 3" |

## Files worth reading, in order

1. `docs/SCHEMA.md`, section 8 "Version 3": the contract in words (request, result, codes, interim, migration, fixtures).
2. `schema/system-description.v3.schema.json`: the new request format.
3. `schema/calculation-result.v3.schema.json`: the new result format and the 32 codes.
4. `engine/src/drawing.rs`: the v3 model, the migration `from_v2` and the interim calculation.
5. `engine/src/result.rs`: the six codes and the new result kinds.
6. `engine/src/lib.rs`: where a request is sent to the v1/v2 path or the v3 path, and the new "1, 2 and 3" text.
7. `engine/tests/contract_v3.rs`: the new tests (fixtures against both schemas, codes, compatibility with every v1/v2 fixture and the golden files, the interim).
8. `schema/examples/v3/`: the fixtures, including the RC-S drawing.

## Known limits and things not tested

- **No air calculation yet.** Everything in the "interim" section above. The six new codes and the air result kinds are defined and tested in the schema and types, but no code path raises or fills them yet. `results/air-kinds-shape.result.json` is a shape example whose numbers are illustrative, not engine output.
- **`engine/src/solve.rs` was touched** (exception granted by the architect; one match arm for the new result kinds) although it is not in the T4 file list: adding result kinds forces that match to be exhaustive. No behaviour changed.
- **`api/tests/http.rs` line 150 test** (exception granted by the architect; `domain_errors_are_200_invalid`) also used version 3 as its "unsupported version" example. The plan's section 59.6 lists only line 74 of that file, so this edit is **outside the listed lines**; it has to change (version 3 is now valid) and it is in a file the card allows. Flagged so you can see it.
- **Not run in this card:** the UI (T8 onwards) and CI on GitHub; the tester does the live API check (AC7) and CI.
- Error messages quote the plan. The three that say "wording written in T6/T7" are not fixed yet.
