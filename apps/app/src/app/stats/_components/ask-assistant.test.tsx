import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import spanish from "@padelaso/i18n/messages/es.json";
import { renderWithIntl } from "@/test/intl";
import { AskAssistant } from "./ask-assistant";

const ASSISTANT_PROMPT = spanish.stats.askAssistant.prompt;

describe("AskAssistant", () => {
  it("opens each assistant with the fixed prompt and links its own guide", () => {
    renderWithIntl(<AskAssistant />);
    const query = encodeURIComponent(ASSISTANT_PROMPT);

    const chatgpt = screen.getByRole("link", { name: /Analizar con ChatGPT/ });
    expect(chatgpt.getAttribute("href")).toBe(`https://chatgpt.com/?q=${query}`);
    expect(chatgpt.getAttribute("target")).toBe("_blank");
    expect(chatgpt.getAttribute("rel")).toBe("noopener noreferrer");

    const claude = screen.getByRole("link", { name: /Analizar con Claude/ });
    expect(claude.getAttribute("href")).toBe(`https://claude.ai/new?q=${query}`);

    expect(screen.getByRole("link", { name: /Cómo conectar ChatGPT/ }).getAttribute("href"))
      .toBe("https://padelaso.com/asistentes/chatgpt");
    expect(screen.getByRole("link", { name: /Cómo conectar Claude/ }).getAttribute("href"))
      .toBe("https://padelaso.com/asistentes/claude");
  });

  it("keeps the prompt free of group data", () => {
    expect(ASSISTANT_PROMPT).toBe(
      "Usa Padelaso para analizar mi grupo de pádel. Si tengo más de un grupo, pregúntame cuál.",
    );
  });

  it("shows the prompt and copies it", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    renderWithIntl(<AskAssistant />);

    expect(screen.getByText(ASSISTANT_PROMPT)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Copiar pregunta" }));

    expect(writeText).toHaveBeenCalledWith(ASSISTANT_PROMPT);
    expect(screen.getByRole("status").textContent).toContain("Pregunta copiada");
  });

  it("tells the user to copy by hand when the clipboard fails", async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    renderWithIntl(<AskAssistant />);

    await user.click(screen.getByRole("button", { name: "Copiar pregunta" }));

    expect(screen.getByRole("status").textContent).toContain("No se pudo copiar");
  });
});
