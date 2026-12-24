# T15 tester handoff

Card: `t_9256c371` · branch: `feat/v2-1-1-t15` · base: `4310a17`

A **Duty** checkbox under Preferences → Display → **Values on result cards**, on by default
(PLAN V2.1.1-T15; SPEC R14, R15, R16.3, R31.4).

## Setup

```bash
cd /Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_9256c371
git branch --show-current
# Must print feat/v2-1-1-t15
mkdir -p "$HOME/scratch/t_9256c371/tmp"
export TMPDIR="$HOME/scratch/t_9256c371/tmp"
export NODE_COMPILE_CACHE="$TMPDIR/ncc"
cd ui
npm ci
```

## Full suite (from `ui/`)

```bash
npm test --silent
npm run typecheck
npm run lint
npm run build
```

Expected: **3248 passed, 173 files, 0 failed**; the other three exit 0.

T15 files only: `npm test --silent -- src/prefs src/canvas/nodes src/results/dutyDisplay.test.tsx`.
Expected: **218 passed, 9 files**.

## Browser setup

Start the API before you press Calculate. In terminal 1, from the repo root:

```bash
FLUID_ADDR=127.0.0.1:18715 cargo run -p fluid-api
```

In terminal 2:

```bash
cd ui
FLUID_API_URL=http://127.0.0.1:18715 npm run dev -- --host 127.0.0.1 --port 15715 --strictPort
```

In terminal 3, run the scripted check. `CHROME` must point at whichever headless shell is
installed; this picks the newest one instead of naming a revision:

```bash
REPO=/Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_9256c371
export CHROME="$(find /opt/playwright -type f -name chrome-headless-shell | sort -V | tail -n 1)"
mkdir -p "$HOME/scratch/t_9256c371/pw" "$HOME/scratch/t_9256c371/out"
cd "$HOME/scratch/t_9256c371/pw"
npm init -y && npm install playwright-core
cp "$REPO/docs/tasks/t_9256c371/browser/duty-check.mjs" .
node duty-check.mjs http://127.0.0.1:15715/ "$REPO" "$HOME/scratch/t_9256c371/out"
```

Expected: 12 lines starting with `ok`, none with `FAIL`, exit code 0. Stop both servers with
Ctrl+C afterwards.

## Test cases

Use `schema/examples/v4/valid/rc-s.json` (Open file…), view Airside, then Calculate.
It has coils C1 and C2, rooms R1 to R3 and chiller CH1. All five duties are Cooling.

| # | Input | Exact expected result | Criterion |
|---|---|---|---|
| 1 | Clear the site's storage, reload, open Preferences | "Values on result cards" has Mass flow, Flow, Temperature, Duty, all checked | 1 |
| 2 | Untick Duty | The Duty lines go at once; every number stays | 1, 2 |
| 3 | Reload; open Preferences. Tick Duty; reload again | Unchecked after the first reload, checked after the second | 1 |
| 4 | Untick Duty, press Reset to defaults | Duty is checked | 1 |
| 5 | In `fluid.preferences.v1`, delete `showDuty` and set `units` to `si`; reload. Repeat with `showDuty: "no"` | Duty checked; units still SI | 1 |
| 6 | Toggle Duty, then look at the drawing and undo history | Same drawing, no new undo step, the result stays | 1 |
| 7 | Untick the three numbers, keep Duty | C1, C2, R1, R2, R3 each show only `Duty: Cooling`. Nothing on ducts or duct junctions | 2, 4 |
| 8 | Case 7, switch to Water | Duty on C1 and C2 only, not on CH1 or pipes | 2 |
| 9 | Untick all four | No cards on components or rooms | 2 |
| 10 | A Direct load coil dimmed in Airside, Duty alone | No duty on it | 2 |
| 11 | Case 7, then edit a room's load | Results clear, and the duties go with them | 2 |
| 12 | Case 7, Show results off, then on | Everything hides, then the same Duty lines return. The Duty checkbox stays checked and the result is kept | 3 |
| 13 | All four and Show results off, click C1, then R1 | The Inspector's Results still show `Duty: Cooling` and every value | 3 |
| 14 | Zoom 1: three numbers, then only Flow, then none, with Duty on | See the table below. Duty is centred and never overlaps a number | 4 |

Automated: 1 to 6 in `prefs.test.ts` and `dialog.test.tsx`; 2 and 7 to 12 in
`dutyCard.test.tsx`; 13 in `dutyDisplay.test.tsx`. The browser script covers all but 10 and 11.

### Measured at zoom 1, 10 pt (coil C1; the full set is in `browser/results.json`)

| Numeric lines | Numeric box top to bottom (px) | Duty box top (px) | Centre, numbers / Duty |
|---|---|---|---|
| 3 | 154 to 203.95 | 204 | 592 / 592 |
| 1 | 154 to 171.98 | 172 | 592 / 592 |
| 0 | no box | 154, the normal first line | – / 592 |

The browser rounds the numeric box height down by up to 0.05 px. The script allows 0.5 px.
It also passes at 8, 11 and 16 pt. Pictures: `browser/zoom1-C1-*-lines.png`.

## Existing tests edited (L87), all named in the plan

| Test | Edit | Rule that replaced it |
|---|---|---|
| `prefs.test.ts`: the 44.1 defaults; valid values including the range ends | `showDuty` added to the complete shape | R16.3 |
| `prefs.test.ts`: the invalid-value list | `showDuty` rows added | R15 |
| `prefs.tester.test.ts`: `DEFAULTS` | `showDuty: true` added | R16.3 |
| `dialog.test.tsx`: every select and checkbox; Reset to defaults | Duty added | R15, R16.3 |
| `dutyCard.test.tsx`: every card value unticked | Also unticks Duty | R16.3 |
| `dutyCard.test.tsx`: sits below as many lines as the card shows | Three, two, one and zero lines | R16.3 |
| `dutyCard.test.tsx`: the CSS-text test | Removed; replaced by behaviour checks and the browser measurements | R14 |

No other existing test was edited or failed.

## Edge cases and failure paths

- Browser storage blocked: Duty still toggles for the session (existing store behaviour).
- Junction cards are numeric only and do not follow Duty.
- Zoom 0.5 and 2 are not measured here; T14 owns the three-zoom walk.
