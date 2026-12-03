import { describe, expect, it } from "vitest";
import spanish from "@padelaso/i18n/messages/es.json";
import { loadMessages, mergeMessages } from "./messages";

describe("mergeMessages", () => {
  it("keeps every Spanish message the translation lacks, at any depth", () => {
    const source = { common: { cancel: "Cancelar", close: "Cerrar" }, auth: { title: "Entrar" } };
    const translation = { common: { cancel: "Cancel" } };

    expect(mergeMessages(source, translation)).toEqual({
      common: { cancel: "Cancel", close: "Cerrar" },
      auth: { title: "Entrar" },
    });
  });

  it("ignores translated entries whose shape doesn't match Spanish", () => {
    const source = { common: { cancel: "Cancelar" }, title: "Padelaso" };
    const translation = { common: "oops", title: { nested: "x" }, extra: "not in Spanish" };

    expect(mergeMessages(source, translation)).toEqual(source);
  });

  it("doesn't change either catalog", () => {
    const source = { common: { cancel: "Cancelar" } };
    const translation = { common: { cancel: "Cancel" } };
    mergeMessages(source, translation);

    expect(source).toEqual({ common: { cancel: "Cancelar" } });
  });
});

describe("loadMessages", () => {
  it("loads Spanish as it is", async () => {
    expect(await loadMessages("es")).toEqual(spanish);
  });

  it("fills English with Spanish until each message is translated", async () => {
    const english = await loadMessages("en");

    expect(Object.keys(english)).toEqual(Object.keys(spanish));
    expect(english.common.retry).toBeTypeOf("string");
  });
});
