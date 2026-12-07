# TEST_REPORT: P3.2-T2 Units conversion module (t_e1f4c8cd)

Tester files: `ui/src/units/units.tester.test.ts` (8 cases), `ui/src/units/messages.tester.test.ts` (4 cases). All 12 pass.

Cases: temperatures (180 F=82.2222 C, 32->0, -40, 250->121.1111); dT (20 F=11.1111 K); load (60,000 BTU/hr=17.5843 kW); flows (1 gpm=0.0630902 L/s, 1 lb/hr=0.000125998 kg/s); IP identity; SI->IP->SI round trip (2,500 seeded values, timeout 30_000); limits shown in SI (0.0 C, 121.1 C); input/parse; message range+got, flows/load, dT vs absolute, ids/percent/`5F` untouched and IP unchanged.

Commands (in ui/): `npx vitest run src/units` -> 4 files, 56 passed. `npm run lint && npm run typecheck && npm test && npm run build` -> clean; 77 files, 1568 passed; build ok.

Acceptance criteria AC1-AC5 all covered (developer tests plus tester tests). Uncovered: none. Handoff: accurate and followable.
CI: see verdict.
