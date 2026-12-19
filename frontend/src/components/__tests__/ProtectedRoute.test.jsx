import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import i18n from "../../i18n";

const auth = vi.hoisted(() => ({ value: {} }));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => auth.value }));

import ProtectedRoute from "../ProtectedRoute";

function LoginStub() {
  const from = useLocation().state?.from;
  return <p>login page{from ? ` from ${from.pathname}${from.search}${from.hash}` : ""}</p>;
}

const renderAt = (path) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/login" element={<LoginStub />} />
        <Route path="*" element={<ProtectedRoute><p>private page</p></ProtectedRoute>} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(async () => {
  auth.value = { user: null, loading: false, bootFailed: false, retryBoot: vi.fn() };
  await act(() => i18n.changeLanguage("en"));
});
afterEach(async () => {
  await act(() => i18n.changeLanguage("en"));
});

describe("ProtectedRoute", () => {
  it("shows the page to a signed-in learner", () => {
    auth.value.user = { username: "ada" };
    renderAt("/practice");
    expect(screen.getByText("private page")).toBeInTheDocument();
  });

  it("sends a signed-out learner to sign in", () => {
    renderAt("/practice");
    expect(screen.getByText(/^login page/)).toBeInTheDocument();
  });

  it("remembers the page the learner asked for, with its query and hash", () => {
    renderAt("/practice/exam/listening?part=2#q3");
    expect(screen.getByText("login page from /practice/exam/listening?part=2#q3")).toBeInTheDocument();
  });

  it("offers to try again, without sending the learner to sign in, when the server could not be reached", async () => {
    auth.value.bootFailed = true;
    renderAt("/practice");
    expect(screen.queryByText(/^login page/)).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent("Lingaru could not reach the server.");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(auth.value.retryBoot).toHaveBeenCalledTimes(1);
  });

  it("speaks French when the server could not be reached", async () => {
    auth.value.bootFailed = true;
    await act(() => i18n.changeLanguage("fr"));
    renderAt("/practice");
    expect(screen.getByRole("alert")).toHaveTextContent("Lingaru n'a pas pu joindre le serveur.");
  });
});
