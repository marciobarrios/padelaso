import assert from "node:assert/strict";
import { test } from "node:test";
import { parsePublicSettings, parseServerOrigin } from "../src/config/public-settings.ts";

test("a fresh checkout works without credentials", () => {
  assert.deepEqual(parsePublicSettings({}), {
    status: "sample",
    environment: "development",
  });
});
test("test backend accepts only an HTTPS origin and publishable key", () => {
  assert.deepEqual(
    parsePublicSettings({
      environment: "test",
      url: "https://example.supabase.co/",
      publishableKey: "sb_publishable_example",
    }),
    {
      status: "configured",
      environment: "test",
      url: "https://example.supabase.co",
      publishableKey: "sb_publishable_example",
      local: false,
    },
  );
});
test("only a debug development build may use plain HTTP, and only to a local stack", () => {
  for (const url of [
    "http://127.0.0.1:54321",
    "http://localhost:54321",
    "http://192.168.1.20:54321",
    "http://10.0.2.2:54321",
    "http://172.20.0.5:54321",
  ])
    assert.deepEqual(
      parsePublicSettings({ url, publishableKey: "sb_publishable_example", debug: true }),
      {
        status: "configured",
        environment: "development",
        url,
        publishableKey: "sb_publishable_example",
        local: true,
      },
      url,
    );
  for (const [environment, url, debug = true] of [
    ["development", "http://127.0.0.1:54321", false],
    ["test", "http://127.0.0.1:54321"],
    ["production", "http://127.0.0.1:54321"],
    ["development", "http://172.32.0.1:54321"],
    ["development", "http://8.8.8.8"],
    ["development", "http://localhost.example.com"],
  ])
    assert.deepEqual(
      parsePublicSettings({ environment, url, publishableKey: "sb_publishable_example", debug }),
      { status: "invalid" },
      `${environment} ${url}`,
    );
});
test("unsafe and incomplete settings fail without echoing values", () => {
  for (const input of [
    { environment: "staging" },
    { url: "https://example.supabase.co" },
    {
      url: "https://example.supabase.co",
      publishableKey: "sb_secret_do_not_echo",
    },
    { url: "https://example.supabase.co", publishableKey: "eyJservice_role" },
    ...[
      "http://example.com",
      "not-a-url",
      "https://user:password@example.com",
      "https://example.com/?secret=value",
      "https://example.com/api",
    ].map((url) => ({ url, publishableKey: "sb_publishable_example" })),
  ])
    assert.deepEqual(parsePublicSettings(input), { status: "invalid" });
});

test("production calls app.padelaso.com; other builds call only a web app they are given", () => {
  for (const [input, expected] of [
    [{ environment: "production", url: "https://evil.example/" }, "https://app.padelaso.com"],
    [{ environment: "production" }, "https://app.padelaso.com"],
    [{ environment: "test" }, null],
    [{ environment: "test", url: "https://test.padelaso.example/" }, "https://test.padelaso.example"],
    [{ environment: "test", url: "http://127.0.0.1:3000", debug: true }, null],
    [{ url: "http://10.0.2.2:3000", debug: true }, "http://10.0.2.2:3000"],
    [{ url: "http://127.0.0.1:3000", debug: false }, null],
    [{ url: "http://example.com:3000", debug: true }, null],
    [{ url: "https://web.example/path" }, null],
    [{ url: "https://user:pass@web.example" }, null],
    [{ environment: "staging", url: "https://web.example" }, null],
  ])
    assert.equal(parseServerOrigin(input), expected, JSON.stringify(input));
});
