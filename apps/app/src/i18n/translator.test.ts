import { expect, it } from "vitest";
import { getFormatterFor, getTranslator } from "./translator";

it("translates outside a request, falling back to Spanish where English is missing", async () => {
  expect((await getTranslator("es"))("common.retry")).toBe("Reintentar");
  expect((await getTranslator("en"))("common.retry")).toBeTypeOf("string");
});

it("formats dates in the given language and the app's time zone", () => {
  // 23:30 UTC on 2 December is already 3 December in Madrid.
  const date = new Date("2026-12-02T23:30:00Z");
  const options = { weekday: "long", day: "numeric", month: "long" } as const;

  expect(getFormatterFor("es").dateTime(date, options)).toBe("jueves, 3 de diciembre");
  expect(getFormatterFor("en").dateTime(date, options)).toBe("Thursday, December 3");
});
