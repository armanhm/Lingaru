import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import i18n from "../../i18n";
import en from "../../locales/en.json";
import fr from "../../locales/fr.json";

const auth = vi.hoisted(() => ({ user: { username: "camille", target_language: "fr" } }));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("../../api/progress", () => ({
  getConjugationVerbs: vi.fn(),
  checkConjugation: vi.fn(),
}));

import { getConjugationVerbs, checkConjugation } from "../../api/progress";
import { shellRoute } from "../../test/routeTable";
import ConjugationDrill from "../ConjugationDrill";

const VERBS = { data: { verbs: ["parler", "finir"], tenses: ["présent", "imparfait"] } };
// The right forms of parler in the present, by pronoun.
const PARLER = { je: "parle", tu: "parles", "il/elle": "parle", nous: "parlons", vous: "parlez", "ils/elles": "parlent" };

function Where() {
  const location = useLocation();
  return <p>at {location.pathname + location.search}</p>;
}

function open(path = "/practice/conjugation") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/practice/conjugation" element={<ConjugationDrill />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

// The server's verdict: right when the answer is the form of parler above.
function judgeParler() {
  checkConjugation.mockImplementation((_verb, _tense, subject, answer) =>
    Promise.resolve({ data: { is_correct: answer === PARLER[subject], correct_answer: PARLER[subject] } }),
  );
}

async function start(user) {
  await user.click(await screen.findByRole("button", { name: en.practice.conjugation.start }));
}

async function answer(user, text) {
  await user.type(screen.getByRole("textbox"), `${text}{Enter}`);
}

const keys = (o, prefix = "") =>
  Object.entries(o)
    .flatMap(([k, v]) => (v && typeof v === "object" ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`]))
    .sort();

beforeEach(async () => {
  await i18n.changeLanguage("en");
  vi.clearAllMocks();
  auth.user = { username: "camille", target_language: "fr" };
  getConjugationVerbs.mockResolvedValue(structuredClone(VERBS));
  judgeParler();
});
afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("Conjugation drill", () => {
  it("is an exercise on the sky in focus", () => {
    expect(shellRoute("practice/conjugation")).toEqual({
      element: "<Surface sky focus><ConjugationDrill /></Surface>",
      inGroup: false,
    });
  });

  it("sets up a verb and a tense, then asks the six pronouns in order", async () => {
    const user = userEvent.setup();
    open();
    await user.selectOptions(await screen.findByLabelText(en.practice.conjugation.verb), "finir");
    await user.selectOptions(screen.getByLabelText(en.practice.conjugation.tense), "imparfait");
    await start(user);
    const card = screen.getByRole("region", { name: "je" });
    expect(within(card).getByText("finir · imparfait")).toBeInTheDocument();
    expect(screen.getByText("0 of 6")).toBeInTheDocument();
  });

  it("starts at once with ?verb= from the address, as before", async () => {
    open("/practice/conjugation?verb=finir");
    const field = await screen.findByRole("textbox");
    expect(field).toHaveFocus();
    expect(screen.getByText("finir · présent")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: en.practice.conjugation.start })).toBeNull();
  });

  it("checks an answer with the same call and shows Right, focus on the card", async () => {
    const user = userEvent.setup();
    open();
    await start(user);
    await answer(user, "parle");
    expect(checkConjugation).toHaveBeenCalledWith("parler", "présent", "je", "parle");
    expect(await screen.findByText(en.exercise.feedback.right)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("region")).toHaveFocus());
    expect(screen.getByText("1 of 6")).toBeInTheDocument();
  });

  it("a wrong answer is struck through with the right one beside it", async () => {
    const user = userEvent.setup();
    open();
    await start(user);
    await answer(user, "parlons");
    expect(await screen.findByText(en.exercise.feedback.wrong)).toBeInTheDocument();
    expect(screen.getByText("parlons").closest("del")).not.toBeNull();
    expect(screen.getByText("parle").closest("ins")).not.toBeNull();
  });

  it("Next and Enter both bring the next pronoun, with focus in its field", async () => {
    const user = userEvent.setup();
    open();
    await start(user);
    await answer(user, "parle");
    await screen.findByText(en.exercise.feedback.right);
    await waitFor(() => expect(screen.getByRole("region")).toHaveFocus());
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("region", { name: "tu" })).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveFocus();
    await answer(user, "parles");
    await user.click(await screen.findByRole("button", { name: en.practice.conjugation.next }));
    expect(await screen.findByRole("region", { name: "il/elle" })).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveFocus();
    expect(checkConjugation).toHaveBeenCalledTimes(2);
  });

  it("sends one answer however fast Check is pressed twice", async () => {
    const user = userEvent.setup();
    checkConjugation.mockReturnValue(new Promise(() => {}));
    open();
    await start(user);
    await user.type(screen.getByRole("textbox"), "parle");
    const form = screen.getByRole("textbox").closest("form");
    fireEvent.submit(form);
    fireEvent.submit(form);
    await user.click(screen.getByRole("button", { name: en.practice.conjugation.check }));
    expect(checkConjugation).toHaveBeenCalledTimes(1);
  });

  it("ends with the score, each pronoun's answer and Again for the same verb and tense", async () => {
    const user = userEvent.setup();
    open();
    await start(user);
    const given = ["parle", "parles", "parle", "parlez", "parlez", "parlent"];
    for (const [i, text] of given.entries()) {
      await answer(user, text);
      const label = i < 5 ? en.practice.conjugation.next : en.practice.conjugation.seeResults;
      await user.click(await screen.findByRole("button", { name: label }));
    }
    expect(await screen.findByRole("heading", { name: en.exercise.end.title })).toBeInTheDocument();
    expect(screen.getByText("5 of 6 right")).toBeInTheDocument();
    expect(screen.getByText("1 to review")).toBeInTheDocument();
    const list = screen.getByRole("list", { name: en.practice.conjugation.results });
    expect(within(list).getAllByRole("listitem")).toHaveLength(6);
    // nous was wrong: struck through, the right form beside it.
    const nous = within(list).getAllByRole("listitem")[3];
    expect(within(nous).getByText("parlez").closest("del")).not.toBeNull();
    expect(within(nous).getByText("parlons").closest("ins")).not.toBeNull();
    await waitFor(() => expect(screen.getByRole("region")).toHaveFocus());

    await user.click(screen.getByRole("button", { name: en.exercise.end.again }));
    expect(await screen.findByRole("region", { name: "je" })).toBeInTheDocument();
    expect(screen.getByText("parler · présent")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("region")).toHaveFocus());
    expect(screen.getByText("0 of 6")).toBeInTheDocument();
    expect(getConjugationVerbs).toHaveBeenCalledTimes(1);
  });

  it("a failed check says so in the card and keeps the typed answer", async () => {
    const user = userEvent.setup();
    checkConjugation.mockRejectedValueOnce(new Error("offline"));
    open();
    await start(user);
    await answer(user, "parle");
    expect(await screen.findByRole("alert")).toHaveTextContent(en.practice.conjugation.checkError);
    expect(screen.getByRole("textbox")).toHaveValue("parle");
    expect(screen.getByText("0 of 6")).toBeInTheDocument();

    // Checked again, it counts once; the round still counts six.
    await user.click(screen.getByRole("button", { name: en.practice.conjugation.check }));
    await screen.findByText(en.exercise.feedback.right);
    expect(screen.queryByRole("alert")).toBeNull();
    for (const [i, text] of ["parles", "parle", "parlons", "parlez", "parlent"].entries()) {
      await user.click(screen.getByRole("button", { name: en.practice.conjugation.next }));
      await answer(user, text);
      await screen.findByText(i < 4 ? en.practice.conjugation.next : en.practice.conjugation.seeResults);
    }
    await user.click(screen.getByRole("button", { name: en.practice.conjugation.seeResults }));
    expect(await screen.findByText("6 of 6 right")).toBeInTheDocument();
  });

  describe("with the forms the bank has", () => {
    const SIX = ["je", "tu", "il/elle", "nous", "vous", "ils/elles"];
    const ELIDED = ["j'", ...SIX.slice(1)];
    const FORMS = {
      verbs: ["aimer", "avoir", "falloir"],
      tenses: ["conditionnel", "passe_compose", "present"],
      conjugations: {
        aimer: { passe_compose: ELIDED, present: ELIDED },
        avoir: { conditionnel: ELIDED, passe_compose: ELIDED, present: ELIDED },
        falloir: { present: ["il/elle", "nous"] },
      },
    };
    const tenses = () => within(screen.getByLabelText(en.practice.conjugation.tense)).getAllByRole("option").map((o) => o.value);
    const next = (user, last) =>
      user.click(screen.getByRole("button", { name: en.practice.conjugation[last ? "seeResults" : "next"] }));

    beforeEach(() => getConjugationVerbs.mockResolvedValue({ data: structuredClone(FORMS) }));

    it("offers only the tenses the chosen verb has", async () => {
      const user = userEvent.setup();
      open();
      const verb = await screen.findByLabelText(en.practice.conjugation.verb);
      expect(tenses()).toEqual(["passe_compose", "present"]);
      await user.selectOptions(verb, "avoir");
      expect(tenses()).toEqual(["conditionnel", "passe_compose", "present"]);
      // The tense chosen stays when the next verb has it, else its first one is taken.
      expect(screen.getByLabelText(en.practice.conjugation.tense)).toHaveValue("passe_compose");
      await user.selectOptions(screen.getByLabelText(en.practice.conjugation.tense), "conditionnel");
      await user.selectOptions(verb, "aimer");
      expect(screen.getByLabelText(en.practice.conjugation.tense)).toHaveValue("passe_compose");
      await start(user);
      expect(screen.getByText("aimer · passe_compose")).toBeInTheDocument();
    });

    it("starts ?verb= in the first tense that verb has", async () => {
      open("/practice/conjugation?verb=falloir");
      expect(await screen.findByText("falloir · present")).toBeInTheDocument();
    });

    it("shows a verb with its accents, and asks the server by its key", async () => {
      const user = userEvent.setup();
      getConjugationVerbs.mockResolvedValue({ data: {
        verbs: ["etre", "parler"], tenses: ["present"], labels: { etre: "être" },
        conjugations: { etre: { present: ["vous"] }, parler: { present: ["vous"] } },
      } });
      checkConjugation.mockResolvedValue({ data: { is_correct: true, correct_answer: "êtes" } });
      open();
      const verb = await screen.findByLabelText(en.practice.conjugation.verb);
      expect(within(verb).getAllByRole("option").map((o) => o.textContent)).toEqual(["être", "parler"]);
      await start(user);
      expect(screen.getByText("être · present")).toBeInTheDocument();
      await answer(user, "êtes");
      expect(checkConjugation).toHaveBeenCalledWith("etre", "present", "vous", "êtes");
      await screen.findByText(en.exercise.feedback.right);
      await next(user, true);
      await screen.findByText("1 of 1 right");
      expect(screen.getByText("être · present")).toBeInTheDocument();
    });

    it("shows a tense by its name, and asks the server by its key", async () => {
      const user = userEvent.setup();
      getConjugationVerbs.mockResolvedValue({ data: {
        verbs: ["aller"], tenses: ["imparfait", "passe_compose"], labels: {},
        tense_labels: { passe_compose: "passé composé" },
        conjugations: { aller: { imparfait: ["vous"], passe_compose: ["vous"] } },
      } });
      checkConjugation.mockResolvedValue({ data: { is_correct: true, correct_answer: "êtes allé(e)(s)" } });
      open();
      const tense = await screen.findByLabelText(en.practice.conjugation.tense);
      expect(within(tense).getAllByRole("option").map((o) => o.textContent)).toEqual(["imparfait", "passé composé"]);
      await user.selectOptions(tense, "passé composé");
      await start(user);
      expect(screen.getByText("aller · passé composé")).toBeInTheDocument();
      await answer(user, "êtes allés");
      expect(checkConjugation).toHaveBeenCalledWith("aller", "passe_compose", "vous", "êtes allés");
      await screen.findByText(en.exercise.feedback.right);
      await next(user, true);
      await screen.findByText("1 of 1 right");
      expect(screen.getByText("aller · passé composé")).toBeInTheDocument();
    });

    it("asks only the pronouns that have a question", async () => {
      const user = userEvent.setup();
      checkConjugation.mockResolvedValue({ data: { is_correct: true, correct_answer: "faut" } });
      open("/practice/conjugation?verb=falloir");
      expect(await screen.findByRole("region", { name: "il/elle" })).toBeInTheDocument();
      expect(screen.getByText("0 of 2")).toBeInTheDocument();
      await answer(user, "faut");
      await screen.findByText(en.exercise.feedback.right);
      await next(user);
      await answer(user, "faut");
      await screen.findByText("2 of 2");
      await next(user, true);
      expect(await screen.findByText("2 of 2 right")).toBeInTheDocument();
    });

    it("writes j' and its form as one word, asked, checked and at the end", async () => {
      const user = userEvent.setup();
      getConjugationVerbs.mockResolvedValue({ data: { verbs: ["avoir"], tenses: ["present"], conjugations: { avoir: { present: ["j'"] } } } });
      checkConjugation.mockResolvedValue({ data: { is_correct: false, correct_answer: "ai", explanation: "" } });
      open("/practice/conjugation?verb=avoir");
      const card = await screen.findByRole("region", { name: "j'" });
      expect(card.textContent).toContain("j'______");
      await answer(user, "a");
      expect(checkConjugation).toHaveBeenCalledWith("avoir", "present", "j'", "a");
      expect((await screen.findByText("j'a")).closest("del")).not.toBeNull();
      expect(screen.getByText("j'ai").closest("ins")).not.toBeNull();
      await next(user, true);
      const row = within(await screen.findByRole("list", { name: en.practice.conjugation.results })).getByRole("listitem");
      expect(within(row).getByText("je")).toBeInTheDocument();
      expect(within(row).getByText("j'ai").closest("ins")).not.toBeNull();
    });

    it("does not double a j' the learner typed", async () => {
      const user = userEvent.setup();
      checkConjugation.mockResolvedValue({ data: { is_correct: false, correct_answer: "ai" } });
      open("/practice/conjugation?verb=avoir");
      await screen.findByRole("textbox");
      await answer(user, "j\u2019a");
      expect((await screen.findByText("j\u2019a")).closest("del")).not.toBeNull();
    });

    it("a check that fails can be skipped: the next pronoun, its field in focus, no mistake", async () => {
      const user = userEvent.setup();
      open("/practice/conjugation?verb=falloir");
      await screen.findByRole("textbox");
      expect(screen.queryByRole("button", { name: en.practice.conjugation.skip })).toBeNull();
      checkConjugation.mockRejectedValueOnce({ response: { status: 404, data: { detail: "No data." } } });
      await answer(user, "faut");
      await user.click(await screen.findByRole("button", { name: en.practice.conjugation.skip }));
      expect(await screen.findByRole("region", { name: "nous" })).toBeInTheDocument();
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.getByRole("textbox")).toHaveValue("");
      expect(screen.getByRole("textbox")).toHaveFocus();
      expect(screen.getByText("1 of 2")).toBeInTheDocument();
      checkConjugation.mockResolvedValueOnce({ data: { is_correct: true, correct_answer: "x" } });
      await answer(user, "x");
      await screen.findByText(en.exercise.feedback.right);
      await next(user, true);
      expect(await screen.findByText("1 of 1 right")).toBeInTheDocument();
      expect(screen.getAllByRole("listitem")).toHaveLength(1);
    });

    it("offers no skip while the answer is checked again", async () => {
      const user = userEvent.setup();
      open("/practice/conjugation?verb=falloir");
      await screen.findByRole("textbox");
      checkConjugation.mockRejectedValueOnce(new Error("offline")).mockReturnValueOnce(new Promise(() => {}));
      await answer(user, "faut");
      await screen.findByRole("button", { name: en.practice.conjugation.skip });
      await user.click(screen.getByRole("button", { name: en.practice.conjugation.check }));
      expect(screen.queryByRole("button", { name: en.practice.conjugation.skip })).toBeNull();
    });

    it("goes back to the setup when every pronoun was skipped", async () => {
      const user = userEvent.setup();
      checkConjugation.mockRejectedValue(new Error("offline"));
      open("/practice/conjugation?verb=falloir");
      for (let i = 0; i < 2; i += 1) {
        await user.type(await screen.findByRole("textbox"), "x{Enter}");
        await user.click(await screen.findByRole("button", { name: en.practice.conjugation.skip }));
      }
      expect(await screen.findByRole("button", { name: en.practice.conjugation.start })).toBeInTheDocument();
      await waitFor(() => expect(screen.getByRole("region")).toHaveFocus());
    });
  });

  it("the server's reason for a failed check is shown when it gives one", async () => {
    const user = userEvent.setup();
    checkConjugation.mockRejectedValueOnce({ response: { data: { detail: "Unknown tense." } } });
    open();
    await start(user);
    await answer(user, "parle");
    expect(await screen.findByRole("alert")).toHaveTextContent("Unknown tense.");
  });

  it("verbs that cannot load show an error with Retry", async () => {
    const user = userEvent.setup();
    getConjugationVerbs.mockRejectedValueOnce(new Error("offline"));
    open();
    expect(await screen.findByRole("alert")).toHaveTextContent(en.practice.conjugation.loadError);
    // Leave is there in every state.
    expect(screen.getByRole("link", { name: en.exercise.leave })).toHaveAttribute("href", "/practice");
    await user.click(screen.getByRole("button", { name: en.common.retry }));
    expect(await screen.findByLabelText(en.practice.conjugation.verb)).toBeInTheDocument();
    expect(getConjugationVerbs).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(screen.getByRole("region")).toHaveFocus());
  });

  it("a learner of English sees it is coming, with the assistant and the way back", () => {
    auth.user = { username: "lea", target_language: "en" };
    getConjugationVerbs.mockReturnValue(new Promise(() => {}));
    open();
    expect(screen.getByText(en.common.comingSoonForEnglish)).toBeInTheDocument();
    expect(screen.getByText(en.common.askAssistantInstead)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: en.practice.conjugation.openAssistant })).toHaveAttribute("href", "/assistant");
    expect(screen.getByRole("link", { name: en.common.backToPractice })).toHaveAttribute("href", "/practice");
    expect(screen.getByRole("link", { name: en.exercise.leave })).toHaveAttribute("href", "/practice");
  });

  it("speaks French with tu, with the same keys", async () => {
    expect(keys(fr.practice.conjugation)).toEqual(keys(en.practice.conjugation));
    expect(keys(fr.practice.quiz)).toEqual(keys(en.practice.quiz));
    await i18n.changeLanguage("fr");
    open();
    expect(await screen.findByRole("button", { name: fr.practice.conjugation.start })).toBeInTheDocument();
    expect(screen.getByText(fr.practice.conjugation.setupLine)).toBeInTheDocument();
  });
});
