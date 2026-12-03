import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/intl";
import { ThemeSwitcher } from "./theme-switcher";

vi.mock("next/navigation", () => ({ usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("./theme-provider", () => ({ useTheme: () => ({ preference: "system", setPreference: vi.fn() }) }));

describe("ThemeSwitcher", () => {
  it("names every theme from the messages", async () => {
    // jsdom has no matchMedia; the drawer (vaul) reads it.
    window.matchMedia ??= ((query: string) => ({
      matches: false, media: query, addEventListener() {}, removeEventListener() {},
    })) as unknown as typeof window.matchMedia;
    const user = userEvent.setup();
    renderWithIntl(<ThemeSwitcher />);

    await user.click(screen.getByRole("button", { name: "Cambiar tema" }));

    expect(await screen.findByText("Tema")).toBeTruthy();
    const names = screen.getAllByRole("button").map((button) => button.textContent);
    expect(names).toEqual([
      "Default · Dark",
      "Default · Light",
      "SystemTema Default según tu sistema",
      "Gameboy · Light",
      "Gameboy · Dark",
      "Sega · Light",
      "Sega · Dark",
      "Zelda · Light",
      "Zelda · Dark",
    ]);
  });
});
