import { describe, expect, it } from "vitest";
import { PLAYER_NAME_MAX_LENGTH, playerNameProblem } from "../src/players";

const players = [
  { id: "a", name: "Lucía" },
  { id: "b", name: "Juan Carlos" },
];

describe("playerNameProblem", () => {
  it.each([
    ["Marta", undefined, null],
    ["", undefined, "required"],
    ["   ", undefined, "required"],
    ["x".repeat(PLAYER_NAME_MAX_LENGTH), undefined, null],
    ["x".repeat(PLAYER_NAME_MAX_LENGTH + 1), undefined, "tooLong"],
    // Ends and inner runs of spaces don't count towards the limit.
    [`  ${"x".repeat(PLAYER_NAME_MAX_LENGTH)}  `, undefined, null],
    ["Lucía", undefined, "duplicate"],
    ["lucia", undefined, "duplicate"],
    [" LUCÍA ", undefined, "duplicate"],
    ["juan   carlos", undefined, "duplicate"],
    ["Lucía M.", undefined, null],
    // Renaming a player to its own name, or another spelling of it, is fine.
    ["lucia", "a", null],
    ["Lucía", "b", "duplicate"],
  ] as const)("%j (renaming %s) → %s", (name, selfId, expected) => {
    expect(playerNameProblem(name, players, selfId)).toBe(expected);
  });
});

