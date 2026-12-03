import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithIntl } from "@/test/intl";
import { ShortcutSetupInstructions } from "./shortcut-instructions";

describe("ShortcutSetupInstructions", () => {
  it("formats the manual steps and keeps the Shortcuts action names", () => {
    renderWithIntl(
      <ShortcutSetupInstructions
        token="tok"
        scoreUrl="https://app.test/api/score?token=tok"
        eventsUrl="https://app.test/api/events?token=tok"
        optionsUrl="https://app.test/api/shortcut/options?token=tok"
      />,
    );
    const menuStep = screen.getByText("Seleccionar en el menú").closest("li")!;
    expect(menuStep.querySelector("strong")?.textContent).toBe("Seleccionar en el menú");
    expect([...menuStep.querySelectorAll("code")].map((code) => code.textContent)).toEqual([
      "🔵 Punto azul",
      "🔴 Punto rojo",
      "⭐ Evento",
    ]);
    expect(menuStep.textContent).toBe(
      "Añade la acción Seleccionar en el menú con tres opciones: 🔵 Punto azul, 🔴 Punto rojo y ⭐ Evento.",
    );
    expect(screen.getAllByText("Obtener contenidos de URL")).toHaveLength(3);
    expect(screen.getByRole("group", { name: "URL del marcador (ramas azul y roja)" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Token de Padelaso" })).toBeTruthy();
  });
});
