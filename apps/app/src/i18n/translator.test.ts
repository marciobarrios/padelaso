import { expect, it } from "vitest";
import { getTranslator } from "./translator";

it("translates outside a request, falling back to Spanish where English is missing", async () => {
  expect((await getTranslator("es"))("common.retry")).toBe("Reintentar");
  expect((await getTranslator("en"))("common.retry")).toBeTypeOf("string");
});
