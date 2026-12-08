import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/intl";
import { LanguageSetting } from "./language";

const { saveLanguage } = vi.hoisted(() => ({ saveLanguage: vi.fn() }));
vi.mock("./actions", () => ({ saveLanguage }));

// user-event moves between radios with CSS.escape, which jsdom lacks.
globalThis.CSS ??= { escape: (value: string) => value } as typeof CSS;

beforeEach(() => {
  vi.clearAllMocks();
  saveLanguage.mockResolvedValue("saved");
});
afterEach(cleanup);

it("lists Automático with the language it resolves to, then each language in its own language", () => {
  renderWithIntl(<LanguageSetting choices={["es", "en", "ca"]} current={null} automatic="en" />);
  const group = screen.getByRole("group", { name: "Idioma" });
  expect(group.getAttribute("aria-describedby")).toBe("language-hint");
  const radios = screen.getAllByRole("radio");
  expect(radios.map((radio) => radio.closest("label")?.textContent)).toEqual(["Automático (English)", "Español", "English", "Català"]);
  expect(screen.getByRole("radio", { name: "Automático (English)" })).toHaveProperty("checked", true);
  expect(screen.getByText("English").getAttribute("lang")).toBe("en");
});

it("marks the saved language and saves only after a change", async () => {
  const { rerender } = renderWithIntl(<LanguageSetting choices={["es", "en"]} current="es" automatic="es" />);
  expect(screen.getByRole("radio", { name: "Español" })).toHaveProperty("checked", true);
  const save = screen.getByRole("button", { name: "Guardar idioma" });
  expect(save.getAttribute("aria-disabled")).toBe("true");
  const user = userEvent.setup();
  await user.click(save);
  expect(saveLanguage).not.toHaveBeenCalled();

  await user.click(screen.getByRole("radio", { name: "English" }));
  expect(save.getAttribute("aria-disabled")).toBe("false");
  await user.click(save);
  await waitFor(() => expect(saveLanguage).toHaveBeenCalledTimes(1));
  const formData = saveLanguage.mock.calls[0]?.[1] as FormData;
  expect(formData.get("locale")).toBe("en");
  // The page re-renders with the saved language; the form isn't reset, so
  // the picked language stays checked.
  rerender(<LanguageSetting choices={["es", "en"]} current="en" automatic="es" />);
  expect(await screen.findByText("Idioma guardado.")).toBeTruthy();
  expect(screen.getByRole("radio", { name: "English" })).toHaveProperty("checked", true);
});

it("selects with the keyboard without saving until the button is pressed", async () => {
  renderWithIntl(<LanguageSetting choices={["es", "en"]} current={null} automatic="es" />);
  const user = userEvent.setup();
  await user.tab();
  expect(document.activeElement).toBe(screen.getByRole("radio", { name: "Automático (Español)" }));
  await user.keyboard("{ArrowDown}");
  expect(screen.getByRole("radio", { name: "Español" })).toHaveProperty("checked", true);
  expect(saveLanguage).not.toHaveBeenCalled();
  await user.tab();
  await user.keyboard("{Enter}");
  await waitFor(() => expect(saveLanguage).toHaveBeenCalledTimes(1));
  expect((saveLanguage.mock.calls[0]?.[1] as FormData).get("locale")).toBe("es");
});

it("says when the save failed", async () => {
  saveLanguage.mockResolvedValue("failed");
  renderWithIntl(<LanguageSetting choices={["es", "en"]} current={null} automatic="es" />);
  const user = userEvent.setup();
  await user.click(screen.getByRole("radio", { name: "English" }));
  await user.click(screen.getByRole("button", { name: "Guardar idioma" }));
  expect((await screen.findByRole("alert")).textContent).toBe("No se pudo guardar el idioma. Inténtalo de nuevo.");
  // A retry sends the picked language again, not the old one.
  expect(screen.getByRole("radio", { name: "English" })).toHaveProperty("checked", true);
  await user.click(screen.getByRole("button", { name: "Guardar idioma" }));
  await waitFor(() => expect(saveLanguage).toHaveBeenCalledTimes(2));
  expect((saveLanguage.mock.calls[1]?.[1] as FormData).get("locale")).toBe("en");
});
