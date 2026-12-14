import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import english from "@padelaso/i18n/messages/en.json";
import { IntlClientProvider } from "@/i18n/intl-client-provider";
import { renderWithIntl } from "@/test/intl";
import { MobileShell } from "./mobile-shell";

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));
vi.mock("@/components/auth/auth-provider", () => ({
  useAuth: () => ({ user: { id: "user-1", user_metadata: {} }, signOut: vi.fn() }),
}));
vi.mock("@/components/group/group-provider", () => ({
  useGroup: () => ({ groups: [{ id: "group-1" }], loading: false }),
}));
vi.mock("@/components/group/group-switcher", () => ({ GroupSwitcher: () => null }));

function navLabels() {
  return Array.from(screen.getByRole("navigation").querySelectorAll("a, button")).map((item) => item.textContent);
}

describe("MobileShell", () => {
  it("labels the navigation in Spanish, as before", () => {
    renderWithIntl(<MobileShell>page</MobileShell>);

    expect(navLabels()).toEqual(["Inicio", "Jugadores", "", "Stats", "Ajustes"]);
    expect(screen.getByRole("link", { name: "Ajustes" }).getAttribute("href")).toBe("/settings");
  });

  it("labels the navigation in English", () => {
    render(
      <IntlClientProvider locale="en" messages={english}>
        <MobileShell>page</MobileShell>
      </IntlClientProvider>,
    );

    expect(navLabels()).toEqual(["Home", "Players", "", "Stats", "Settings"]);
    expect(screen.getByRole("link", { name: "Settings" }).getAttribute("href")).toBe("/settings");
  });
});
