import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, within, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";
import en from "../../locales/en.json";
import { publicRoute } from "../../test/routeTable";
import NotFound from "../NotFound";

beforeEach(async () => {
  await act(() => i18n.changeLanguage("en"));
});

describe("NotFound, the missing page", () => {
  it("declares the sky at its route", () =>
    expect(publicRoute("*")).toEqual({ element: "<Surface sky><NotFound /></Surface>" }));

  it("is one PageState with a way home, in its own main", () => {
    render(
      <MemoryRouter>
        <NotFound />
      </MemoryRouter>,
    );
    const main = screen.getByRole("main");
    expect(main.querySelectorAll("[data-page-state]")).toHaveLength(1);
    expect(within(main).getByText(en.common.notFound)).toBeInTheDocument();
    expect(within(main).getByRole("link", { name: "Back to Today" })).toHaveAttribute("href", "/today");
    expect(within(main).getByRole("heading", { level: 1, name: "Page not found" })).toHaveClass("sr-only");
  });
});
