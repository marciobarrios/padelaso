import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import english from "@padelaso/i18n/messages/en.json";
import { IntlClientProvider } from "@/i18n/intl-client-provider";
import { renderWithIntl } from "@/test/intl";
import { LoadingFallback } from "./loading-fallback";

describe("LoadingFallback", () => {
  it("says Cargando... in Spanish, as before", () => {
    renderWithIntl(<LoadingFallback />);
    expect(screen.getByText("Cargando...")).toBeTruthy();
  });

  it("says Loading... in English", () => {
    render(
      <IntlClientProvider locale="en" messages={english}>
        <LoadingFallback />
      </IntlClientProvider>,
    );
    expect(screen.getByText("Loading...")).toBeTruthy();
  });
});
