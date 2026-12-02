// Independent tester coverage for T8 (card t_2ac31234), via public entry points only.
import { readdirSync, readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020";
import { beforeEach, describe, expect, it } from "vitest";
import { isValidConnection } from "./model/connections";
import { nextId } from "./model/ids";
import type { CalculationResult } from "./model/schema";
import type { SystemDescription } from "./model/schemaV1";
import { deserialize, serialize } from "./model/serialize";
import { useFluidStore } from "./store";

const schemaDir = `${process.cwd()}/../schema`;
const validate = new Ajv2020({ strict: true, allErrors: true }).compile(
  JSON.parse(
    readFileSync(`${schemaDir}/system-description.v1.schema.json`, "utf8"),
  ),
);
const fixtures = readdirSync(`${schemaDir}/examples/valid`).filter((f) =>
  f.endsWith(".json"),
);
const fakeResult = { version: 1 } as unknown as CalculationResult;
const s = () => useFluidStore.getState();
const ser = () => serialize(s().nodes, s().edges);

beforeEach(() => s().clearDrawing());

describe("tester: T8 acceptance criteria", () => {
  it.each(fixtures)(
    "AC1/AC2 loadDocument -> serialize round-trips and validates: %s",
    (f) => {
      const doc: SystemDescription = JSON.parse(
        readFileSync(`${schemaDir}/examples/valid/${f}`, "utf8"),
      );
      s().loadDocument(doc);
      const out = ser();
      expect(validate(out), JSON.stringify(validate.errors)).toBe(true);
      const key = (a: { id: string }, b: { id: string }) =>
        a.id.localeCompare(b.id);
      expect([...out.components].sort(key)).toEqual(
        [...doc.components].sort(key),
      );
      expect([...out.pipes].sort(key)).toEqual([...doc.pipes].sort(key));
    },
  );

  it("AC2/AC4/AC5 drawing built through actions is schema-valid with expected ids", () => {
    const b = s().addComponent("boiler", { x: 20, y: 20 });
    const c = s().addComponent("coil", { x: 200, y: 20 });
    const j = s().addJunction({ x: 120, y: 40 });
    expect([b, c, j]).toEqual(["B1", "C1", "J1"]);
    s().onConnect({
      source: b,
      target: j,
      sourceHandle: "out",
      targetHandle: null,
    });
    s().onConnect({
      source: j,
      target: c,
      sourceHandle: null,
      targetHandle: "in",
    });
    expect(s().edges.map((e) => e.id)).toEqual(["P1", "P2"]);
    const out = ser();
    expect(validate(out), JSON.stringify(validate.errors)).toBe(true);
    expect(out.pipes).toHaveLength(2);
  });

  it("AC3 snaps to the 20 grid on add, deserialize and serialize", () => {
    const id = s().addComponent("chiller", { x: 109, y: -11 });
    expect(s().nodes[0].position).toEqual({ x: 100, y: -20 });
    s().onNodesChange([
      { id, type: "position", position: { x: 47, y: 53 }, dragging: false },
    ]);
    expect(ser().components[0].position).toEqual({ x: 40, y: 60 });
    const d = deserialize({
      ...ser(),
      components: [{ ...ser().components[0], position: { x: 31, y: 29.9 } }],
    });
    expect(d.nodes[0].position).toEqual({ x: 40, y: 20 });
    expect(Object.is(d.nodes[0].position.x, -0)).toBe(false);
  });

  it("AC4 never reuses a live id; ids from a loaded doc are respected", () => {
    expect(nextId("boiler", ["B1", "B3"])).toBe("B4");
    expect(nextId("coil", ["CH9", "C2"])).toBe("C3");
    expect(nextId("chiller", ["C5"])).toBe("CH1");
    const a = s().addComponent("boiler", { x: 0, y: 0 });
    const b = s().addComponent("boiler", { x: 0, y: 0 });
    s().deleteObject(a);
    const c = s().addComponent("boiler", { x: 0, y: 0 });
    expect(new Set([b, c]).size).toBe(2);
    expect(
      s()
        .nodes.map((n) => n.id)
        .filter((i) => i === c),
    ).toHaveLength(1);
  });

  it("AC5 connection truth table", () => {
    const nodes = [
      { id: "B1", type: "boiler" },
      { id: "C1", type: "coil" },
      { id: "C2", type: "coil" },
      { id: "J1", type: "junction" },
      { id: "J2", type: "junction" },
    ];
    const v = (
      source: string | null,
      target: string | null,
      sh: string | null,
      th: string | null,
      edges:
        | never[]
        | {
            source: string;
            target: string;
            sourceHandle: string | null;
            targetHandle: string | null;
          }[] = [],
    ) =>
      isValidConnection(
        { source, target, sourceHandle: sh, targetHandle: th },
        nodes,
        edges,
      );
    expect(v("B1", "C1", "out", "in")).toBe(true);
    expect(v("B1", "J1", "out", null)).toBe(true);
    expect(v("J1", "C1", null, "in")).toBe(true);
    expect(v("J1", "J2", null, null)).toBe(true);
    expect(v("C1", "B1", "in", "out")).toBe(false); // reversed
    expect(v("B1", "C1", "in", "in")).toBe(false);
    expect(v("B1", "C1", "out", "out")).toBe(false);
    expect(v("C1", "C1", "out", "in")).toBe(false); // self
    expect(v("J1", "J1", null, null)).toBe(false);
    expect(v("B1", "ZZ", "out", "in")).toBe(false);
    expect(v(null, "C1", "out", "in")).toBe(false);
    const used = [
      { source: "B1", target: "C1", sourceHandle: "out", targetHandle: "in" },
    ];
    expect(v("B1", "C2", "out", "in", used)).toBe(false); // out already used
    expect(v("J1", "C1", null, "in", used)).toBe(false); // in already used
    const jj = [
      { source: "J1", target: "J2", sourceHandle: null, targetHandle: null },
    ];
    expect(v("J1", "J2", null, null, jj)).toBe(false); // duplicate
  });

  it("AC6 deleting a component removes its pipes; result cleared; selection kept", () => {
    const b = s().addComponent("boiler", { x: 0, y: 0 });
    const c = s().addComponent("coil", { x: 200, y: 0 });
    s().onConnect({
      source: b,
      target: c,
      sourceHandle: "out",
      targetHandle: "in",
    });
    expect(s().edges).toHaveLength(1);
    s().setResult(fakeResult);
    s().select(c);
    expect(s().result).toBe(fakeResult);
    expect(s().selectedId).toBe(c);
    s().setFieldValidity("x", "bad");
    s().setCalcState({ state: "running" });
    expect(s().result).toBe(fakeResult);
    s().deleteObject(b);
    expect(s().edges).toHaveLength(0);
    expect(s().result).toBeNull();
    expect(s().selectedId).toBe(c);
  });

  it("AC6 React Flow remove change also drops attached pipes", () => {
    const b = s().addComponent("boiler", { x: 0, y: 0 });
    const c = s().addComponent("coil", { x: 200, y: 0 });
    s().onConnect({
      source: b,
      target: c,
      sourceHandle: "out",
      targetHandle: "in",
    });
    s().onNodesChange([{ id: c, type: "remove" }]);
    expect(s().edges).toHaveLength(0);
  });

  it.each([
    ["addComponent", () => s().addComponent("boiler", { x: 0, y: 0 })],
    ["addJunction", () => s().addJunction({ x: 0, y: 0 })],
    [
      "updateParameters",
      () => s().updateParameters("B1", { supplyTempF: 150 } as never),
    ],
    ["rename", () => s().rename("B1", "Main")],
    ["clearDrawing", () => s().clearDrawing()],
    [
      "loadDocument",
      () =>
        s().loadDocument({ version: 1, components: [], nodes: [], pipes: [] }),
    ],
    [
      "move end",
      () =>
        s().onNodesChange([
          {
            id: "B1",
            type: "position",
            position: { x: 40, y: 40 },
            dragging: false,
          },
        ]),
    ],
  ])("AC6 %s clears result", (_n, act) => {
    s().addComponent("boiler", { x: 0, y: 0 });
    s().setResult(fakeResult);
    act();
    expect(s().result).toBeNull();
  });

  it("AC6 drag in progress and select do not clear result", () => {
    s().addComponent("boiler", { x: 0, y: 0 });
    s().setResult(fakeResult);
    s().onNodesChange([
      {
        id: "B1",
        type: "position",
        position: { x: 33, y: 33 },
        dragging: true,
      },
    ]);
    s().select("B1");
    s().select(null);
    expect(s().result).toBe(fakeResult);
  });
});

describe("tester: T8 round-1 architect fixes (public entry points)", () => {
  const junctionDoc = (): SystemDescription => ({
    version: 1,
    components: [],
    nodes: [
      { id: "J1", position: { x: 0, y: 0 } },
      { id: "J2", position: { x: 100, y: 0 } },
      { id: "J3", position: { x: 100, y: 100 } },
    ],
    pipes: [{ id: "P1", from: { id: "J1" }, to: { id: "J2" } }],
  });

  it("R1 ids: exact increment past 2^53 and 22-digit suffixes", () => {
    expect(nextId("boiler", ["B9007199254740992"])).toBe("B9007199254740993");
    expect(nextId("boiler", ["B1000000000000000000000"])).toBe(
      "B1000000000000000000001",
    );
    expect(nextId("pipe", ["P99999999999999999999"])).toBe(
      "P100000000000000000000",
    );
  });

  it("R1 ids: 64-char all-nines id yields schema-valid unused fallback via store", () => {
    const full = "B" + "9".repeat(63);
    s().loadDocument({
      version: 1,
      components: [
        {
          id: full,
          type: "boiler",
          position: { x: 0, y: 0 },
          parameters: { supply_temp_f: 180 },
        } as never,
      ],
      nodes: [],
      pipes: [],
    });
    const id = s().addComponent("boiler", { x: 100, y: 0 });
    expect(id).toBe("B1");
    expect(id).not.toBe(full);
    const out = ser();
    expect(validate(out), JSON.stringify(validate.errors)).toBe(true);
    expect(new Set(out.components.map((c) => c.id)).size).toBe(2);
  });

  it("R2 connections: reloaded null-handle J1->J2 rejects named-handle duplicate, allows J1->J3", () => {
    s().loadDocument(junctionDoc());
    s().onConnect({
      source: "J1",
      target: "J2",
      sourceHandle: "r",
      targetHandle: "l",
    });
    expect(s().edges).toHaveLength(1);
    s().onConnect({
      source: "J1",
      target: "J3",
      sourceHandle: "r",
      targetHandle: "l",
    });
    expect(s().edges).toHaveLength(2);
    expect(
      isValidConnection(
        { source: "J1", target: "J2", sourceHandle: "b", targetHandle: "t" },
        s().nodes,
        s().edges,
      ),
    ).toBe(false);
  });

  it("R3 selection: deleting an end node via deleteObject clears a selected pipe", () => {
    s().loadDocument(junctionDoc());
    s().select("P1");
    s().deleteObject("J2");
    expect(s().edges).toHaveLength(0);
    expect(s().selectedId).toBeNull();
  });

  it("R3 selection: onNodesChange removal clears a selected pipe; unrelated selection survives", () => {
    const doc = junctionDoc();
    doc.pipes.push({ id: "P2", from: { id: "J1" }, to: { id: "J3" } });
    s().loadDocument(doc);
    s().select("P1");
    s().onNodesChange([{ id: "J2", type: "remove" }]);
    expect(s().selectedId).toBeNull();
    s().select("P2");
    s().onNodesChange([{ id: "J2", type: "remove" }]);
    expect(s().selectedId).toBe("P2");
  });
});
