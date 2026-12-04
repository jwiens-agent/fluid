# P3-T7 TEST_REPORT (tester, round 1)

PR #48, developer commit 94c8802. Tester added only `docs/tasks/t_9987fe6e/tester/browser-check.mjs` and this report. No application code touched.

## Commands
- `cd ui && npm run lint && npm run typecheck && npm test && npm run build` -> lint/typecheck clean; **70 files, 1463 tests passed**; build OK (matches handoff).
- `npm run build` then `npx vite preview --port 4291`; `cd /tmp/pw && BASE=http://localhost:4291/ CHROMIUM=/opt/playwright/chromium-1255/chrome-linux-arm64/chrome node docs/tasks/t_9987fe6e/tester/browser-check.mjs` -> **ALL PASSED** (real headless Chromium, drawing ac5-bent.json).

## Real Chromium cases (all PASS)
- M1 two segments of one pipe (P2:1, P2:3): drag moves, halos unchanged, one Ctrl+Z restores exactly.
- M2 segments on different pipes (P2:1, P5:1): both pipes move, selection unchanged, one undo.
- M3 mixed selection (2 segments + component C1 + junction J2): pressing a segment, the component, and the junction in turn: C1 and J2 each move +2, unselected C2 does not move, selection unchanged, one undo restores.
- M4 click without movement on a selected component -> only it selected; on a selected segment -> only it; doc unchanged.
- M5 Esc mid-drag (plain, and with Ctrl held): doc unchanged, no notice, a following Ctrl+Z is a no-op (no extra undo step).
- M6 two drags = two undo steps.

## Unit cases
Developer's 15 cases in `mixedSelection.test.tsx` all pass (covering handoff cases 1-12, including refused move 1,000,001 showing the notice and leaving the doc unchanged, and gesture cleared mid-drag).

## Acceptance criteria coverage
All five card requirements covered: mixed drag keeps selection (M1-M3, unit 1-3); click-without-move selects one (M4, unit 4); one drag = one undo (M1-M3, M6); R-VALID refused move (unit 12, unit test only, not reachable by mouse); Esc/undo cancel (M5, unit 10-11). Uncovered: none.

## Notes on the handoff
- A junction's centre is covered by pipe hit paths (the top element at J2's centre is a `pipe-hit` path), so a click there hits a pipe segment. My script clicks an off-centre point on the junction. Observed behaviour, not a change by this PR; flagged only.
- Handoff said "Drag past ±1,000,000 not practical by mouse"; fine, covered by unit test.
- Handoff otherwise accurate and followable.

## CI
See final verdict (recorded after push).
