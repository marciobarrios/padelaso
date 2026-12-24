import { execFileSync } from "node:child_process";
import path from "node:path";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  interface ProvidedContext {
    supabaseStatus: Record<string, string>;
  }
}

// Reads the running stack's keys once per project instead of once per test file:
// the CLI takes over a second to start each time.
export default function setup(project: TestProject) {
  const status = JSON.parse(
    execFileSync("pnpm", ["exec", "supabase", "status", "-o", "json"], {
      cwd: path.resolve(import.meta.dirname, "../.."),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    })
  ) as Record<string, string>;
  project.provide("supabaseStatus", status);
}
