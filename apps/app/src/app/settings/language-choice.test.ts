import { expect, it } from "vitest";
import { parseLanguageChoice } from "./language-choice";

it.each([
  ["auto", null],
  ["es", "es"],
  ["en", "en"],
  ["fr", undefined],
  ["EN", undefined],
  ["", undefined],
  [null, undefined],
] as const)("%j → %j", (value, expected) => {
  expect(parseLanguageChoice(value)).toBe(expected);
});
