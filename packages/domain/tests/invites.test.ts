import { describe, expect, it } from "vitest";

import {
  invitePath,
  normalizeInviteCode,
  normalizePlayerInviteToken,
  whatsAppShareUrl,
} from "../src/invites";

describe("normalizeInviteCode", () => {
  it("uppercases and trims typed or pasted codes", () => {
    expect(normalizeInviteCode(" abc123 ")).toBe("ABC123");
  });

  it("keeps legacy hex codes", () => {
    expect(normalizeInviteCode("3f9a0c")).toBe("3F9A0C");
  });

  it("rejects anything that can't be an invite code", () => {
    expect(normalizeInviteCode("")).toBeNull();
    expect(normalizeInviteCode("ABC")).toBeNull();
    expect(normalizeInviteCode("A".repeat(17))).toBeNull();
    expect(normalizeInviteCode("ABC-12")).toBeNull();
    expect(normalizeInviteCode("../ABC")).toBeNull();
    expect(normalizeInviteCode("ÁBC123")).toBeNull();
  });
});

describe("invitePath", () => {
  it("is the same /join path the native app routes", () => {
    expect(invitePath("ABC123")).toBe("/join/ABC123");
  });

  it("adds a personal invite's token as p", () => {
    expect(invitePath("ABC123", "0123456789abcdef0123456789abcdef")).toBe(
      "/join/ABC123?p=0123456789abcdef0123456789abcdef",
    );
  });
});

describe("normalizePlayerInviteToken", () => {
  it.each([
    [" 0123456789ABCDEF0123456789abcdef ", "0123456789abcdef0123456789abcdef"],
    ["", null],
    [null, null],
    ["0123456789abcdef", null],
    ["0123456789abcdef0123456789abcdef0", null],
    ["0123456789abcdeg0123456789abcdef", null],
    ["../0123456789abcdef0123456789abc", null],
  ])("%j → %j", (raw, expected) => {
    expect(normalizePlayerInviteToken(raw)).toBe(expected);
  });
});

describe("whatsAppShareUrl", () => {
  it("puts the whole message and link in WhatsApp's text parameter", () => {
    const href = whatsAppShareUrl(
      "¡Únete a Pádel & Co 🎾 en Padelaso!",
      "https://app.padelaso.com/join/ABC123?x=1#y",
    );
    // Not wa.me: its redirect replaces emoji with U+FFFD (MAR-578).
    expect(href.startsWith("https://api.whatsapp.com/send?text=")).toBe(true);
    const params = new URL(href).searchParams;
    expect([...params.keys()]).toEqual(["text"]);
    expect(params.get("text")).toBe(
      "¡Únete a Pádel & Co 🎾 en Padelaso! https://app.padelaso.com/join/ABC123?x=1#y",
    );
  });
});
