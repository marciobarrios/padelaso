import { render, screen } from "@testing-library/react";
import { useFormatter } from "next-intl";
import { expect, it } from "vitest";
import { matchDay } from "./config";
import { IntlClientProvider } from "./intl-client-provider";

function MatchDay({ date }: { date: Date }) {
  return <p>{useFormatter().dateTime(date, matchDay)}</p>;
}

it("formats dates in the request's language and the app's time zone", () => {
  // 23:30 UTC on 2 December is already 3 December in Madrid.
  const date = new Date("2026-12-02T23:30:00Z");
  const { rerender } = render(
    <IntlClientProvider locale="es" messages={{}}>
      <MatchDay date={date} />
    </IntlClientProvider>,
  );
  expect(screen.getByText("jueves, 3 de diciembre")).toBeTruthy();

  rerender(
    <IntlClientProvider locale="en" messages={{}}>
      <MatchDay date={date} />
    </IntlClientProvider>,
  );
  expect(screen.getByText("Thursday, December 3")).toBeTruthy();
});
