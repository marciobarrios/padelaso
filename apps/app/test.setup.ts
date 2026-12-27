import { afterEach } from "vitest";

// Loaded only for files that run with a DOM: the import costs time in each one.
if (typeof document !== "undefined") {
  const { cleanup } = await import("@testing-library/react");
  afterEach(cleanup);
}
