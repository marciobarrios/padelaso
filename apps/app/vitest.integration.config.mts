import { configDefaults, defineConfig } from "vitest/config";
import tsconfigPaths from "vite-tsconfig-paths";

// Replays every group in the database, so it runs alone, after the other files:
// alongside them it slows their concurrent refreshes past the statement timeout.
const WHOLE_DATABASE = ["src/lib/competition-reconciliation.integration.test.ts"];

// Route handlers against the running local Supabase stack (`supabase start`).
export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    environment: "node",
    globalSetup: ["./vitest.integration.global-setup.ts"],
    setupFiles: ["./vitest.integration.setup.ts"],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    projects: [
      {
        extends: true,
        test: {
          name: "integration",
          include: ["src/**/*.integration.test.ts"],
          exclude: [...configDefaults.exclude, ...WHOLE_DATABASE],
          sequence: { groupOrder: 0 },
        },
      },
      {
        extends: true,
        test: { name: "whole-database", include: WHOLE_DATABASE, sequence: { groupOrder: 1 } },
      },
    ],
  },
});
