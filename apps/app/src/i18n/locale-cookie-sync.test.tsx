import { render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { LocaleCookieSync } from "./locale-cookie-sync";

afterEach(() => {
  document.cookie = "NEXT_LOCALE=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
});

it("caches the account's language for signed-out pages", () => {
  render(<LocaleCookieSync account="en" />);
  expect(document.cookie).toContain("NEXT_LOCALE=en");
});

it("clears the cache when the account goes back to Automático", () => {
  document.cookie = "NEXT_LOCALE=en; path=/";
  render(<LocaleCookieSync account={null} />);
  expect(document.cookie).not.toContain("NEXT_LOCALE");
});
