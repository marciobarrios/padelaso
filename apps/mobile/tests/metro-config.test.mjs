import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const appRoot = fileURLToPath(new URL("..", import.meta.url));

// MAR-412: Metro bundled apps/mobile/.env.local over the shell's values, so the
// documented local sign-in ran the app against the hosted project.
test("Metro leaves the app's .env files out of the bundle", () => {
  const config = require("../metro.config.cjs");
  const blockList = [config.resolver.blockList].flat();
  const blocked = (file) =>
    blockList.some((pattern) => pattern.test(join(appRoot, file)));

  for (const file of [".env", ".env.local", ".env.development", ".env.development.local"])
    assert.ok(blocked(file), `${file} should be blocked`);
  for (const file of ["src/entry.ts", "src/config/settings.ts", "app.config.ts"])
    assert.ok(!blocked(file), `${file} should be bundled`);
});
