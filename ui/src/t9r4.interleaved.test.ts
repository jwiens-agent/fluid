// V2.1.1-T9 fix round 4 (L90): the pipe tool decides the start end from the
// document AT FINISH TIME, as if the start point were clicked then. The tool
// stays active while a selection is nudged, so the document can change between
// the first click and the finish. A cached click-time target is not a saved
// connection. Each regression here fails on a4913a9 (see TEST_HANDOFF).
import { beforeEach, describe, expect, it } from "vitest";
import type { GridPoint, SystemDescription } from "./model/schema";
import { EMPTY_DOC, useFluidStore } from "./store";

const st = () => useFluidStore.getState();
const P = (x: number, y: number): GridPoint => ({ x, y });

const boiler = (id: string, x: number, y: number) => ({
  id,
  type: "boiler",
  position: P(x, y),
  parameters: { supply_temp_f: 180 },
});
// A Direct load coil in the water view: in at (x-2, y).
const dcoil = (id: string, x: number, y: number) => ({
  id,
  type: "coil",
  position: P(x, y),
  airside: { position: P(x, y + 100) },
  parameters: {
    coil_type: "direct_load",
    load_btu_hr: 1000,
    dt_f: 20,
    mode: "heating",
  },
});
const doc = (over: Record<string, unknown>): SystemDescription =>
  ({
    ...EMPTY_DOC,
    components: [],
    nodes: [],
    pipes: [],
    rooms: [],
    duct_nodes: [],
    ducts: [],
    ...over,
  }) as unknown as SystemDescription;

beforeEach(() => {
  st().setView("water");
  st().resetDocument(EMPTY_DOC);
  st().setResult(null);
  st().setGesture(null);
  st().showNotice(null);
  st().setTool({ kind: "pipe", draft: null });
});

/** Nudge `id` by `d` while the pipe tool stays active and the draft stays open. */
const nudge = (id: string, d: GridPoint) => {
  st().setSelection([id]);
  st().moveSelection(d);
  expect(st().tool.kind).toBe("pipe");
};

type Finish = "click" | "esc";
const finishes: Finish[] = ["click", "esc"];
/** Start at `start`, edit, then finish: a click on B3.out (12,20) or Esc after a bend. */
function drawWithEdit(start: GridPoint, edit: () => void, how: Finish) {
  st().pipeClick(start);
  if (how === "esc") st().pipeClick(P(start.x, start.y + 6));
  edit();
  if (how === "click") st().pipeClick(P(12, 20));
  else st().pipeEscape();
  return st().doc.pipes.at(-1)!;
}

const portOrders: [string, () => unknown[]][] = [
  [
    "B1,C1,B3",
    () => [boiler("B1", 10, 10), dcoil("C1", 15, 10), boiler("B3", 10, 20)],
  ],
  [
    "C1,B1,B3",
    () => [dcoil("C1", 15, 10), boiler("B1", 10, 10), boiler("B3", 10, 20)],
  ],
];

describe.each(finishes)(
  "start edited between the clicks, finish by %s",
  (how) => {
    it.each(portOrders)(
      "port start B1.out: C1.in is nudged onto it, so a is open (components %s)",
      (_n, comps) => {
        st().resetDocument(doc({ components: comps() }));
        const p = drawWithEdit(P(12, 10), () => nudge("C1", P(-1, 0)), how);
        expect(st().notice).toBeNull();
        expect(p.a).toBeUndefined();
        if (how === "click") expect(p.b).toEqual({ id: "B3", port: "out" });
        else expect(p.b).toBeUndefined();
        expect(st().doc.nodes).toHaveLength(0);
      },
    );

    it("junction start J1: C1.in is nudged onto it, so a is open", () => {
      st().resetDocument(
        doc({
          components: [dcoil("C1", 15, 10), boiler("B3", 10, 20)],
          nodes: [{ id: "J1", position: P(12, 10) }],
        }),
      );
      const p = drawWithEdit(P(12, 10), () => nudge("C1", P(-1, 0)), how);
      expect(st().notice).toBeNull();
      expect(p.a).toBeUndefined();
      expect(st().doc.nodes).toHaveLength(1);
    });

    it("pipe-interior start: C1.in is nudged onto the point, so a is C1.in, no junction, P9 unchanged", () => {
      const P9 = { id: "P9", route: [P(20, 10), P(30, 10)] };
      st().resetDocument(
        doc({
          components: [dcoil("C1", 27, 11), boiler("B3", 10, 20)],
          pipes: [P9],
        }),
      );
      const p = drawWithEdit(P(25, 10), () => nudge("C1", P(0, -1)), how);
      expect(st().notice).toBeNull();
      expect(p.a).toEqual({ id: "C1", port: "in" });
      expect(st().doc.nodes).toHaveLength(0);
      expect(st().doc.pipes.find((x) => x.id === "P9")).toEqual(P9);
      expect(st().doc.pipes).toHaveLength(2);
    });

    it("control: the edit does not touch the start point, so the start keeps its reference", () => {
      st().resetDocument(doc({ components: portOrders[0][1]() }));
      const p = drawWithEdit(P(12, 10), () => nudge("C1", P(0, 5)), how);
      expect(st().notice).toBeNull();
      expect(p.a).toEqual({ id: "B1", port: "out" });
    });
  },
);

describe.each(finishes)('start edited into a state the tool now refuses or finds empty, finish by %s', (how) => {
  it('empty grid: B1 is nudged away from the start point, so a is open', () => {
    st().resetDocument(doc({ components: portOrders[0][1]() }))
    const p = drawWithEdit(P(12, 10), () => nudge('B1', P(0, -6)), how)
    expect(st().notice).toBeNull()
    expect(p.a).toBeUndefined()
  })

  it('component body: C1 is nudged so its body covers the empty start point, a is open and the finish is not refused', () => {
    st().resetDocument(doc({ components: [boiler('B1', 10, 10), dcoil('C1', 21, 10), boiler('B3', 10, 20)] }))
    const p = drawWithEdit(P(18, 10), () => nudge('C1', P(-3, 0)), how)
    expect(st().notice).toBeNull()
    expect(st().doc.pipes).toHaveLength(1)
    expect(p.a).toBeUndefined()
  })
})
