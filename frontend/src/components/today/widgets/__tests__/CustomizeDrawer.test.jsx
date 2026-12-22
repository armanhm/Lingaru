import { describe, it, expect, vi, beforeEach } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import i18n from "../../../../i18n";

const patchMock = vi.fn();
vi.mock("../../../../api/client", () => ({
  default: { patch: (...args) => patchMock(...args) },
}));

const refreshUser = vi.fn();
const authValue = { user: null, refreshUser };
vi.mock("../../../../contexts/AuthContext", () => ({
  useAuth: () => authValue,
}));

import { CustomizeDrawer } from "../CustomizeDrawer";

function Harness({ user }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Customize
      </button>
      <CustomizeDrawer open={open} onOpenChange={setOpen} user={user} />
    </div>
  );
}

beforeEach(async () => {
  patchMock.mockReset();
  refreshUser.mockReset();
  patchMock.mockResolvedValue({ data: {} });
  refreshUser.mockResolvedValue();
  await i18n.changeLanguage("en");
});

describe("CustomizeDrawer", () => {
  it("sends only today_widgets when saving reordered and toggled widgets", async () => {
    const user = {
      mode: "general",
      preferences: { menu_position: "left", flashcard_count: 25 },
    };
    authValue.user = user;

    render(<Harness user={user} />);
    fireEvent.click(screen.getByRole("button", { name: "Customize" }));

    // Enable Quick Ask and move Word or trap of the day up to position 0.
    fireEvent.click(screen.getByRole("checkbox", { name: "Quick Ask" }));
    fireEvent.click(screen.getByRole("button", { name: "Move Word or trap of the day up" }));

    fireEvent.click(screen.getByRole("button", { name: "Save layout" }));

    await waitFor(() => expect(patchMock).toHaveBeenCalledTimes(1));
    // Only today_widgets is sent: the server merges it, so a newer menu_position
    // saved from another tab or device is never overwritten by this one.
    expect(patchMock).toHaveBeenCalledWith("/users/me/", {
      preferences: {
        today_widgets: {
          order: ["word_of_day", "daily_goal", "rhythm", "readiness", "quick_ask"],
          hidden: ["readiness"],
        },
      },
    });
    expect(refreshUser).toHaveBeenCalledTimes(1);
  });

  it("sends today_widgets null when resetting to mode defaults", async () => {
    const user = {
      mode: "exam",
      preferences: {
        menu_position: "top",
        today_widgets: { order: ["rhythm"], hidden: ["readiness"] },
      },
    };
    authValue.user = user;

    render(<Harness user={user} />);
    fireEvent.click(screen.getByRole("button", { name: "Customize" }));
    fireEvent.click(screen.getByRole("button", { name: "Reset to defaults" }));

    await waitFor(() => expect(patchMock).toHaveBeenCalledTimes(1));
    expect(patchMock).toHaveBeenCalledWith("/users/me/", {
      preferences: { today_widgets: null },
    });
  });

  it("restores focus to the Customize button on Escape", async () => {
    const user = { mode: "general", preferences: {} };
    authValue.user = user;

    render(<Harness user={user} />);
    const trigger = screen.getByRole("button", { name: "Customize" });
    trigger.focus();
    fireEvent.click(trigger);

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.keyDown(document.activeElement, { key: "Escape" });

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("shows an alert error and stays open when saving fails", async () => {
    patchMock.mockRejectedValueOnce(new Error("boom"));
    const user = { mode: "general", preferences: { menu_position: "left" } };
    authValue.user = user;

    render(<Harness user={user} />);
    fireEvent.click(screen.getByRole("button", { name: "Customize" }));
    fireEvent.click(screen.getByRole("button", { name: "Save layout" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save your layout. Try again.");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("does not report a failed save when the save worked but refreshing the user failed", async () => {
    refreshUser.mockRejectedValueOnce(new Error("offline"));
    const user = { mode: "general", preferences: {} };
    authValue.user = user;

    render(<Harness user={user} />);
    fireEvent.click(screen.getByRole("button", { name: "Customize" }));
    fireEvent.click(screen.getByRole("button", { name: "Save layout" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(patchMock).toHaveBeenCalledTimes(1);
    expect(refreshUser).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
