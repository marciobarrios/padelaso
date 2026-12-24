import { availableParallelism } from "node:os";
import react from "@vitejs/plugin-react";
import { configDefaults, defineConfig } from "vitest/config";
import tsconfigPaths from "vite-tsconfig-paths";

const EXCLUDE = [...configDefaults.exclude, "**/*.integration.test.ts"];

// Only component tests (.tsx) get a DOM, from happy-dom: it sets up faster
// than jsdom. Plain .ts tests run in Node.
export default defineConfig({
  plugins: [tsconfigPaths(), react()],
  test: {
    // Threads share one process, so they use far less CPU and memory than the
    // default forks. Past 4 workers this suite gets no faster.
    pool: "threads",
    maxWorkers: Math.max(1, Math.min(4, availableParallelism() - 1)),
    projects: [
      {
        extends: true,
        test: { name: "node", environment: "node", include: ["**/*.test.ts"], exclude: EXCLUDE },
      },
      {
        extends: true,
        test: { name: "dom", environment: "happy-dom", include: ["**/*.test.tsx"], exclude: EXCLUDE, setupFiles: ["./vitest.setup.ts"] },
      },
    ],
  },
});
