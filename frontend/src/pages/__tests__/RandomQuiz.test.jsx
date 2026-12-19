import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import i18n from "../../i18n";
import en from "../../locales/en.json";

vi.mock("../../api/client", () => ({ default: { get: vi.fn() } }));

import client from "../../api/client";
import { shellRoute } from "../../test/routeTable";
import RandomQuiz from "../RandomQuiz";

// Where the page went, and a way back through the history: after a replace,
// back skips the random quiz.
function Where() {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <p>at {location.pathname}</p>
      <button type="button" onClick={() => navigate(-1)}>history back</button>
    </>
  );
}

function open() {
  return render(
    <MemoryRouter initialEntries={["/practice", "/practice/quiz/random"]} initialIndex={1}>
      <Routes>
        <Route path="/practice/quiz/random" element={<RandomQuiz />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(async () => {
  await i18n.changeLanguage("en");
  vi.clearAllMocks();
});

describe("Random quiz", () => {
  it("is an exercise on the sky in focus", () => {
    expect(shellRoute("practice/quiz/random")).toEqual({
      element: "<Surface sky focus><RandomQuiz /></Surface>",
      inGroup: false,
    });
  });

  it("says it is finding a quiz, then goes to it, replacing the address", async () => {
    let found;
    client.get.mockReturnValue(new Promise((resolve) => (found = resolve)));
    open();
    expect(screen.getByRole("status")).toHaveTextContent(en.practice.quiz.finding);
    expect(client.get).toHaveBeenCalledWith("/practice/quiz/random-lesson/");
    found({ data: { lesson_id: 4 } });
    expect(await screen.findByText("at /practice/quiz/4")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "history back" }));
    expect(await screen.findByText("at /practice")).toBeInTheDocument();
  });

  it("stays on Practice when Leave is pressed while a quiz is being found", async () => {
    let found;
    client.get.mockReturnValue(new Promise((resolve) => (found = resolve)));
    open();
    await userEvent.click(screen.getByRole("link", { name: en.exercise.leave }));
    expect(await screen.findByText("at /practice")).toBeInTheDocument();

    found({ data: { lesson_id: 4 } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.getByText("at /practice")).toBeInTheDocument();
  });

  it("with no quiz yet, says so with the way back to Practice", async () => {
    const user = userEvent.setup();
    client.get.mockRejectedValue(new Error("none"));
    open();
    expect(await screen.findByText(en.practice.quiz.noneYet)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: en.common.backToPractice })).toHaveAttribute("href", "/practice");
    const leave = screen.getByRole("link", { name: en.exercise.leave });
    expect(leave).toHaveAttribute("href", "/practice");
    await user.click(leave);
    expect(screen.getByText("at /practice")).toBeInTheDocument();
  });
});
