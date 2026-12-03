// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

const redirect = vi.fn((path: string) => {
  throw Object.assign(new Error("NEXT_REDIRECT"), { path });
});
vi.mock("next/navigation", () => ({ redirect }));

const { GET } = await import("./route");
const group = "12345678-1234-4234-8234-123456789abc";

function target(query: string) {
  try {
    GET(new Request(`https://app.padelaso.com/temporada${query}`));
  } catch (error) {
    return (error as { path: string }).path;
  }
  throw new Error("no redirect");
}

describe("/temporada", () => {
  it("sends a shared season link to that season's recap", () => {
    expect(target(`?grupo=${group}&temporada=2026-Q3`)).toBe(`/stats?grupo=${group}&temporada=2026-Q3`);
  });

  it("sends anything else to the stats page on this site", () => {
    for (const query of ["", `?grupo=${group}`, `?grupo=${group}&temporada=2026-Q9`, "?grupo=//evil.com&temporada=2026-Q3"])
      expect(target(query)).toBe("/stats");
  });
});
