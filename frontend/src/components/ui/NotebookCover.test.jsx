import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { NotebookCover } from "./NotebookCover";

function renderCover(props) {
  return render(
    <MemoryRouter>
      <NotebookCover
        to="/topics/4"
        title="Les médias et l'actualité"
        subtitle="Media and current affairs"
        meta="3 lessons"
        colorKey="navy"
        {...props}
      />
    </MemoryRouter>,
  );
}

const PICTOGRAPH = /\p{Extended_Pictographic}/u;

describe("NotebookCover", () => {
  it("is one link to the notebook, named by title, subtitle, meta and progress in words", () => {
    renderCover({ done: 1, total: 3 });
    const link = screen.getByRole("link", {
      name: "Les médias et l'actualité, Media and current affairs, 3 lessons, 1 of 3 lessons done",
    });
    expect(link).toHaveAttribute("href", "/topics/4");
  });

  it("shows the title in the serif face on the label, the subtitle beneath and the meta under the label", () => {
    const { container } = renderCover({});
    const label = container.querySelector("[data-cover-label]");
    const title = screen.getByText("Les médias et l'actualité");
    expect(title).toHaveClass("font-editorial");
    expect(label).toContainElement(title);
    expect(label).toContainElement(screen.getByText("Media and current affairs"));
    expect(label).not.toContainElement(screen.getByText("3 lessons"));
  });

  it("takes its cover colour from the colour key", () => {
    const { container } = renderCover({ colorKey: "forest" });
    expect(container.querySelector("a")).toHaveClass("bg-(--nb-forest)");
    expect(container.querySelector("[data-cover-spine]")).toHaveClass("bg-(--nb-forest-spine)");
  });

  it("does not show the subtitle when it repeats the title or is empty", () => {
    renderCover({ title: "Food", subtitle: "Food" });
    expect(screen.getAllByText("Food")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Food, 3 lessons" })).toBeInTheDocument();
  });

  it("shows no progress before the first lesson is done", () => {
    const { container } = renderCover({ done: 0, total: 3 });
    expect(container.querySelector("[data-cover-progress]")).toBeNull();
    expect(screen.getByRole("link", { name: "Les médias et l'actualité, Media and current affairs, 3 lessons" })).toBeInTheDocument();
  });

  it("shows no progress when the total is unknown", () => {
    const { container } = renderCover({ done: 2 });
    expect(container.querySelector("[data-cover-progress]")).toBeNull();
  });

  it("writes the progress in red pen as done/total once started", () => {
    const { container } = renderCover({ done: 1, total: 3 });
    const progress = container.querySelector("[data-cover-progress]");
    expect(progress).toHaveTextContent("1/3");
    expect(progress).toHaveAttribute("aria-hidden", "true");
    expect(progress).toHaveClass("text-(--cover-frame)");
  });

  it("marks a finished notebook with the teacher's Vu and says it is finished", () => {
    const { container } = renderCover({ done: 3, total: 3 });
    const progress = container.querySelector("[data-cover-progress]");
    expect(progress).toHaveTextContent("Vu");
    expect(progress.querySelector("svg path")).toHaveClass("stroke-(--cover-frame)");
    expect(screen.queryByText("3/3")).toBeNull();
    expect(
      screen.getByRole("link", { name: "Les médias et l'actualité, Media and current affairs, 3 lessons, Finished" }),
    ).toBeInTheDocument();
  });

  it("words the progress in the unit it is given", () => {
    renderCover({ title: "Les temps", subtitle: "", meta: "9 topics", done: 4, total: 9, unit: "topics" });
    expect(screen.getByRole("link", { name: "Les temps, 9 topics, 4 of 9 topics mastered" })).toBeInTheDocument();
  });

  it("words the progress in lessons when the unit is not one it knows", () => {
    renderCover({ title: "Les temps", subtitle: "", meta: "9 topics", done: 4, total: 9, unit: "topic" });
    expect(screen.getByRole("link", { name: "Les temps, 9 topics, 4 of 9 lessons done" })).toBeInTheDocument();
  });

  it("clamps a long title to three lines and keeps it whole in the name", () => {
    const long = "Les institutions européennes et la vie politique du pays";
    expect(long.length).toBeGreaterThanOrEqual(55);
    const title = `${long}!!!!`.slice(0, 60);
    renderCover({ title, subtitle: "" });
    expect(screen.getByText(title)).toHaveClass("line-clamp-3");
    expect(screen.getByRole("link", { name: `${title}, 3 lessons` })).toBeInTheDocument();
  });

  it("is flat: no shadow, and corners of 3 px on the spine side and 8 px on the other", () => {
    const { container } = renderCover({});
    const link = container.querySelector("a");
    expect(link).toHaveClass("rounded-[3px_8px_8px_3px]", "aspect-[3/4]");
    expect(link.className).not.toMatch(/shadow/);
  });

  it("has no picture or emoji anywhere", () => {
    const { container } = renderCover({ done: 3, total: 3 });
    for (const element of container.querySelectorAll("*")) {
      expect(element.textContent).not.toMatch(PICTOGRAPH);
    }
    expect(container.querySelector("img")).toBeNull();
  });
});
