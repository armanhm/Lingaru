import { afterEach, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { HISTORIES, HISTORY_DAY } from "../../../../kit/fixtures/histories";

vi.mock("../../../../lib/pathLayout", async (load) => {
  const real = await load();
  return { ...real, pathLayout: vi.fn(real.pathLayout) };
});
import { pathLayout } from "../../../../lib/pathLayout";
import { Path } from "../Path";

afterEach(() => vi.unstubAllGlobals());

it("places its marks and labels once, however many frames the line is drawn in", () => {
  let queue = [];
  vi.stubGlobal("matchMedia", (query) => ({ matches: query.includes("no-preference") }));
  vi.stubGlobal("requestAnimationFrame", (fn) => queue.push(fn));
  vi.stubGlobal("cancelAnimationFrame", () => (queue = []));
  const node = (path) => <MemoryRouter><Path path={path} today={HISTORY_DAY} opening /></MemoryRouter>;
  const { path } = HISTORIES.fiveMonths;
  const { rerender } = render(node(path));
  const tip = () => document.querySelector(".path-now").getAttribute("cx");
  const start = tip();
  for (let time = 0; time < 640; time += 16) {
    const run = queue;
    queue = [];
    act(() => run.forEach((fn) => fn(time)));
  }
  expect(tip()).not.toBe(start);
  expect(pathLayout).toHaveBeenCalledTimes(1);

  // A new path is placed anew.
  rerender(node({ ...path, goal: { ...path.goal, date: null } }));
  expect(pathLayout).toHaveBeenCalledTimes(2);
  expect(screen.getByRole("link", { name: "Add an exam date" })).toBeInTheDocument();
});
