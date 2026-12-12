// V2.1-T11 tester, fix round 1: 60.3 multi-edit rule (Air side coils never edited together) and the Advanced marker.
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Inspector } from "./Inspector";
import { CalculateButton } from "../results/CalculateButton";
import { useFluidStore } from "../store";
import { coilOf, loadExample } from "./testDocs";

vi.setConfig({ testTimeout: 30_000 });
const st = () => useFluidStore.getState();
const base = loadExample("rc-s");
const select = (ids: string[], view: "water" | "airside") =>
  act(() => {
    st().setView(view);
    st().setSelection(ids);
  });
const type = (id: string) =>
  (coilOf(st().doc, id).parameters as unknown as Record<string, unknown>)
    .coil_type;

beforeEach(() => st().resetDocument(structuredClone(base)));

describe("multi-selection of coils (60.3)", () => {
  it("fixture: RC-S C1 and C2 are both Air side", () => {
    expect(type("C1")).toBe("air_side");
    expect(type("C2")).toBe("air_side");
  });

  for (const view of ["water", "airside"] as const) {
    it(`C1+C2 both Air side -> mixed view, no editors (${view})`, () => {
      select(["C1", "C2"], view);
      render(<Inspector />);
      expect(screen.getByTestId("inspector-multi")).toHaveTextContent(
        "2 objects selected",
      );
      expect(screen.queryByLabelText("Coil type")).toBeNull();
      expect(screen.queryByLabelText(/^Load/)).toBeNull();
      expect(screen.queryByLabelText(/Design dT/i)).toBeNull();
      expect(screen.queryByText("Connectors")).toBeNull();
      expect(
        document.querySelectorAll(
          "aside input, [data-testid=inspector-multi] input",
        ).length,
      ).toBe(0);
    });
  }

  it("Air side + Direct load pair -> mixed view", () => {
    act(() => st().setCoilType(["C2"], "direct_load"));
    expect(type("C2")).toBe("direct_load");
    select(["C1", "C2"], "airside");
    render(<Inspector />);
    expect(screen.getByTestId("inspector-multi")).toHaveTextContent(
      "2 objects selected",
    );
    expect(screen.queryByLabelText(/^Load/)).toBeNull();
  });

  it("Direct load + Air side in the other order -> mixed view", () => {
    act(() => st().setCoilType(["C1"], "direct_load"));
    select(["C2", "C1"], "water");
    render(<Inspector />);
    expect(screen.getByTestId("inspector-multi")).toHaveTextContent(
      "2 objects selected",
    );
  });

  it("all Direct load pair -> same-type editing, edit applies to both", async () => {
    act(() => st().setCoilType(["C1", "C2"], "direct_load"));
    // V2.1.1-T1 (R25.2): Direct load coils are not in the Airside view, so select them in the Water view.
    select(["C1", "C2"], "water");
    render(<Inspector />);
    expect(screen.getByTestId("inspector-multi")).toHaveTextContent(
      "2 coils selected",
    );
    const load = screen.getByLabelText(/^Load/) as HTMLInputElement;
    const user = userEvent.setup();
    await user.clear(load);
    await user.type(load, "12345");
    await user.keyboard("{Enter}");
    for (const id of ["C1", "C2"])
      expect(
        (coilOf(st().doc, id).parameters as unknown as Record<string, unknown>)
          .load_btu_hr,
      ).toBe(12345);
  });

  it("a single Air side coil still shows its full editor", () => {
    select(["C1"], "airside");
    render(<Inspector />);
    expect(screen.getByLabelText("Coil type")).toBeInTheDocument();
  });
});

describe("collapsed Advanced with an invalid draft", () => {
  it("marker shows, Calculate disabled; marker clears when the draft is reverted with Esc", async () => {
    select(["C1"], "airside");
    render(
      <>
        <Inspector />
        <CalculateButton />
      </>,
    );
    const user = userEvent.setup();
    const summary = screen.getByText("Advanced");
    expect(summary.closest("summary")).not.toHaveTextContent("fix the value");
    await user.click(summary);
    const mw = screen.getByLabelText("Maximum water flow (GPM)");
    await user.type(mw, "0");
    await user.keyboard("{Enter}");
    await user.click(summary);
    const s = summary.closest("summary") as HTMLElement;
    expect(s).toHaveTextContent("Advanced — fix the value below");
    expect(screen.getByRole("button", { name: /calculate/i })).toBeDisabled();
    await user.click(summary);
    await user.clear(screen.getByLabelText("Maximum water flow (GPM)"));
    await user.keyboard("{Enter}");
    await user.click(summary);
    expect(
      (summary.closest("summary") as HTMLElement).textContent,
    ).not.toContain("fix the value");
  });
});
