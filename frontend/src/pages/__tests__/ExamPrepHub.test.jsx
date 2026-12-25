import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import i18n from "../../i18n";
import en from "../../locales/en.json";
import fr from "../../locales/fr.json";
import { shellRoute } from "../../test/routeTable";
import { keyPaths } from "../../test/localeKeys";

const api = vi.hoisted(() => ({ getExamHub: vi.fn(), startExamMode: vi.fn() }));
vi.mock("../../api/examPrep", () => ({ getExamHub: api.getExamHub, startExamMode: api.startExamMode }));

let authValue;
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => authValue }));

import ExamPrepHub from "../ExamPrepHub";

const section = (code, extra) => ({
  code,
  label: "",
  exercise_count: 0,
  sessions_completed: 0,
  best_score_pct: 0,
  estimated_cefr: "",
  ...extra,
});

const SECTIONS = [
  section("CO", { exercise_count: 3, sessions_completed: 1, estimated_cefr: "A2" }),
  section("CE", { exercise_count: 4, sessions_completed: 2, estimated_cefr: "B1" }),
  section("EE", { exercise_count: 1 }),
  section("EO", { exercise_count: 2 }),
];
const CODES = ["CO", "CE", "EE", "EO"];
const SKILLS = { CO: "Listening", CE: "Reading", EE: "Writing", EO: "Speaking" };

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

const renderPage = () =>
  render(
    <MemoryRouter>
      <ExamPrepHub />
      <Where />
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  authValue = { user: { target_language: "fr" } };
  api.getExamHub.mockResolvedValue({ data: { sections: structuredClone(SECTIONS) } });
});
afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("ExamPrepHub", () => {
  it("is a library on the sky", () => {
    expect(shellRoute("exam-prep")).toEqual({
      element: "<Surface sky><ExamPrepHub /></Surface>",
      inGroup: false,
    });
  });

  it("shows the four sections as tiles, each a link to its section", async () => {
    renderPage();
    const list = await screen.findByRole("list", { name: en.examPrep.hub.sectionsLabel });
    const links = within(list).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(CODES.map((c) => `/exam-prep/${c}`));

    CODES.forEach((code, i) => {
      // The title is French, marked as such.
      expect(within(links[i]).getByText(en.examPrep.sections[code].name)).toHaveAttribute("lang", "fr");
    });
    const names = [
      `${en.examPrep.sections.CO.name} ${SKILLS.CO} · 3 exercises · 1 session completed · Level A2`,
      `${en.examPrep.sections.CE.name} ${SKILLS.CE} · 4 exercises · 2 sessions completed · Level B1`,
      `${en.examPrep.sections.EE.name} ${SKILLS.EE} · 1 exercise · 0 sessions completed · ${en.examPrep.hub.notStarted}`,
      `${en.examPrep.sections.EO.name} ${SKILLS.EO} · 2 exercises · 0 sessions completed · ${en.examPrep.hub.notStarted}`,
    ];
    links.forEach((a, i) => expect(a).toHaveAccessibleName(names[i]));

    // The bar is the level's place out of six, empty when not started.
    const bars = links.map((a) => within(a).getByRole("progressbar"));
    expect(bars.map((b) => b.getAttribute("aria-valuenow"))).toEqual(["33", "50", "0", "0"]);
  });

  it("a section the page has no name for shows its code, with no empty skill before the counts", async () => {
    api.getExamHub.mockResolvedValue({ data: { sections: [section("XY", { exercise_count: 1 })] } });
    renderPage();
    const list = await screen.findByRole("list", { name: en.examPrep.hub.sectionsLabel });
    expect(within(list).getByRole("link")).toHaveAccessibleName(`XY 1 exercise · 0 sessions completed · ${en.examPrep.hub.notStarted}`);
  });

  it("explains the TEF and the TCF and the CEFR levels, with no en dash", async () => {
    renderPage();
    await screen.findByRole("list", { name: en.examPrep.hub.sectionsLabel });

    expect(screen.getByRole("heading", { level: 2, name: en.examPrep.hub.aboutTitle })).toBeInTheDocument();
    for (const exam of ["TEF", "TCF"]) {
      const panel = screen.getByRole("region", { name: exam });
      expect(panel).toHaveClass("glass", "h-full");
      expect(within(panel).getByRole("heading", { level: 3, name: exam })).toBeInTheDocument();
      const key = exam.toLowerCase();
      expect(within(panel).getByText(en.examPrep.hub[key].name)).toHaveAttribute("lang", "fr");
      // The issuer's name is French too.
      expect(within(panel).getByText(en.examPrep.hub[key].issuer)).toHaveAttribute("lang", "fr");
      const dl = panel.querySelector("dl");
      expect(dl).not.toBeNull();
      expect(dl.querySelectorAll("dt")).toHaveLength(4);
      expect(dl.querySelectorAll("dd")).toHaveLength(4);
    }
    // Side by side the two panels share one height; on a phone each keeps its own.
    const grid = screen.getByRole("region", { name: "TEF" }).parentElement;
    expect(grid).toHaveClass("grid", "lg:grid-cols-2", "lg:auto-rows-fr");
    expect(grid.className).not.toMatch(/(^|\s)auto-rows-fr/);

    expect(within(screen.getByRole("region", { name: "TEF" })).getByText(en.examPrep.hub.tef.scoringValue)).toBeInTheDocument();
    expect(en.examPrep.hub.tef.scoringValue).toBe("Out of 900 per skill, NCLC 1 to 12");

    const levels = screen.getByRole("list", { name: en.examPrep.hub.levelsTitle });
    const items = within(levels).getAllByRole("listitem");
    expect(items.map((li) => li.querySelector("[data-level]").textContent)).toEqual(["A1", "A2", "B1", "B2", "C1", "C2"]);

    expect(document.body.textContent).not.toMatch(/[\u2013\u2014]/);
  });

  it("a hub that cannot load shows an error with Retry; after a Retry that works, focus is on the title", async () => {
    api.getExamHub.mockRejectedValueOnce(new Error("boom"));
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent(en.examPrep.hub.error);
    await userEvent.click(screen.getByRole("button", { name: en.common.retry }));
    expect(await screen.findByRole("list", { name: en.examPrep.hub.sectionsLabel })).toBeInTheDocument();
    const title = screen.getByRole("heading", { level: 1, name: en.examPrep.hub.title });
    await waitFor(() => expect(title).toHaveFocus());
  });

  it("for a learner of English, the sections and the facts are dimmed under Coming soon", async () => {
    authValue = { user: { target_language: "en" } };
    renderPage();
    const list = await screen.findByRole("list", { name: en.examPrep.hub.sectionsLabel });
    const badge = screen.getByLabelText(en.common.comingSoon);
    const dimmed = badge.parentElement.querySelector(".opacity-60");
    expect(dimmed).toContainElement(list);
    expect(dimmed).toContainElement(screen.getByRole("region", { name: "TEF" }));
    // The header stays clear.
    expect(dimmed).not.toContainElement(screen.getByRole("heading", { level: 1 }));
  });

  it("a learner of French sees no Coming soon", async () => {
    renderPage();
    await screen.findByRole("list", { name: en.examPrep.hub.sectionsLabel });
    expect(screen.queryByLabelText(en.common.comingSoon)).not.toBeInTheDocument();
  });

  it("speaks French with tu, with the same keys", async () => {
    expect(keyPaths(fr.examPrep)).toEqual(keyPaths(en.examPrep));
    expect(JSON.stringify(fr.examPrep)).not.toMatch(/\bvous\b/i);
    expect(JSON.stringify(en.examPrep)).not.toMatch(/[\u2013\u2014]/);
    expect(JSON.stringify(fr.examPrep)).not.toMatch(/[\u2013\u2014]/);
    await i18n.changeLanguage("fr");
    renderPage();
    expect(screen.getByRole("heading", { level: 1, name: fr.examPrep.hub.title })).toBeInTheDocument();
    const list = await screen.findByRole("list", { name: fr.examPrep.hub.sectionsLabel });
    expect(within(list).getAllByRole("link")[1]).toHaveAccessibleName(
      `${fr.examPrep.sections.CE.name} ${fr.examPrep.sections.CE.skill} · 4 exercices · 2 séances terminées · Niveau B1`,
    );
  });

  describe("exam mode", () => {
    const withExam = (extra = {}) => {
      const sections = structuredClone(SECTIONS).map((x) => ({
        ...x,
        exam_short_available: x.code === "CE" || x.code === "CO",
        unfinished_exam: null,
      }));
      sections.forEach((x) => Object.assign(x, extra[x.code]));
      api.getExamHub.mockResolvedValue({ data: { sections } });
    };
    const ceTile = async () => {
      const list = await screen.findByRole("list", { name: en.examPrep.hub.sectionsLabel });
      return within(list).getAllByRole("listitem")[1];
    };

    const startLink = { name: new RegExp(en.examMode.hub.start) };

    it("offers Mode examen only where there is something to draw, linking to the start screen", async () => {
      withExam();
      renderPage();
      const list = await screen.findByRole("list", { name: en.examPrep.hub.sectionsLabel });
      const links = within(list).getAllByRole("link", startLink);
      // CO and CE, not EE or EO.
      expect(links.map((a) => a.getAttribute("href"))).toEqual(["/exam-prep/CO/exam/start", "/exam-prep/CE/exam/start"]);
      expect(within(list).getAllByText(en.examMode.hub.startLine)).toHaveLength(2);
      expect(en.examMode.hub.startLine).toBe("Short test, with or without timer");
      await userEvent.click(links[1]);
      expect(screen.getByTestId("where")).toHaveTextContent("/exam-prep/CE/exam/start");
      expect(api.startExamMode).not.toHaveBeenCalled();
    });

    it("offers Mode examen on writing with its own line", async () => {
      withExam({ EE: { exam_short_available: true } });
      renderPage();
      const list = await screen.findByRole("list", { name: en.examPrep.hub.sectionsLabel });
      const link = within(within(list).getAllByRole("listitem")[2]).getByRole("link", startLink);
      expect(link).toHaveAttribute("href", "/exam-prep/EE/exam/start");
      expect(link).toHaveTextContent(en.examMode.hub.startLineWriting);
      expect(fr.examMode.hub.startLineWriting).toBe("Complète ou une tâche, avec ou sans chrono");
    });

    it("an unfinished writing test reads Reprendre, with New test under it", async () => {
      withExam({ EE: { unfinished_exam: { session_id: 79, kind: "exam_full", timed: false, paused: false } } });
      renderPage();
      const list = await screen.findByRole("list", { name: en.examPrep.hub.sectionsLabel });
      const tile = within(list).getAllByRole("listitem")[2];
      expect(within(tile).getByRole("link", { name: new RegExp(en.examMode.hub.resume) })).toHaveAttribute(
        "href",
        "/exam-prep/EE/exam/79",
      );
      expect(within(tile).getByRole("link", { name: en.examMode.hub.newTest })).toHaveAttribute(
        "href",
        "/exam-prep/EE/exam/start",
      );
    });

    it("keeps the tiles as the section links", async () => {
      withExam();
      renderPage();
      const list = await screen.findByRole("list", { name: en.examPrep.hub.sectionsLabel });
      expect(
        within(list)
          .getAllByRole("link")
          .map((a) => a.getAttribute("href"))
          .filter((href) => !href.endsWith("/exam/start")),
      ).toEqual(CODES.map((c) => `/exam-prep/${c}`));
    });

    it("an unfinished test reads Reprendre with the time left and goes back to it without starting", async () => {
      vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-20T10:00:00Z"));
      withExam({
        CE: { unfinished_exam: { session_id: 77, kind: "exam_short", deadline_at: "2026-12-20T10:12:10Z" } },
      });
      renderPage();
      const tile = await ceTile();
      const link = within(tile).getByRole("link", { name: new RegExp(en.examMode.hub.resume) });
      // Rounded up to the minute.
      expect(link).toHaveTextContent("13 min left");
      expect(within(tile).queryByRole("link", startLink)).not.toBeInTheDocument();
      // A new test stays possible: the start screen says the old one will end.
      expect(within(tile).getByRole("link", { name: en.examMode.hub.newTest })).toHaveAttribute(
        "href",
        "/exam-prep/CE/exam/start",
      );
      await userEvent.click(link);
      expect(api.startExamMode).not.toHaveBeenCalled();
      expect(screen.getByTestId("where")).toHaveTextContent("/exam-prep/CE/exam/77");
      vi.restoreAllMocks();
    });

    it.each([
      ["a paused test, the time left when it stopped", { timed: true, paused: true, remaining_seconds: 610 }, "Paused, 11 min left"],
      ["a test paused at the last second", { timed: true, paused: true, remaining_seconds: 0 }, "Paused, 1 min left"],
      ["an untimed test", { timed: false, paused: false, remaining_seconds: null, deadline_at: null }, "Without timer"],
      ["a paused untimed test", { timed: false, paused: true, remaining_seconds: null, deadline_at: null }, "Without timer"],
    ])("Reprendre says, for %s", async (_name, clock, line) => {
      withExam({ CE: { unfinished_exam: { session_id: 77, kind: "exam_short", ...clock } } });
      renderPage();
      const tile = await ceTile();
      const link = within(tile).getByRole("link", { name: new RegExp(en.examMode.hub.resume) });
      expect(link).toHaveTextContent(line);
      expect(link).toHaveAttribute("href", "/exam-prep/CE/exam/77");
    });

    it("New test under Reprendre goes to the start screen without starting", async () => {
      await i18n.changeLanguage("fr");
      withExam({ CO: { unfinished_exam: { session_id: 78, kind: "exam_short", timed: false, paused: true } } });
      renderPage();
      const list = await screen.findByRole("list", { name: fr.examPrep.hub.sectionsLabel });
      const tile = within(list).getAllByRole("listitem")[0];
      const fresh = within(tile).getByRole("link", { name: "Nouvelle épreuve" });
      await userEvent.click(fresh);
      expect(screen.getByTestId("where")).toHaveTextContent("/exam-prep/CO/exam/start");
      expect(api.startExamMode).not.toHaveBeenCalled();
    });

    it("a learner of English sees no exam action, whatever the server says", async () => {
      authValue = { user: { target_language: "en" } };
      withExam({ CE: { unfinished_exam: { session_id: 77, kind: "exam_short", deadline_at: "2026-12-20T10:12:10Z" } } });
      renderPage();
      await screen.findByRole("list", { name: en.examPrep.hub.sectionsLabel });
      expect(screen.queryByRole("link", { name: new RegExp(en.examMode.hub.start) })).not.toBeInTheDocument();
      expect(screen.queryByText(en.examMode.hub.resume)).not.toBeInTheDocument();
      expect(screen.queryByText(en.examMode.hub.newTest)).not.toBeInTheDocument();
    });

    it("a section with nothing to draw shows no action", async () => {
      withExam({ CE: { exam_short_available: false }, CO: { exam_short_available: false } });
      renderPage();
      await screen.findByRole("list", { name: en.examPrep.hub.sectionsLabel });
      expect(screen.queryByRole("link", { name: new RegExp(en.examMode.hub.start) })).not.toBeInTheDocument();
    });

    it("has the same hub keys in both languages, with tu and no dash", () => {
      expect(keyPaths(fr.examMode)).toEqual(keyPaths(en.examMode));
      expect(JSON.stringify(fr.examMode.hub)).not.toMatch(/\bvous\b|[\u2013\u2014]/i);
      expect(fr.examMode.hub.start).toBe("Mode examen");
      expect(fr.examMode.hub.resume).toBe("Reprendre");
      expect(fr.examMode.hub.startLine).toBe("Épreuve courte, avec ou sans chrono");
      expect(fr.examMode.hub.pausedLeft).toBe("En pause, il reste {{minutes}} min");
      expect(fr.examMode.hub.untimed).toBe("Sans chrono");
    });
  });

  describe("training", () => {
    const withTraining = (extra = {}) =>
      api.getExamHub.mockResolvedValue({
        data: {
          sections: SECTIONS.map((s) => ({ ...s, training_available: s.code !== "EO", ...extra[s.code] })),
        },
      });
    const trainingLinks = () => screen.queryAllByRole("link", { name: /Entraînement With help, no timer/ });

    it("stands under reading, listening and writing, and the page says what sets it apart", async () => {
      withTraining();
      renderPage();
      await screen.findByRole("list", { name: en.examPrep.hub.sectionsLabel });
      expect(trainingLinks().map((a) => a.getAttribute("href"))).toEqual([
        "/exam-prep/CO/training",
        "/exam-prep/CE/training",
        "/exam-prep/EE/training",
      ]);
      const lines = screen.getByText(/like the day of the exam/).parentElement.children;
      expect([...lines].map((line) => line.textContent)).toEqual([
        "Exercises: open a section and work level by level. They count towards your level.",
        "Mode examen: like the day of the exam, with no help. It counts too.",
        "Entraînement: with help, no timer. It does not count.",
      ]);
      expect(within(lines[0]).getByText("Exercises")).not.toHaveAttribute("lang");
      expect(within(lines[1]).getByText("Mode examen")).toHaveAttribute("lang", "fr");
    });

    it("keeps the actions of every section in the same place, the small links under them", async () => {
      withTraining({
        CO: { unfinished_exam: { session_id: 77, kind: "exam_short", timed: false } },
        CE: { exam_short_available: true },
        EE: { exam_short_available: true, unfinished_training: { session_id: 5 } },
      });
      renderPage();
      const list = await screen.findByRole("list", { name: en.examPrep.hub.sectionsLabel });
      const items = within(list).getAllByRole("listitem");
      // One row for the tile, one for exam mode, one for training, one for the small links.
      items.forEach((item) => {
        expect(item).toHaveClass("grid", "row-span-4", "grid-rows-subgrid");
        expect(item.children).toHaveLength(4);
      });
      const names = (row) => items.map((item) => item.children[row].textContent);
      expect(names(1)).toEqual(["Reprendre Without timer", "Mode examen Short test, with or without timer", expect.stringMatching(/^Mode examen/), ""]);
      expect(names(2)).toEqual([
        expect.stringMatching(/^Entraînement/),
        expect.stringMatching(/^Entraînement/),
        expect.stringMatching(/^Reprendre l'entraînement/),
        "",
      ]);
      expect(names(3)).toEqual(["New test", "", "New training", ""]);
    });

    it("leads back to a text in progress, or to a new one", async () => {
      withTraining({ EE: { unfinished_training: { session_id: 5 } } });
      renderPage();
      const back = await screen.findByRole("link", { name: /Reprendre l'entraînement/ });
      expect(back).toHaveAttribute("href", "/exam-prep/EE/training/5");
      expect(screen.getByRole("link", { name: "New training" })).toHaveAttribute("href", "/exam-prep/EE/training");
    });

    it("a learner of English sees nothing new, whatever the server says", async () => {
      authValue = { user: { target_language: "en" } };
      withTraining({ EE: { unfinished_training: { session_id: 5 } } });
      renderPage();
      await screen.findByRole("list", { name: en.examPrep.hub.sectionsLabel });
      expect(screen.queryByText(/ntraînement/)).toBeNull();
      expect(screen.queryByText(/like the day of the exam/)).toBeNull();
    });
  });
});
