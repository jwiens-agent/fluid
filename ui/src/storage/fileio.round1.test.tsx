// Fix round 1 of V2.1.1-T6: File Open is strict (no route repair); the four fixed v4 examples open as they are.
import { readdirSync, readFileSync } from "node:fs";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { parseDrawing } from "../model/checkDrawing";
import { EMPTY_DOC, useFluidStore } from "../store";
import { openDrawingFile, useFileError } from "./fileio";

const root = `${process.cwd()}/../schema/examples`;
const text = (p: string) => readFileSync(`${root}/${p}`, "utf8");
const ls = (d: string) =>
  readdirSync(`${root}/${d}`).filter(
    (f) => f.endsWith(".json") && !f.startsWith("._"),
  );
const st = () => useFluidStore.getState();
const file = (t: string, name: string) =>
  new File([t], name, { type: "application/json" });

beforeEach(() => {
  window.localStorage.clear();
  st().resetDocument(EMPTY_DOC);
  useFileError.getState().setMessage(null);
});
afterEach(() => vi.restoreAllMocks());

type End = { id: string; port?: string } | undefined;
type Obj = { id: string; a?: End; b?: End };

describe("(a) every v4 example opens with plain parseDrawing", () => {
  const files = [
    ...ls("v4/valid").map((f) => `v4/valid/${f}`),
    ...ls("v4/engine-invalid").map((f) => `v4/engine-invalid/${f}`),
  ];
  // One file is refused on purpose (see the refusal test below), so it is not opened here.
  const refused = /duplicate-id-across-networks/;
  // L91 (owner-confirmed, 70.3.5): the geometric pass rewrites exactly one end in each of these two files.
  const l91: Record<string, { obj: string; end: "a" | "b"; expect: End }> = {
    "v4/engine-invalid/duct-end-at-chiller.json": {
      obj: "D1",
      end: "a",
      expect: { id: "C1", port: "out" },
    },
    "v4/engine-invalid/pipe-end-at-room.json": {
      obj: "P1",
      end: "b",
      expect: { id: "J1" },
    },
  };
  for (const p of files) {
    if (refused.test(p)) continue;
    it(`${p} opens and keeps every pipe and duct end (except the named L91 end)`, () => {
      const raw = JSON.parse(text(p)) as Record<string, Obj[]>;
      const r = parseDrawing(raw);
      expect(r.ok, p).toBe(true);
      if (!r.ok) return;
      const doc = r.doc as unknown as Record<string, Obj[]>;
      for (const arr of ["pipes", "ducts"]) {
        expect(
          (doc[arr] ?? []).map((x) => x.id),
          `${p} ${arr} ids`,
        ).toEqual((raw[arr] ?? []).map((x) => x.id));
        for (const o of raw[arr] ?? []) {
          const n = doc[arr].find((x) => x.id === o.id)!;
          // C1 is unplaced in Airside in coil-without-airside (D1.a, D6.b) and in Water in
          // coil-without-position (P1.b, P2.a): those ends are open by design.
          const open =
            (p.endsWith("coil-without-airside.json") &&
              ((o.id === "D1" && "a") || (o.id === "D6" && "b"))) ||
            (p.endsWith("coil-without-position.json") &&
              ((o.id === "P1" && "b") || (o.id === "P2" && "a")));
          for (const end of ["a", "b"] as const) {
            const ex = l91[p];
            if (ex && ex.obj === o.id && ex.end === end)
              expect(n[end], `${o.id}.${end} (L91)`).toEqual(ex.expect);
            else if (open === end)
              expect(n[end], `${o.id}.${end}`).toBeUndefined();
            else expect(n[end], `${o.id}.${end}`).toEqual(o[end]);
          }
        }
      }
    });
  }
  // L87 (R25.4, V2.1.1-T8): the two files with a coil unplaced in Water open now; only the duplicate id is refused.
  it("the one refused file is refused, never repaired (duplicate-id: 16.15)", () => {
    expect(
      parseDrawing(
        JSON.parse(text("v4/engine-invalid/duplicate-id-across-networks.json")),
      ).ok,
    ).toBe(false);
  });
  it("there are examples to check", () => {
    expect(files.length).toBeGreaterThan(10);
  });
});

describe("(b) File Open refuses the v2 geometry-invalid fixture", () => {
  it("refuses it, asks nothing, and leaves the drawing unchanged", async () => {
    const confirm = vi.spyOn(window, "confirm");
    const before = st().doc;
    const r = await openDrawingFile(
      file(
        text("v2/connectors/geometry-invalid/default-anchor-with-layout.json"),
        "bad.json",
      ),
    );
    expect(r.status).toBe("refused");
    expect(confirm).not.toHaveBeenCalled();
    expect(st().doc).toBe(before);
    expect(st().history.past).toHaveLength(0);
  });
});

describe("(c) File Open accepts the fixed v4 examples", () => {
  it("ac5-two-rooms.json opens", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const r = await openDrawingFile(
      file(text("v4/valid/ac5-two-rooms.json"), "ac5-two-rooms.json"),
    );
    expect(r.status).toBe("loaded");
    expect(st().doc.rooms).toHaveLength(2);
  });

  it("self-connected-pipe.json opens and PSELF keeps B1 out to B1 in", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const r = await openDrawingFile(
      file(text("v4/engine-invalid/self-connected-pipe.json"), "self.json"),
    );
    expect(r.status).toBe("loaded");
    const self = st().doc.pipes.find((p) => p.id === "PSELF")!;
    expect(self.a).toEqual({ id: "B1", port: "out" });
    expect(self.b).toEqual({ id: "B1", port: "in" });
    expect(self.route.length).toBeGreaterThanOrEqual(4);
  });
});
