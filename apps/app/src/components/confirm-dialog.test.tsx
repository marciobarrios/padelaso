import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import english from "@padelaso/i18n/messages/en.json";
import { IntlClientProvider } from "@/i18n/intl-client-provider";
import { renderWithIntl } from "@/test/intl";
import { ConfirmDialog } from "./confirm-dialog";

const props = { open: true, onOpenChange() {}, title: "Title", description: "Description", onConfirm() {} };

// The footer's buttons, without the dialog's own close button.
function footerButtons() {
  return screen
    .getAllByRole("button")
    .filter((button) => button.closest("[data-slot=dialog-footer]"))
    .map((button) => button.textContent);
}

describe("ConfirmDialog", () => {
  it("defaults to Cancelar and Eliminar in Spanish, as before", () => {
    renderWithIntl(<ConfirmDialog {...props} />);

    expect(footerButtons()).toEqual(["Cancelar", "Eliminar"]);
  });

  it("keeps a confirm label the caller passes", () => {
    renderWithIntl(<ConfirmDialog {...props} confirmLabel="Salir" />);

    expect(footerButtons()).toEqual(["Cancelar", "Salir"]);
  });

  it("defaults to Cancel and Delete in English", () => {
    render(
      <IntlClientProvider locale="en" messages={english}>
        <ConfirmDialog {...props} />
      </IntlClientProvider>,
    );

    expect(footerButtons()).toEqual(["Cancel", "Delete"]);
  });

  it("names the dialog's close button in the reader's language", () => {
    const { unmount } = renderWithIntl(<ConfirmDialog {...props} />);
    expect(screen.getByRole("button", { name: "Cerrar" })).toBeTruthy();
    unmount();

    render(
      <IntlClientProvider locale="en" messages={english}>
        <ConfirmDialog {...props} />
      </IntlClientProvider>,
    );
    expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
  });
});
