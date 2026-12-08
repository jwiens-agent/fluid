// Independent tester checks for P3-T4. Expected values are hand-computed from PLAN 27.1 / 24.2.
import { describe, expect, it } from "vitest";
import { parseDrawing } from "./checkDrawing";
import { setConnectorLayout } from "./layout";
import {
  makeComponent,
  makeJunction,
  makePipe,
  updateParametersMany,
} from "./ops";
import { drawingFileText } from "../storage/fileio";
import { useFluidStore } from "../store";
import type { SystemDescription } from "./schema";

const coil = (id: string, x: number, y: number, extra: object = {}) =>
  makeComponent({
    id,
    type: "coil",
    position: { x, y },
    parameters: { coil_type: 'direct_load', load_btu_hr: 10000, dt_f: 20, mode: "heating" },
    ...extra,
  });
const boiler = (id: string, x: number, y: number, t = 180) =>
  makeComponent({
    id,
    type: "boiler",
    position: { x, y },
    parameters: { supply_temp_f: t },
  });
const doc = (
  components: SystemDescription["components"],
  pipes: SystemDescription["pipes"],
  nodes: SystemDescription["nodes"] = [],
): SystemDescription => ({ version: 3, rooms: [], duct_nodes: [], ducts: [], components, nodes, pipes });
const valid = (d: SystemDescription) =>
  expect(parseDrawing(JSON.parse(JSON.stringify(d))).ok).toBe(true);

// C1 at (10,10): in (8,10), out (12,10). C2 at (30,14): in (28,14).
describe("tester: section removal", () => {
  it("multi-segment pipe loses first point; end key deleted; removed 1", () => {
    const d = doc(
      [coil("C1", 10, 10), coil("C2", 30, 14)],
      [
        makePipe({
          id: "P1",
          a: { id: "C1", port: "out" },
          b: { id: "C2", port: "in" },
          route: [
            { x: 12, y: 10 },
            { x: 20, y: 10 },
            { x: 20, y: 14 },
            { x: 28, y: 14 },
          ],
        }),
      ],
    );
    valid(d);
    const r = setConnectorLayout(d, ["C1"], { sides: "top-bottom" });
    expect(r.refused).toBe(false);
    expect(r.removed).toBe(1);
    const p = r.doc.pipes[0];
    expect(p.a).toBeUndefined();
    expect(p.b).toEqual({ id: "C2", port: "in" });
    expect(p.route).toEqual([
      { x: 20, y: 10 },
      { x: 20, y: 14 },
      { x: 28, y: 14 },
    ]);
    expect(r.doc.components[1]).toBe(d.components[1]);
    valid(r.doc);
  });
  it("single-segment pipe is deleted", () => {
    const d = doc(
      [coil("C1", 10, 10), coil("C2", 30, 10)],
      [
        makePipe({
          id: "P1",
          a: { id: "C1", port: "out" },
          b: { id: "C2", port: "in" },
          route: [
            { x: 12, y: 10 },
            { x: 28, y: 10 },
          ],
        }),
      ],
    );
    const r = setConnectorLayout(d, ["C1"], { sides: "top-bottom" });
    expect(r.removed).toBe(1);
    expect(r.doc.pipes).toEqual([]);
    valid(r.doc);
  });
  it("self pipe of 3 segments: both ends cut, removed 2", () => {
    const d = doc(
      [coil("C1", 10, 10)],
      [
        makePipe({
          id: "P1",
          a: { id: "C1", port: "out" },
          b: { id: "C1", port: "in" },
          route: [
            { x: 12, y: 10 },
            { x: 12, y: 13 },
            { x: 8, y: 13 },
            { x: 8, y: 10 },
          ],
        }),
      ],
    );
    valid(d);
    const r = setConnectorLayout(d, ["C1"], { sides: "top-bottom" });
    expect(r.removed).toBe(2);
    expect(r.doc.pipes[0].a).toBeUndefined();
    expect(r.doc.pipes[0].b).toBeUndefined();
    expect(r.doc.pipes[0].route).toEqual([
      { x: 12, y: 13 },
      { x: 8, y: 13 },
    ]);
    valid(r.doc);
  });
  it("self pipe of 1 segment is deleted, removed 1", () => {
    // top layout: in (9,9), out (11,9)
    const d = doc(
      [coil("C1", 10, 10, { connectors: { sides: "top" } })],
      [
        makePipe({
          id: "P1",
          a: { id: "C1", port: "out" },
          b: { id: "C1", port: "in" },
          route: [
            { x: 11, y: 9 },
            { x: 9, y: 9 },
          ],
        }),
      ],
    );
    valid(d);
    const r = setConnectorLayout(d, ["C1"], { sides: "bottom" });
    expect(r.removed).toBe(1);
    expect(r.doc.pipes).toEqual([]);
  });
  it("junction pipe is kept when only its component end is cut", () => {
    const d = doc(
      [coil("C1", 10, 10)],
      [
        makePipe({
          id: "P1",
          a: { id: "C1", port: "out" },
          b: { id: "J1" },
          route: [
            { x: 12, y: 10 },
            { x: 15, y: 10 },
            { x: 15, y: 14 },
            { x: 18, y: 14 },
          ],
        }),
      ],
      [makeJunction({ id: "J1", position: { x: 18, y: 14 } })],
    );
    valid(d);
    const r = setConnectorLayout(d, ["C1"], { sides: "top-bottom" });
    expect(r.removed).toBe(1);
    expect(r.doc.nodes).toHaveLength(1);
    expect(r.doc.pipes[0].b).toEqual({ id: "J1" });
    expect(r.doc.pipes[0].route).toEqual([
      { x: 15, y: 10 },
      { x: 15, y: 14 },
      { x: 18, y: 14 },
    ]);
  });
});

describe("tester: switch keeps pipes attached", () => {
  it("out->in, twice returns to the original", () => {
    const d = doc(
      [coil("C1", 10, 10), coil("C2", 30, 14)],
      [
        makePipe({
          id: "P1",
          a: { id: "C1", port: "out" },
          b: { id: "C2", port: "in" },
          route: [
            { x: 12, y: 10 },
            { x: 20, y: 10 },
            { x: 20, y: 14 },
            { x: 28, y: 14 },
          ],
        }),
      ],
    );
    const r = setConnectorLayout(d, ["C1"], { switched: true });
    expect(r.removed).toBe(0);
    expect(r.doc.pipes[0].a).toEqual({ id: "C1", port: "in" });
    expect(r.doc.pipes[0].route).toEqual(d.pipes[0].route);
    expect(r.doc.components[0].connectors).toEqual({
      sides: "left-right",
      switched: true,
    });
    const back = setConnectorLayout(r.doc, ["C1"], { switched: false });
    expect(JSON.stringify(back.doc)).toBe(JSON.stringify(d));
  });
});

type Patch = Parameters<typeof updateParametersMany>[2];
const par = (c: SystemDescription["components"][number]) =>
  c.parameters as unknown as Record<string, unknown>;
describe("tester: multi-edit", () => {
  const d = doc(
    [
      coil("C1", 10, 10),
      coil("C2", 20, 10),
      boiler("B1", 30, 10),
      boiler("B2", 40, 10, 150),
    ],
    [],
  );
  it("one value for all; other fields untouched", () => {
    const o = updateParametersMany(d, ["C1", "C2"], { dt_f: 15 });
    expect(par(o.components[0])).toEqual({
      coil_type: "direct_load",
      load_btu_hr: 10000,
      dt_f: 15,
      mode: "heating",
    });
    expect(par(o.components[1]).dt_f).toBe(15);
    expect(o.components[2]).toBe(d.components[2]);
  });
  it("mixed selection: components lacking the key are skipped", () => {
    const o = updateParametersMany(d, ["C1", "B1"], {
      supply_temp_f: 170,
    } as Patch);
    expect(o.components[0]).toBe(d.components[0]);
    expect(par(o.components[2]).supply_temp_f).toBe(170);
    expect(par(o.components[3]).supply_temp_f).toBe(150);
  });
  it("no-op returns same doc; invalid values refused", () => {
    expect(updateParametersMany(d, ["C1"], { dt_f: 20 })).toBe(d);
    expect(updateParametersMany(d, ["C1"], {})).toBe(d);
    for (const patch of [
      { load_btu_hr: 0 },
      { load_btu_hr: NaN },
      { load_btu_hr: Infinity },
      { dt_f: 0 },
    ])
      expect(updateParametersMany(d, ["C1", "C2"], patch as Patch)).toBe(d);
    expect(
      updateParametersMany(d, ["B1", "B2"], { supply_temp_f: 251 } as Patch),
    ).toBe(d);
  });
});

describe("tester: persistence of all 12 layouts", () => {
  it("file text parses back to the same document", () => {
    const sides = [
      "left-right",
      "top-bottom",
      "top",
      "bottom",
      "left",
      "right",
    ] as const;
    let d = doc(
      sides.flatMap((_s, i) =>
        [0, 1].map((k) => coil(`C${i * 2 + k + 1}`, 10 + (i * 2 + k) * 10, 5)),
      ),
      [],
    );
    sides.forEach((s, i) =>
      [0, 1].forEach((k) => {
        const id = `C${i * 2 + k + 1}`;
        d = setConnectorLayout(d, [id], { sides: s }).doc;
        d = setConnectorLayout(d, [id], { switched: k === 1 }).doc;
      }),
    );
    useFluidStore.getState().resetDocument(d);
    const r = parseDrawing(JSON.parse(drawingFileText()));
    expect(r.ok).toBe(true);
    if (r.ok) expect(JSON.stringify(r.doc)).toBe(JSON.stringify(d));
    expect(
      new Set(d.components.map((c) => JSON.stringify(c.connectors))).size,
    ).toBe(12);
  });
});
