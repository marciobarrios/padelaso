// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

// The root layout reads cookies and headers to pick the visitor's language
// (MAR-319), so no page can be rendered statically: a static route under it
// fails at runtime with DYNAMIC_SERVER_USAGE (HTTP 500).
it("keeps every page dynamic, since the root layout reads the request's language", () => {
  const appDir = import.meta.dirname;
  const staticRoutes = readdirSync(appDir, { recursive: true, encoding: "utf8" })
    .filter((file) => /(^|\/)(page|layout)\.tsx?$/.test(file))
    .filter((file) =>
      /generateStaticParams|dynamic\s*=\s*["']force-static["']/.test(
        readFileSync(path.join(appDir, file), "utf8"),
      ),
    );

  expect(staticRoutes).toEqual([]);
});
