import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import en from "../../locales/en.json";
import client from "../../api/client";

/*
 * The first questions to a new learner, over the real shell: a learner without
 * a mode has to answer them, so they cannot be closed; the note on the
 * placement test on top of them can.
 */

const auth = { user: { username: "ada", mode: null, target_language: "fr" }, refreshUser: vi.fn(), logout: vi.fn() };
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("../../hooks/useFlashcardOutbox", () => ({ useSendFlashcardAnswers: vi.fn() }));
vi.mock("../../api/client", () => ({ default: { patch: vi.fn(), get: vi.fn() } }));

import Layout from "../Layout";

const words = en.onboarding;
const questions = (name) => screen.queryByRole("dialog", { name });
const button = (name) => screen.getByRole("button", { name });
const next = () => button(new RegExp(words.next));
// A mode's button says its title, its tagline and what it is.
const mode = (key) => (name) => name.startsWith(en.modes[key].title);

function open() {
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={["/today"]}>
      <Routes>
        <Route element={<Layout />}>
          <Route path="*" element={<button type="button">Behind</button>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  return user;
}

async function toLevels(user) {
  await user.click(next());
  await user.click(button(mode("general")));
  await user.click(next());
}

beforeEach(() => {
  auth.user = { ...auth.user, mode: null };
  auth.refreshUser.mockReset().mockResolvedValue();
  client.patch.mockReset().mockResolvedValue({ data: {} });
});
afterEach(() => vi.restoreAllMocks());

describe("The first questions", () => {
  it("are a modal dialog named by the question, with the page behind out of reach and still", () => {
    open();
    const dialog = questions(words.languageTitle);
    expect(dialog).not.toBeNull();
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveAccessibleDescription(words.languageSubtitle);
    expect(dialog).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Behind" })).toBeNull();
    expect(document.body).toHaveAttribute("data-scroll-locked");
  });

  it("keep Tab inside, both ways", async () => {
    const user = open();
    const dialog = questions(words.languageTitle);
    for (let i = 0; i < 5; i++) {
      await user.tab();
      expect(dialog).toContainElement(document.activeElement);
    }
    for (let i = 0; i < 5; i++) {
      await user.tab({ shift: true });
      expect(dialog).toContainElement(document.activeElement);
    }
  });

  it("stay until they are answered: neither Escape nor a press beside them closes them", async () => {
    const user = open();
    await user.keyboard("{Escape}");
    expect(questions(words.languageTitle)).not.toBeNull();
    await user.click(questions(words.languageTitle).parentElement);
    expect(questions(words.languageTitle)).not.toBeNull();
  });

  it("each step takes the focus and its question names the dialog", async () => {
    const user = open();
    await user.click(next());
    expect(questions(words.step1Title)).toHaveFocus();
    await user.click(button(new RegExp(words.back)));
    expect(questions(words.languageTitle)).toHaveFocus();
  });

  it("a new question starts at its top, also where the whole sheet scrolls", async () => {
    const user = open();
    questions(words.languageTitle).scrollTop = 120;
    await user.click(next());
    expect(questions(words.step1Title).scrollTop).toBe(0);
  });

  it("say which answer is chosen", async () => {
    const user = open();
    expect(button(words.languageFrLabel)).toHaveAttribute("aria-pressed", "true");
    expect(button(words.languageEnLabel)).toHaveAttribute("aria-pressed", "false");
    await toLevels(user);
    const level = button(/^B1/);
    expect(level).toHaveAttribute("aria-pressed", "false");
    await user.click(level);
    expect(level).toHaveAttribute("aria-pressed", "true");
    expect(button(words.placementUnsureLabel)).toHaveAttribute("aria-pressed", "false");
    await user.click(button(new RegExp(words.back)));
    expect(button(mode("general"))).toHaveAttribute("aria-pressed", "true");
  });

  it("can be answered with the keyboard alone, and are saved as before", async () => {
    const user = open();
    const reach = async (name) => {
      for (let i = 0; i < 20 && document.activeElement !== button(name); i++) await user.tab();
      expect(button(name)).toHaveFocus();
      await user.keyboard("{Enter}");
    };
    await reach(words.languageEnLabel);
    await reach(new RegExp(words.next));
    await reach(mode("exam"));
    await reach(new RegExp(words.next));
    await reach(/^B2/);
    await reach(words.save);
    expect(client.patch).toHaveBeenCalledWith("/users/me/", {
      target_language: "en",
      mode: "exam",
      proficiency_level: "B2",
    });
    await waitFor(() => expect(auth.refreshUser).toHaveBeenCalled());
  });

  it("a save that failed is announced", async () => {
    client.patch.mockRejectedValue(new Error("offline"));
    const user = open();
    await toLevels(user);
    await user.click(button(/^B1/));
    await user.click(button(words.save));
    expect(await screen.findByRole("alert")).toHaveTextContent(words.saveError);
    expect(button(words.save)).toBeEnabled();
  });
});

describe("The note on the placement test", () => {
  it("is a dialog of its own: Escape closes it alone and the focus goes back to its button", async () => {
    const user = open();
    await toLevels(user);
    const opener = button(new RegExp(words.placementCta));
    await user.click(opener);
    const note = questions(words.placementTitle);
    expect(note).not.toBeNull();
    expect(note).toHaveAccessibleDescription(words.placementStubBody);
    // Only the note is in reach: its button is the one there is.
    expect(within(note).getByRole("button", { name: en.common.close })).toHaveFocus();
    await user.tab();
    expect(note).toContainElement(document.activeElement);
    expect(questions(words.step2Title)).toBeNull();

    await user.keyboard("{Escape}");
    expect(questions(words.placementTitle)).toBeNull();
    expect(questions(words.step2Title)).not.toBeNull();
    expect(opener).toHaveFocus();
  });

  it("its Close button closes it too", async () => {
    const user = open();
    await toLevels(user);
    const opener = button(new RegExp(words.placementCta));
    await user.click(opener);
    await user.click(button(en.common.close));
    expect(questions(words.placementTitle)).toBeNull();
    expect(opener).toHaveFocus();
  });
});
