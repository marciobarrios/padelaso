import { describe, expect, it } from "vitest";
import spanish from "@padelaso/i18n/messages/es.json";
import { loadMessages } from "./messages";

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
