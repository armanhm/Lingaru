import { afterEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import i18n from "../../../../i18n";
import fr from "../../../../locales/fr.json";
import en from "../../../../locales/en.json";
import SectionTile from "../SectionTile";

const show = async (lang, exam, status = "at_target") => {
  await i18n.changeLanguage(lang);
  render(
    <ul>
      <SectionTile
        section={{
          skill: "writing",
          exam: { band: "B2", below: false, confirmed: true, tests: 5, full: 0, ...exam },
          daily: { band: null, answers: 0, practised: false },
          status,
        }}
      />
    </ul>,
  );
};

afterEach(() => i18n.changeLanguage("en"));

describe("SectionTile", () => {
  it.each([
    ["fr", { tests: 5, full: 1 }, "Estimé sur 5 épreuves, dont 1 complète"],
    ["fr", { tests: 5, full: 2 }, "Estimé sur 5 épreuves, dont 2 complètes"],
    ["fr", { tests: 5 }, "Estimé sur 5 épreuves"],
    ["fr", { tests: 1 }, "Estimé sur 1 épreuve"],
    ["fr", { tests: 1, full: 1 }, "Estimé sur 1 épreuve complète"],
    ["en", { tests: 5, full: 1 }, "Based on 5 tests, 1 of them full"],
    ["en", { tests: 5, full: 2 }, "Based on 5 tests, 2 of them full"],
    ["en", { tests: 5 }, "Based on 5 tests"],
    ["en", { tests: 1 }, "Based on 1 test"],
    ["en", { tests: 1, full: 1 }, "Based on 1 full test"],
  ])("says in %s what the level rests on: %o", async (lang, exam, line) => {
    await show(lang, exam);
    expect(screen.getByText(line)).toBeInTheDocument();
    expect(screen.getByText("B2")).toBeInTheDocument();
  });

  it.each([
    ["fr", "B2, à confirmer", "environ NCLC 7 à 8", "Estimé sur 1 épreuve complète"],
    ["en", "B2, to confirm", "about NCLC 7 to 8", "Based on 1 full test"],
  ])("a level to confirm says so in %s", async (lang, band, range, line) => {
    await show(lang, { confirmed: false, tests: 1, full: 1 }, "not_enough");
    expect(screen.getByText(band)).toBeInTheDocument();
    expect(screen.queryByText("B2")).toBeNull();
    expect(screen.getByText(range)).toBeInTheDocument();
    expect(screen.getByText(line)).toBeInTheDocument();
  });

  it.each([
    ["fr", 0, "0 épreuve, pas encore assez pour estimer ton niveau"],
    ["fr", 1, "1 épreuve, pas encore assez pour estimer ton niveau"],
    ["fr", 2, "2 épreuves, pas encore assez pour estimer ton niveau"],
    ["en", 0, "0 tests, not enough yet to estimate your level"],
    ["en", 1, "1 test, not enough yet to estimate your level"],
    ["en", 2, "2 tests, not enough yet to estimate your level"],
  ])("without a level, in %s with %i tests", async (lang, tests, line) => {
    await show(lang, { band: null, confirmed: false, tests }, "not_enough");
    expect(screen.getByText("?")).toBeInTheDocument();
    expect(screen.getByText(line)).toBeInTheDocument();
  });

  it("below a level: no range, and never to confirm", async () => {
    await show("fr", { below: true, confirmed: false, tests: 6 }, "below_target");
    expect(screen.getByText("sous B2")).toBeInTheDocument();
    expect(screen.getByText("Estimé sur 6 épreuves")).toBeInTheDocument();
    expect(screen.queryByText(/NCLC/)).toBeNull();
    expect(screen.queryByText(/confirmer/)).toBeNull();
  });

  it("no longer names a number of tests needed", () => {
    for (const copy of [fr.report, en.report]) {
      expect(JSON.stringify(copy)).not.toMatch(/3 needed|il en faut/);
    }
  });
});
