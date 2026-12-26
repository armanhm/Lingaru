import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import en from "../../locales/en.json";
import fr from "../../locales/fr.json";
import i18n from "../../i18n";

/*
 * The Assistant on the Chat pattern. The API, the memory notes and the
 * microphone are stand-ins: nothing here calls a real AI or speech service.
 * The made-up conversations are Camille's.
 */

const api = vi.hoisted(() => ({
  getAutomaticLevel: vi.fn(() => Promise.resolve({ data: { automatic: "B1" } })),
  sendChatMessage: vi.fn(),
  getConversations: vi.fn(),
  getConversation: vi.fn(),
  sendImageQuery: vi.fn(),
  sendVoiceChat: vi.fn(),
  getMessageCorrections: vi.fn(),
  dismissCorrection: vi.fn(),
}));
const memory = vi.hoisted(() => ({
  deleteMemoryNote: vi.fn(),
  getMemoryCount: vi.fn(),
  listMemoryNotes: vi.fn(),
}));
const mic = vi.hoisted(() => ({ start: vi.fn(), stop: vi.fn(), deny: false }));
const auth = vi.hoisted(() => ({
  user: { username: "camille", mode: "general", target_language: "fr" },
  logout: () => {},
}));

vi.mock("../../api/assistant", () => api);
vi.mock("../../api/memory", () => memory);
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("../../contexts/SkyContext", () => ({
  useSky: () => ({ phase: "night", weather: "clear", dark: true, theme: "sky", setTheme: vi.fn() }),
}));
vi.mock("../../components/OnboardingModal", () => ({ default: () => null }));
vi.mock("../../hooks/useVoiceRecorder", async () => {
  const { useState } = await import("react");
  return {
    default: function useVoiceRecorder() {
      const [isRecording, setRecording] = useState(false);
      return {
        isRecording,
        startRecording: async () => {
          mic.start();
          if (mic.deny) throw new Error("denied");
          setRecording(true);
        },
        stopRecording: async () => {
          mic.stop();
          setRecording(false);
          return new Blob(["voice"], { type: "audio/webm" });
        },
      };
    },
  };
});

import { shellRoute } from "../../test/routeTable";
import Assistant from "../Assistant";
import Layout from "../../components/Layout";
import Surface from "../../components/shell/Surface";

const CONVERSATIONS = [
  { id: 3, title: "Le week-end", message_count: 2 },
  { id: 2, title: "Au café", message_count: 2 },
];
const THREADS = {
  3: [
    { role: "user", content: "Ce week-end, je vais au marché." },
    { role: "assistant", content: "Super **plan** ! Et tu vas acheter quoi ?" },
  ],
  2: [
    { role: "user", content: "Un café, s'il vous plaît." },
    { role: "assistant", content: "Tout de suite !" },
  ],
};

function renderPage(path = "/assistant") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<Layout />}>
          <Route
            path="assistant"
            element={
              <Surface sky fill>
                <Assistant />
              </Surface>
            }
          />
          <Route path="*" element={<p>elsewhere</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

const field = () => screen.getByRole("textbox", { name: en.assistant.composer.fieldLabel });
const log = () => screen.getByRole("log", { name: en.assistant.title });
const pageBar = () => screen.getByRole("heading", { level: 1 }).closest("div.shrink-0");

async function resumed() {
  // The latest conversation comes back on its own.
  return within(log()).findByText("Ce week-end, je vais au marché.");
}

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  URL.createObjectURL = vi.fn(() => "blob:preview");
  URL.revokeObjectURL = vi.fn();
});

beforeEach(async () => {
  await i18n.changeLanguage("en");
  vi.clearAllMocks();
  mic.deny = false;
  auth.user = { username: "camille", mode: "general", target_language: "fr" };
  api.getConversations.mockResolvedValue({ data: { results: structuredClone(CONVERSATIONS) } });
  api.getConversation.mockImplementation(async (id) => ({ data: { id, messages: structuredClone(THREADS[id]) } }));
  api.sendChatMessage.mockResolvedValue({
    data: { reply: "Des fraises, **parfait**.", conversation_id: 3, provider: "fake", blocks: [] },
  });
  memory.getMemoryCount.mockResolvedValue(0);
  memory.listMemoryNotes.mockResolvedValue({ data: [] });
  memory.deleteMemoryNote.mockResolvedValue({});
});

describe("Assistant on the sky", () => {
  it("is declared on the sky, filling the height, in App.jsx", () => {
    expect(shellRoute("assistant")).toEqual({ element: "<Surface sky fill><Assistant /></Surface>", inGroup: false });
  });

  it("sits on the sky and fills the height", async () => {
    const { container } = renderPage();
    await resumed();
    // No sheet: the page is on the sky.
    expect(container.querySelector(".page-sheet")).toBeNull();
    // Fill: main does not scroll; the thread is the one region that does.
    const main = screen.getByRole("main");
    expect(main).toHaveClass("flex", "flex-col", "overflow-hidden");
    const thread = log().closest("[data-chat-thread]");
    expect(thread).toHaveClass("min-h-0", "flex-1", "overflow-y-auto");
    // The page fills the room the Layout leaves above the glass menu, and the
    // composer floats at the bottom of the thread, so above the menu.
    const room = main.firstElementChild;
    expect(room).toHaveClass("pb-(--menu-clearance)", "flex-1");
    const composer = field().closest(".sticky");
    expect(composer).toHaveClass("bottom-3");
    expect(thread).toContainElement(composer);
    expect(log()).not.toContainElement(composer);
    // The header and the menu stay (fill is not focus).
    expect(screen.getByRole("navigation", { name: en.layout.mainNav })).toBeInTheDocument();
  });

  it("puts only on-sky text straight on the sky, and bubbles in glass", async () => {
    renderPage();
    await resumed();
    const bar = pageBar();
    expect(within(bar).getByRole("heading", { level: 1, name: en.assistant.modes.conversation.label })).toHaveClass("text-fg");
    expect(bar.innerHTML).not.toMatch(/text-fg-[23]|text-surface-|bg-white/);
    // Speaker names sit on the sky, above the bubbles.
    expect(within(log()).getByText(en.assistant.bubble.you)).toHaveClass("text-fg");
    expect(within(log()).getByText("Claire")).toHaveClass("text-fg");
    const mine = within(log()).getByText("Ce week-end, je vais au marché.").closest("[data-bubble]");
    expect(mine).toHaveAttribute("data-bubble", "me");
    expect(mine).toHaveClass("glass-bubble");
    // The tutor's markdown keeps rendering.
    const theirs = within(log()).getByText("plan").closest("[data-bubble]");
    expect(theirs).toHaveAttribute("data-bubble", "tutor");
    expect(within(theirs).getByText("plan").tagName).toBe("STRONG");
    // No em-dash anywhere on the page.
    expect(document.body.textContent).not.toContain(String.fromCodePoint(0x2014));
  });

  it("keeps the mode, the scene and the prompt from the address", async () => {
    renderPage("/assistant?mode=roleplay&scenario=roleplay_hotel&prompt=Bonjour%20!");
    expect(await screen.findByRole("heading", { level: 1, name: "À l'hôtel" })).toBeInTheDocument();
    // The learner's level instead of the scene's own (#127).
    expect(await within(pageBar()).findByRole("button", { name: "Level B1, change" })).toBeInTheDocument();
    expect(within(pageBar()).queryByText("A2+")).toBeNull();
    expect(field()).toHaveValue("Bonjour !");
  });
});

describe("Assistant: recent chats", () => {
  it("sends nothing while a chat opens", async () => {
    const user = userEvent.setup();
    renderPage();
    await resumed();
    let open;
    api.getConversation.mockImplementation(
      (id) => new Promise((resolve) => { open = () => resolve({ data: { id, messages: structuredClone(THREADS[id]) } }); }),
    );
    const side = screen.getByRole("navigation", { name: en.assistant.recentSessions });
    await user.click(within(side).getByRole("button", { name: "Au café" }));
    await user.type(field(), "Un thé aussi.{Enter}");
    expect(api.sendChatMessage).not.toHaveBeenCalled();

    open();
    expect(await within(log()).findByText("Tout de suite !")).toBeInTheDocument();
    await user.type(field(), "{Enter}");
    expect(api.sendChatMessage).toHaveBeenCalledWith("Un thé aussi.", "conversation", 2);
  });

  it("show as the side list on wide screens", async () => {
    const user = userEvent.setup();
    renderPage();
    await resumed();
    const side = screen.getByRole("navigation", { name: en.assistant.recentSessions });
    expect(side).toHaveClass("hidden", "lg:flex");
    // The only list there: the bar's own buttons for it are for narrower screens.
    for (const name of [en.assistant.header.conversations, en.assistant.header.newShort]) {
      expect(within(pageBar()).getByRole("button", { name })).toHaveClass("lg:hidden");
    }
    expect(within(side).getByRole("searchbox", { name: en.assistant.drawer.search })).toBeInTheDocument();
    const items = within(side).getAllByRole("button");
    expect(items.map((b) => b.textContent)).toEqual(["Le week-end", "Au café", en.assistant.newChat]);
    expect(within(side).getByRole("button", { name: "Le week-end" })).toHaveAttribute("aria-current", "true");

    await user.click(within(side).getByRole("button", { name: "Au café" }));
    expect(api.getConversation).toHaveBeenLastCalledWith(2);
    expect(await within(log()).findByText("Tout de suite !")).toBeInTheDocument();

    const scrolls = Element.prototype.scrollIntoView.mock.calls.length;
    await user.click(within(side).getByRole("button", { name: en.assistant.newChat }));
    expect(within(log()).queryByText("Tout de suite !")).toBeNull();
    expect(within(log()).getByText(en.assistant.empty.tryThese)).toBeInTheDocument();
    // A new chat starts at its top, the mode first: nothing scrolls it down.
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(scrolls);
  });

  it("on a phone, the page bar opens the same list", async () => {
    const user = userEvent.setup();
    renderPage();
    await resumed();
    await user.click(within(pageBar()).getByRole("button", { name: en.assistant.header.conversations }));
    const drawer = screen.getByRole("dialog", { name: en.assistant.drawer.conversationsTitle });
    expect(within(drawer).getByRole("button", { name: /Le week-end/ })).toHaveAttribute("aria-current", "true");
    await user.click(within(drawer).getByRole("button", { name: /Au café/ }));
    expect(api.getConversation).toHaveBeenLastCalledWith(2);
    // Picking one closes the drawer.
    expect(screen.queryByRole("dialog", { name: en.assistant.drawer.conversationsTitle })).toBeNull();
  });
});

describe("Assistant: modes, memory notes, voice, sessions and the History, Tuteur and Erreurs drawers still work", () => {
  it("sessions: sends on Enter in the open conversation, Shift+Enter keeps a new line", async () => {
    const user = userEvent.setup();
    renderPage();
    await resumed();
    await user.type(field(), "Des fraises{Shift>}{Enter}{/Shift}et des pommes");
    expect(api.sendChatMessage).not.toHaveBeenCalled();
    await user.type(field(), "{Enter}");
    expect(api.sendChatMessage).toHaveBeenCalledWith("Des fraises\net des pommes", "conversation", 3);
    expect(await within(log()).findByText("parfait")).toBeInTheDocument();
    expect(field()).toHaveValue("");
    // A failed send says so, in the thread.
    api.sendChatMessage.mockRejectedValueOnce(new Error("offline"));
    await user.type(field(), "Encore{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(en.assistant.errors.sendFailed);
  });

  it("sessions: a reply's structured blocks show under its bubble, on the sheet fill", async () => {
    const user = userEvent.setup();
    api.sendChatMessage.mockResolvedValueOnce({
      data: {
        reply: "Voici une expression.",
        conversation_id: 3,
        blocks: [{ type: "expression", fr: "avoir le cafard", en: "to feel down" }],
      },
    });
    renderPage();
    await resumed();
    await user.type(field(), "@idiom le cafard{Enter}");
    const expression = await within(log()).findByText("avoir le cafard");
    const bubble = within(log()).getByText("Voici une expression.").closest("[data-bubble]");
    expect(bubble).not.toContainElement(expression);
    expect(expression.closest(".glass-sheet")).not.toBeNull();
  });

  it("History drawer: modes, scenes, search and a new chat with a starter", async () => {
    const user = userEvent.setup();
    renderPage();
    await resumed();
    await user.click(within(pageBar()).getByRole("button", { name: en.assistant.header.conversations }));
    let drawer = screen.getByRole("dialog", { name: en.assistant.drawer.conversationsTitle });

    await user.type(within(drawer).getByRole("searchbox", { name: en.assistant.drawer.search }), "caf");
    expect(within(drawer).queryByRole("button", { name: /Le week-end/ })).toBeNull();
    expect(within(drawer).getByRole("button", { name: /Au café/ })).toBeInTheDocument();

    await user.click(within(drawer).getByRole("button", { name: en.assistant.modes.roleplay.label }));
    expect(within(drawer).getByRole("button", { name: en.assistant.modes.roleplay.label })).toHaveAttribute("aria-pressed", "true");
    // The page under a modal drawer is hidden from assistive tech: query it as such.
    expect(screen.getByRole("heading", { level: 1, name: "Au marché", hidden: true })).toBeInTheDocument();
    await user.click(within(drawer).getByRole("button", { name: /À l'hôtel/ }));
    expect(screen.getByRole("heading", { level: 1, name: "À l'hôtel", hidden: true })).toBeInTheDocument();

    // Escape closes a drawer.
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();

    await user.click(within(pageBar()).getByRole("button", { name: en.assistant.header.conversations }));
    drawer = screen.getByRole("dialog", { name: en.assistant.drawer.conversationsTitle });
    await user.click(within(drawer).getByRole("button", { name: en.assistant.drawer.newConversation }));
    expect(screen.queryByRole("dialog")).toBeNull();
    const starter = within(log()).getByRole("button", { name: "Bonjour, j'ai une réservation au nom de Martin." });
    await user.click(starter);
    expect(field()).toHaveValue("Bonjour, j'ai une réservation au nom de Martin.");
    await user.click(screen.getByRole("button", { name: en.assistant.composer.send }));
    expect(api.sendChatMessage).toHaveBeenCalledWith("Bonjour, j'ai une réservation au nom de Martin.", "roleplay_hotel", null);
  });

  it("drawers keep focus inside while open (Tab and Shift+Tab wrap) and give it back on close", async () => {
    const user = userEvent.setup();
    renderPage();
    await resumed();
    for (const [opener, name] of [
      [() => within(pageBar()).getByRole("button", { name: en.assistant.header.conversations }), en.assistant.drawer.conversationsTitle],
      [() => within(pageBar()).getByRole("button", { name: "Claire" }), en.assistant.drawer.tuteurTitle],
      [() => within(pageBar()).getByRole("button", { name: `${en.assistant.header.corrections} 0` }), en.assistant.drawer.erreursTitle],
    ]) {
      const button = opener();
      await user.click(button);
      const drawer = screen.getByRole("dialog", { name });
      expect(drawer).toContainElement(document.activeElement);
      const stops = drawer.querySelectorAll("button, input, a[href]").length;
      for (let i = 0; i < stops + 2; i++) {
        await user.tab();
        expect(drawer, `Tab ${i + 1} in ${name}`).toContainElement(document.activeElement);
      }
      for (let i = 0; i < stops + 2; i++) {
        await user.tab({ shift: true });
        expect(drawer, `Shift+Tab ${i + 1} in ${name}`).toContainElement(document.activeElement);
      }
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(button).toHaveFocus();
    }
  });

  it("Tuteur drawer: the persona, and the mode it sets", async () => {
    const user = userEvent.setup();
    renderPage();
    await resumed();
    await user.click(within(pageBar()).getByRole("button", { name: "Claire" }));
    const drawer = screen.getByRole("dialog", { name: en.assistant.drawer.tuteurTitle });
    // In the interface's language.
    expect(drawer).toHaveTextContent(en.assistant.tutor.line);
    expect(drawer).toHaveTextContent(en.assistant.tutor.about);
    await user.click(within(drawer).getByRole("button", { name: new RegExp(en.assistant.modes.grammar_correction.description) }));
    await user.click(within(drawer).getByRole("button", { name: en.assistant.drawer.close }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: en.assistant.modes.grammar_correction.label })).toBeInTheDocument();
    expect(field()).toHaveAttribute("placeholder", en.assistant.placeholders.grammarCorrection);
    await user.type(field(), "Il faut que tu viens.{Enter}");
    expect(api.sendChatMessage).toHaveBeenCalledWith("Il faut que tu viens.", "grammar_correction", 3);
  });

  it("Tuteur drawer: a learner of English reads about an English tutor", async () => {
    const user = userEvent.setup();
    auth.user = { username: "lea", mode: "general", target_language: "en" };
    renderPage();
    await resumed();
    await user.click(within(pageBar()).getByRole("button", { name: "Claire" }));
    const drawer = screen.getByRole("dialog", { name: en.assistant.drawer.tuteurTitle });
    expect(drawer).toHaveTextContent(en.assistant.tutor.line_en);
    expect(drawer).toHaveTextContent(en.assistant.tutor.about_en);
    expect(drawer).not.toHaveTextContent(/Paris/);
    await act(() => i18n.changeLanguage("fr"));
    expect(drawer).toHaveTextContent(fr.assistant.tutor.line_en);
    expect(drawer).toHaveTextContent(fr.assistant.tutor.about_en);
  });

  it("memory notes: the count, the notes in a popover, and Undo on a saved note", async () => {
    const user = userEvent.setup();
    memory.getMemoryCount.mockResolvedValue(2);
    memory.listMemoryNotes.mockResolvedValue({
      data: [
        { id: 8, content: "Camille aime le fromage", category: "preference" },
        { id: 9, content: "Camille habite à Lyon", category: "fact" },
      ],
    });
    renderPage();
    await resumed();
    const notesButton = await within(pageBar()).findByRole("button", { name: "2 notes active" });
    await user.click(notesButton);
    const popover = await screen.findByRole("dialog", { name: en.assistant.memory.popoverLabel });
    expect(await within(popover).findByText("Camille aime le fromage")).toBeInTheDocument();
    expect(within(popover).getByRole("link", { name: en.assistant.memory.manage })).toHaveAttribute("href", "/settings/memory");
    // Focus moves into the popover; Escape shuts it and gives focus back.
    expect(popover).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(notesButton).toHaveFocus();
    await user.click(notesButton);
    const again = await screen.findByRole("dialog", { name: en.assistant.memory.popoverLabel });
    // On a phone it hangs from the bar's right-hand group (the notes button
    // is only positioned from sm up), so it stays on screen at 320 px.
    expect(again).toHaveClass("absolute", "top-full", "right-0", "max-w-[calc(100vw-1.5rem)]");
    expect(notesButton.parentElement).toHaveClass("sm:relative");
    expect(notesButton.parentElement).not.toHaveClass("relative");
    expect(notesButton.parentElement.parentElement).toHaveClass("relative");
    await user.click(within(again).getByRole("button", { name: en.common.close }));
    expect(screen.queryByRole("dialog")).toBeNull();

    api.sendChatMessage.mockResolvedValueOnce({
      data: { reply: "Noté !", conversation_id: 3, memory_saved: { id: 10, content: "Camille aime les fraises" } },
    });
    await user.type(field(), "J'adore les fraises{Enter}");
    expect(await within(log()).findByText("Camille aime les fraises")).toBeInTheDocument();
    await user.click(within(log()).getByRole("button", { name: en.assistant.memory.undo }));
    expect(memory.deleteMemoryNote).toHaveBeenCalledWith(10);
    expect(await within(log()).findByText(en.assistant.memory.removed)).toBeInTheDocument();
  });

  it("the memory popover is modal: Tab stays in it, the page behind is out of reach, a press beside it closes it", async () => {
    const user = userEvent.setup();
    memory.getMemoryCount.mockResolvedValue(1);
    memory.listMemoryNotes.mockResolvedValue({ data: [{ id: 8, content: "Camille aime le fromage", category: "preference" }] });
    renderPage();
    await resumed();
    const notesButton = await within(pageBar()).findByRole("button", { name: "1 note active" });
    expect(notesButton).toHaveAttribute("aria-haspopup", "dialog");
    expect(notesButton).toHaveAttribute("aria-expanded", "false");
    await user.click(notesButton);
    const popover = await screen.findByRole("dialog", { name: en.assistant.memory.popoverLabel });
    expect(notesButton).toHaveAttribute("aria-expanded", "true");
    expect(popover).toHaveAttribute("aria-modal", "true");
    expect(document.body).toHaveAttribute("data-scroll-locked");
    expect(screen.queryByRole("textbox")).toBeNull();
    const close = within(popover).getByRole("button", { name: en.common.close });
    const manage = within(popover).getByRole("link", { name: en.assistant.memory.manage });
    for (const el of [close, manage, close]) {
      await user.tab();
      expect(el).toHaveFocus();
    }
    await user.tab({ shift: true });
    expect(manage).toHaveFocus();
    await user.click(popover.parentElement.querySelector("[data-memory-beside]"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.body).not.toHaveAttribute("data-scroll-locked");
    expect(notesButton).toHaveFocus();
  });

  it("voice: records, and on a phone the recording control replaces the field", async () => {
    const user = userEvent.setup();
    api.sendVoiceChat.mockResolvedValue({
      data: { transcription: "Je voudrais du pain.", ai_response_text: "Voilà ton pain !", conversation_id: 3, blocks: [] },
    });
    renderPage();
    await resumed();
    await user.click(screen.getByRole("button", { name: en.assistant.composer.voice }));
    expect(mic.start).toHaveBeenCalledTimes(1);
    const stop = await screen.findByRole("button", { name: en.assistant.composer.stopRecording });
    expect(stop).toHaveAttribute("aria-pressed", "true");
    const recording = screen.getByText(en.assistant.composer.recordingHint).closest("[role='status']");
    expect(field().closest("[data-composer-field]")).toHaveClass("hidden", "sm:block");
    expect(recording.closest("[data-composer-voice]")).not.toBeNull();

    await user.click(stop);
    expect(mic.stop).toHaveBeenCalledTimes(1);
    expect(api.sendVoiceChat).toHaveBeenCalledWith(expect.any(Blob), 3, "conversation");
    expect(await within(log()).findByText("Je voudrais du pain.")).toBeInTheDocument();
    expect(await within(log()).findByText("Voilà ton pain !")).toBeInTheDocument();
    expect(field().closest("[data-composer-field]")).not.toHaveClass("hidden");
  });

  it("voice: a refused microphone says so", async () => {
    const user = userEvent.setup();
    mic.deny = true;
    renderPage();
    await resumed();
    await user.click(screen.getByRole("button", { name: en.assistant.composer.voice }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(en.assistant.errors.micDenied);
    // The shared state piece in the thread: its own glass, the error colour.
    expect(alert).toHaveClass("text-err");
    expect(alert.closest("[data-page-state='error']")).toHaveClass("glass");
  });

  it("Erreurs drawer and corrections: empty at first, then each correction in the bubble and the drawer", async () => {
    const user = userEvent.setup();
    renderPage();
    await resumed();
    await user.click(within(pageBar()).getByRole("button", { name: `${en.assistant.header.corrections} 0` }));
    let drawer = screen.getByRole("dialog", { name: en.assistant.drawer.erreursTitle });
    expect(within(drawer).getByText(en.assistant.drawer.noMistakes)).toBeInTheDocument();
    await user.click(within(drawer).getByRole("button", { name: en.assistant.drawer.close }));

    // A message that carries structured corrections (the shape the page reads).
    api.getConversation.mockResolvedValueOnce({
      data: {
        id: 2,
        messages: [
          {
            role: "user",
            content: "Je achète des fruits.",
            issues: [{ from: "Je achète", to: "J'achète", note: "Before a vowel, je becomes j'." }],
          },
        ],
      },
    });
    await user.click(within(screen.getByRole("navigation", { name: en.assistant.recentSessions })).getByRole("button", { name: "Au café" }));
    const bubble = (await within(log()).findAllByText("Je achète")).find((el) => el.closest("del"));
    // The correction sits in the footer under the learner's bubble.
    expect(bubble.closest("[data-bubble-row]").querySelector("[data-bubble]")).toHaveAttribute("data-bubble", "me");
    expect(within(log()).getByText("J'achète").closest("ins")).not.toBeNull();
    expect(within(log()).getByText("1 correction")).toBeInTheDocument();

    await user.click(within(pageBar()).getByRole("button", { name: `${en.assistant.header.corrections} 1` }));
    drawer = screen.getByRole("dialog", { name: en.assistant.drawer.erreursTitle });
    expect(within(drawer).getByText("J'achète").closest("ins")).not.toBeNull();
    expect(within(drawer).getByText("Before a vowel, je becomes j'.")).toBeInTheDocument();
  });

  it("@agents: the list takes Enter, and the message goes as it was written, with the agent's key", async () => {
    const user = userEvent.setup();
    renderPage();
    await resumed();
    await user.type(field(), "@gram");
    const list = screen.getByRole("listbox", { name: en.assistant.composer.agentsAvailable });
    const option = within(list).getByRole("option", { name: /@grammar/ });
    expect(option).toHaveAttribute("aria-selected", "true");
    // The field names the list and the option the arrows are on.
    expect(field()).toHaveAttribute("aria-controls", list.id);
    expect(field()).toHaveAttribute("aria-activedescendant", option.id);
    expect(field()).toHaveAttribute("aria-autocomplete", "list");
    await user.keyboard("{Enter}");
    expect(api.sendChatMessage).not.toHaveBeenCalled();
    expect(field()).toHaveValue("@grammar ");
    // The caret moves after the agent on the next frame, as a person would wait.
    await act(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    expect(field().selectionStart).toBe("@grammar ".length);
    await user.type(field(), "le subjonctif{Enter}");
    expect(api.sendChatMessage).toHaveBeenCalledTimes(1);
    expect(api.sendChatMessage).toHaveBeenCalledWith("@grammar le subjonctif", "conversation", 3, null, {
      mention: "grammar",
    });
    expect(within(log()).getByText("@grammar")).toHaveAttribute("title", en.assistant.mentions.grammar.hint);
  });

  it("@agents: of several, the last one counts; one alone is sent as it is", async () => {
    const user = userEvent.setup();
    renderPage();
    await resumed();
    await user.type(field(), "@vocab puis @idiom avoir le cafard{Enter}");
    await within(log()).findByText("parfait");
    await user.type(field(), "@Conjugate {Enter}");
    expect(api.sendChatMessage.mock.calls).toEqual([
      ["@vocab puis @idiom avoir le cafard", "conversation", 3, null, { mention: "idiom" }],
      ["@Conjugate", "conversation", 3, null, { mention: "conjugate" }],
    ]);
  });

  it("@agents: in a scene, the scene is not sent with them", async () => {
    const user = userEvent.setup();
    renderPage("/assistant?mode=roleplay&scenario=roleplay_hotel");
    await resumed();
    await user.type(field(), "@vocab la clé{Enter}");
    expect(api.sendChatMessage).toHaveBeenCalledWith("@vocab la clé", "conversation", 3, null, { mention: "vocab" });
    // The next plain message is back in the scene.
    await waitFor(() => expect(field()).toBeEnabled());
    await user.type(field(), "Merci, et le petit déjeuner ?{Enter}");
    expect(api.sendChatMessage).toHaveBeenLastCalledWith("Merci, et le petit déjeuner ?", "roleplay_hotel", 3);
  });

  it("@agents: named and explained in the interface's language, for the language learned", async () => {
    const user = userEvent.setup();
    auth.user = { username: "lea", mode: "general", target_language: "en" };
    renderPage();
    await resumed();
    await user.type(field(), "@");
    const list = () => within(screen.getByRole("listbox"));
    const { idiom, exam } = en.assistant.mentions;
    expect(list().getByRole("option", { name: /@idiom/ })).toHaveTextContent(`@idiom${idiom.label}${idiom.hint_en}`);
    expect(list().getByRole("option", { name: /@exam/ })).toHaveTextContent(exam.hint_en);
    await act(() => i18n.changeLanguage("fr"));
    expect(list().getByRole("option", { name: /@idiom/ })).toHaveTextContent(fr.assistant.mentions.idiom.hint_en);
    // Found by the name shown, too.
    await user.type(screen.getByRole("textbox"), "trad");
    expect(list().getAllByRole("option")).toHaveLength(1);
    expect(list().getByRole("option", { name: /@translate/ })).toBeInTheDocument();
  });

  it("@agents: a shorter list takes the choice back to its first agent", async () => {
    const user = userEvent.setup();
    renderPage();
    await resumed();
    await user.type(field(), "@");
    await user.keyboard("{ArrowUp}");
    await user.type(field(), "gram");
    const list = screen.getByRole("listbox", { name: en.assistant.composer.agentsAvailable });
    expect(within(list).getByRole("option", { name: /@grammar/ })).toHaveAttribute("aria-selected", "true");
  });

  it("an image taken off leaves no preview and frees its address", async () => {
    const user = userEvent.setup();
    const { container } = renderPage();
    await resumed();
    const photo = new File(["img"], "boulangerie.png", { type: "image/png" });
    await user.upload(container.querySelector('input[type="file"]'), photo);
    expect(await screen.findByRole("img", { name: "Preview" })).toHaveAttribute("src", "blob:preview");
    await user.click(screen.getByRole("button", { name: en.assistant.composer.removeImage }));
    expect(screen.queryByRole("img", { name: "Preview" })).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:preview");
  });

  it("an image: attached above the composer, sent with the question", async () => {
    const user = userEvent.setup();
    api.sendImageQuery.mockResolvedValue({ data: { ai_response: "C'est une boulangerie.", conversation_id: 3 } });
    const { container } = renderPage();
    await resumed();
    const photo = new File(["img"], "boulangerie.png", { type: "image/png" });
    await user.upload(container.querySelector('input[type="file"]'), photo);
    expect(await screen.findByText("boulangerie.png")).toBeInTheDocument();
    expect(field()).toHaveAttribute("placeholder", en.assistant.placeholders.imageQuestion);
    // Send works with no text when an image is attached.
    await user.click(screen.getByRole("button", { name: en.assistant.composer.send }));
    expect(api.sendImageQuery).toHaveBeenCalledWith(photo, "", 3, "conversation");
    expect(await within(log()).findByText("C'est une boulangerie.")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("boulangerie.png")).toBeNull());
  });
});

describe("Assistant: French copy", () => {
  it("speaks to the learner as tu everywhere in the assistant namespace", () => {
    const strings = [];
    const walk = (node) =>
      Object.values(node).forEach((v) => (typeof v === "string" ? strings.push(v) : walk(v)));
    walk(fr.assistant);
    expect(strings.length).toBeGreaterThan(50);
    expect(strings.filter((s) => /(^|[^\p{L}])(vous|votre|vos)(?![\p{L}])/iu.test(s))).toEqual([]);
    expect(fr.assistant.bubble.you).toBe(fr.agentRun.you);
  });
});

describe("Assistant: earlier messages (#79)", () => {
  const NEWEST = [
    { id: 11, role: "user", content: "Et demain, il pleut ?" },
    { id: 12, role: "assistant", content: "Oui, prends un parapluie." },
  ];
  const OLDER = [
    { id: 9, role: "user", content: "Quel temps fait-il ?" },
    { id: 10, role: "assistant", content: "Il fait beau aujourd'hui." },
  ];

  beforeEach(() => {
    api.getConversation.mockImplementation(async (id, page) =>
      page?.before === 11
        ? { data: { id, messages: structuredClone(OLDER), has_more: false, next_before: null } }
        : { data: { id, messages: structuredClone(NEWEST), has_more: true, next_before: 11 } },
    );
  });

  const earlier = () => within(log()).findByRole("button", { name: en.assistant.earlier.show });

  it("loads the page before the oldest message shown, keeping the order", async () => {
    const user = userEvent.setup();
    renderPage();
    await within(log()).findByText("Oui, prends un parapluie.");

    await user.click(await earlier());

    expect(api.getConversation).toHaveBeenLastCalledWith(3, { before: 11 });
    await within(log()).findByText("Quel temps fait-il ?");
    const text = log().textContent;
    const order = ["Quel temps fait-il ?", "Il fait beau aujourd'hui.", "Et demain, il pleut ?", "Oui, prends un parapluie."]
      .map((s) => text.indexOf(s));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBeGreaterThanOrEqual(0);
    // The start of the conversation is shown: nothing earlier to load.
    expect(within(log()).queryByRole("button", { name: en.assistant.earlier.show })).toBeNull();
  });

  it("keeps the reading position instead of jumping to the end", async () => {
    const user = userEvent.setup();
    renderPage();
    await within(log()).findByText("Oui, prends un parapluie.");
    const thread = log().closest("[data-chat-thread]");
    // Each item in the log is 100 px tall; the learner is at the top.
    Object.defineProperty(thread, "scrollHeight", { configurable: true, get: () => log().children.length * 100 });
    thread.scrollTop = 0;
    const before = log().children.length;
    const scrolls = Element.prototype.scrollIntoView.mock.calls.length;

    await user.click(await earlier());
    await within(log()).findByText("Quel temps fait-il ?");

    const added = log().children.length - before;
    expect(added).toBeGreaterThan(0);
    expect(thread.scrollTop).toBe(added * 100);
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(scrolls);
  });

  it("offers nothing when the whole conversation is shown", async () => {
    api.getConversation.mockImplementation(async (id) => ({ data: { id, messages: structuredClone(THREADS[id]), has_more: false } }));
    renderPage();
    await resumed();
    expect(within(log()).queryByRole("button", { name: en.assistant.earlier.show })).toBeNull();
  });

  it("says when the earlier messages would not load, and keeps the button", async () => {
    const user = userEvent.setup();
    renderPage();
    await within(log()).findByText("Oui, prends un parapluie.");
    api.getConversation.mockRejectedValueOnce(new Error("offline"));

    await user.click(await earlier());

    expect(await screen.findByText(en.assistant.earlier.failed)).toBeInTheDocument();
    expect(await earlier()).toBeEnabled();
    expect(within(log()).getByText("Oui, prends un parapluie.")).toBeInTheDocument();
  });

  it("lets the next chat load its own earlier messages when the learner moves on mid-load", async () => {
    const user = userEvent.setup();
    let finishA;
    api.getConversation.mockImplementation((id, page) => {
      if (id === 3 && page?.before) return new Promise((resolve) => { finishA = resolve; });
      if (id === 2) {
        return Promise.resolve({
          data: { id, messages: structuredClone(THREADS[2]), has_more: !page?.before, next_before: page?.before ? null : 5 },
        });
      }
      return Promise.resolve({ data: { id, messages: structuredClone(NEWEST), has_more: true, next_before: 11 } });
    });
    renderPage();
    await within(log()).findByText("Oui, prends un parapluie.");
    await user.click(await earlier());

    const side = screen.getByRole("navigation", { name: en.assistant.recentSessions });
    await user.click(within(side).getByRole("button", { name: "Au café" }));
    await within(log()).findByText("Tout de suite !");

    const button = await earlier();
    expect(button).toBeEnabled();
    expect(button).not.toHaveAttribute("aria-busy", "true");
    // The first chat's late answer changes nothing here.
    finishA({ data: { id: 3, messages: structuredClone(OLDER), has_more: false, next_before: null } });
    await user.click(button);
    expect(api.getConversation).toHaveBeenLastCalledWith(2, { before: 5 });
    expect(within(log()).queryByText("Quel temps fait-il ?")).toBeNull();
  });

  it("has its label in French too", () => {
    expect(fr.assistant.earlier.show).toBe("Afficher les messages précédents");
    expect(fr.assistant.earlier.failed).toMatch(/précédents/);
  });
});
