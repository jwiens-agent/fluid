// Fix round 1 of V2.1.1-T6: an unplaced coil stays unplaced when edited (R25.4, 70.1.3),
// File Open stays strict, and an AC1 check that does not use the migration under test.
import { readdirSync, readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { parseDrawing } from "./model/checkDrawing";
import type { CoilComponent, SystemDescription } from "./model/schema";
import { unplacedCoils, viewDoc } from "./model/views";
import { EMPTY_DOC, useFluidStore } from "./store";

const st = () => useFluidStore.getState();
const root = `${process.cwd()}/../schema/examples`;
const raw = (p: string): unknown =>
  JSON.parse(readFileSync(`${root}/${p}`, "utf8"));

function loadUnplaced(): void {
  const r = parseDrawing(raw("v4/valid/coil-without-airside.json"));
  if (!r.ok) throw new Error("coil-without-airside.json did not open");
  st().resetDocument(EMPTY_DOC);
  st().loadDocument(r.doc);
}

function expectStillUnplaced(): void {
  const d: SystemDescription = st().doc;
  const c1 = d.components.find((c) => c.id === "C1") as CoilComponent;
  expect(c1).toBeDefined();
  expect(c1.airside).toBeUndefined();
  const air = viewDoc(d, "airside") as unknown as {
    components: { id: string }[];
  };
  expect(air.components.map((c) => c.id)).not.toContain("C1");
  expect(d.ducts.find((x) => x.id === "D1")?.a).toBeUndefined();
  expect(d.ducts.find((x) => x.id === "D6")?.b).toBeUndefined();
}

beforeEach(() => st().resetDocument(EMPTY_DOC));

describe("fix round 1: an unplaced coil stays unplaced when edited", () => {
  it("loads with C1 unplaced and D1.a, D6.b open", () => {
    loadUnplaced();
    expectStillUnplaced();
  });

  it("rename keeps C1 unplaced", () => {
    loadUnplaced();
    st().rename("C1", "renamed");
    expect(st().doc.components.find((c) => c.id === "C1")?.name).toBe(
      "renamed",
    );
    expectStillUnplaced();
  });

  it("a parameter edit (single and multi) keeps C1 unplaced", () => {
    loadUnplaced();
    st().updateParameters("C1", { leaving_air_temp_f: 101 });
    expect(
      (st().doc.components.find((c) => c.id === "C1") as CoilComponent)
        .parameters,
    ).toMatchObject({
      leaving_air_temp_f: 101,
    });
    expectStillUnplaced();
    st().updateParametersMany(["C1", "C2"], { leaving_air_temp_f: 102 });
    expect(
      (st().doc.components.find((c) => c.id === "C1") as CoilComponent)
        .parameters,
    ).toMatchObject({
      leaving_air_temp_f: 102,
    });
    expectStillUnplaced();
  });

  it("moving C1 in the Water view keeps it unplaced", () => {
    loadUnplaced();
    const before = st().doc.components.find((c) => c.id === "C1")!.position;
    st().setView("water");
    st().select("C1");
    st().moveSelection({ x: 0, y: 2 });
    const after = st().doc.components.find((c) => c.id === "C1")!.position;
    expect(after).toEqual({ x: before.x, y: before.y + 2 });
    expectStillUnplaced();
  });

  it("a Water-view merge of another coil keeps C1 unplaced, and C2 keeps its airside", () => {
    loadUnplaced();
    st().setView("water");
    st().select("C2");
    st().moveSelection({ x: 0, y: 2 });
    expectStillUnplaced();
    expect(
      (st().doc.components.find((c) => c.id === "C2") as CoilComponent).airside,
    ).toBeDefined();
  });

  // L87 (R20.3 → R25.3, 70.1.5): V2.1.1-T8 removed the interim copy, so the pasted coil is placed in the
  // Water view only and waits in the Airside "Coils (n)" tab. T13 (70.5.3) adds the full paste rules.
  it("pasting C1 in the Water view leaves C1 unplaced; the pasted coil is unplaced in Airside too", () => {
    loadUnplaced();
    st().setView("water");
    st().setSelection(["C1"]);
    st().copy();
    const before = st().doc.components.map((c) => c.id);
    st().paste({ x: 40, y: 40 });
    const added = st().doc.components.filter((c) => !before.includes(c.id));
    expect(added).toHaveLength(1);
    const pasted = added[0] as CoilComponent;
    expect(pasted.position).toEqual({ x: 40, y: 40 });
    expect(pasted).not.toHaveProperty("airside");
    const c1 = st().doc.components.find((c) => c.id === "C1") as CoilComponent;
    expect(c1.airside).toBeUndefined();
    const air = viewDoc(st().doc, "airside") as unknown as {
      components: { id: string }[];
    };
    expect(air.components.map((c) => c.id)).not.toContain("C1");
    expect(air.components.map((c) => c.id)).not.toContain(pasted.id);
    expect(unplacedCoils(st().doc, "airside").map((c) => c.id)).toEqual(["C1", pasted.id]);
  });
});

describe("independent AC1: expected values come from the original JSON, not from migrate*", () => {
  const dirs = [
    "valid",
    "v2/valid",
    "v2/engine-invalid",
    "v3/valid",
    "v3/engine-invalid",
  ];
  type J = Record<string, unknown>;
  let loads = 0;
  let opened = 0;
  let exempt = 0;
  // The only named exceptions: the two L91 ends (owner-confirmed, 70.3.5) rewritten by the geometric pass.
  const L91 = [
    {
      file: "v3/engine-invalid/duct-end-at-chiller.json",
      obj: "D1",
      end: "a",
      expect: { id: "C1", port: "out" },
    },
    {
      file: "v3/engine-invalid/pipe-end-at-room.json",
      obj: "P1",
      end: "b",
      expect: { id: "J1" },
    },
  ];

  for (const dir of dirs) {
    const files = readdirSync(`${root}/${dir}`).filter(
      (f) => f.endsWith(".json") && !f.startsWith("._"),
    );
    for (const f of files) {
      it(`${dir}/${f}: loads, parameters, ids, types and pipe ends are carried over`, () => {
        const orig = raw(`${dir}/${f}`) as J;
        const r = parseDrawing(orig);
        // The one refusal is a duplicate id (16.15). Any other refusal fails the test, so a broken
        // migration cannot hide by making a file unreadable.
        if (!r.ok)
          return expect(`${dir}/${f}`).toBe(
            "v3/engine-invalid/duplicate-id-across-networks.json",
          );
        opened++;
        const v4 = JSON.parse(JSON.stringify(r.doc)) as J;
        for (const arr of ["components", "rooms"] as const) {
          const before = (orig[arr] ?? []) as J[];
          const after = (v4[arr] ?? []) as J[];
          expect(after.map((x) => x.id)).toEqual(before.map((x) => x.id));
          for (const o of before) {
            const n = after.find((x) => x.id === o.id)!;
            expect(n.type).toEqual(o.type);
            const op = o.parameters as J;
            const np = n.parameters as J;
            expect(np.mode).toBeUndefined();
            const isLoad = "load_btu_hr" in op && op.coil_type !== "air_side";
            for (const [k, v] of Object.entries(op)) {
              if (k === "mode") continue;
              if (k === "load_btu_hr" && isLoad) {
                const q = v as number;
                expect(np[k]).toBe(op.mode === "heating" ? -q : q);
                loads++;
              } else expect(np[k], `${o.id}.${k}`).toEqual(v);
            }
          }
        }
        for (const arr of ["pipes", "ducts"] as const) {
          const before = (orig[arr] ?? []) as J[];
          const after = (v4[arr] ?? []) as J[];
          expect(
            after.map((x) => x.id),
            `${dir}/${f} ${arr} ids`,
          ).toEqual(before.map((x) => x.id));
          for (const o of before) {
            const n = after.find((x) => x.id === o.id)!;
            // v1 pipes store from/to; v2 and v3 store a/b. a and b are compared independently,
            // and an end that is absent in the original must be absent in v4.
            const v1 =
              arr === "pipes" && o.a === undefined && o.from !== undefined;
            for (const [end, key] of [
              ["a", v1 ? "from" : "a"],
              ["b", v1 ? "to" : "b"],
            ] as const) {
              const named = L91.find(
                (e) =>
                  e.file === `${dir}/${f}` && e.obj === o.id && e.end === end,
              );
              const want = named ? named.expect : o[key];
              if (named) exempt++;
              expect(n[end], `${dir}/${f} ${o.id}.${end}`).toEqual(want);
            }
          }
        }
      });
    }
  }

  it("checked a non-zero number of loads over a non-zero number of files", () => {
    expect(opened).toBeGreaterThan(10);
    expect(loads).toBeGreaterThan(10);
    expect(exempt).toBe(2);
  });
});
