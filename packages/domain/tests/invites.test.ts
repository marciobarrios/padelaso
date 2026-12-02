import { describe, expect, it } from "vitest";

import {
  invitePath,
  inviteShareText,
  memberCountLabel,
  normalizeInviteCode,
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
});

describe("inviteShareText", () => {
  it("names the group and its emoji", () => {
    expect(inviteShareText({ name: "Los del jueves", emoji: "🎾" })).toBe(
      "¡Únete a Los del jueves 🎾 en Padelaso para apuntar nuestros partidos!",
    );
  });
});

describe("memberCountLabel", () => {
  it("agrees in number", () => {
    expect(memberCountLabel(1)).toBe("1 miembro");
    expect(memberCountLabel(0)).toBe("0 miembros");
    expect(memberCountLabel(6)).toBe("6 miembros");
  });
});
