import assert from "node:assert/strict";
import { test } from "node:test";
import { redactEvent } from "../src/diagnostics/redact.ts";

const secrets = [
  "Marta", "marta@padelaso.test", "eyJhbGciOiJIUzI1NiJ9.e30.x", "ABC123", "6-4 7-5", "0f9c2d1e-group",
];
const [name, email, token, code, score, group] = secrets;

test("a report keeps the failure and the build, and no text from the app (MAR-169)", () => {
  const event = {
    type: undefined,
    event_id: "1",
    platform: "javascript",
    environment: "test",
    release: "com.padelaso.mobile.test@0.1.0+7",
    dist: "7",
    message: `${name} ${score}`,
    transaction: `/groups/${group}`,
    server_name: `iPhone de ${name}`,
    user: { id: group, email },
    request: { url: `padelaso://join/${code}?p=${token}`, headers: { Authorization: token } },
    breadcrumbs: [{ message: `GET /rest/v1/players?name=eq.${name}` }],
    extra: { match: { players: [name], score } },
    tags: { runtime_version: "61a469", "event.origin": "ios", player: name },
    contexts: {
      app: { app_version: "0.1.0", app_build: "7", view_names: [group] },
      device: { model: "iPhone18,1", name: `iPhone de ${name}` },
      os: { name: "iOS", version: "27.0" },
      Error: { details: `Key (email)=(${email}) already exists.` },
      trace: { data: { url: code } },
    },
    exception: {
      values: [
        {
          type: "PostgrestError",
          value: `duplicate key: ${email} ${token}`,
          mechanism: { type: "onerror", handled: false, data: { url: code } },
          stacktrace: {
            frames: [{ filename: "app:///main.jsbundle", function: email, lineno: 1, colno: 42, vars: { name } }],
          },
        },
        { type: name, value: `Cannot read property '${name}' of undefined` },
      ],
    },
  };

  const sent = redactEvent(event);
  const text = JSON.stringify(sent);
  for (const secret of secrets) assert.ok(!text.includes(secret), `${secret} was sent`);
  assert.deepEqual(sent.tags, { runtime_version: "61a469", "event.origin": "ios" });
  // An empty location stops Sentry from storing the city it finds from the IP.
  assert.deepEqual(sent.user, { geo: {} });
  assert.equal(sent.release, event.release);
  assert.deepEqual(sent.contexts, {
    app: { app_version: "0.1.0", app_build: "7" },
    device: { model: "iPhone18,1" },
    os: { name: "iOS", version: "27.0" },
  });
  assert.deepEqual(sent.exception.values[0], {
    type: "PostgrestError",
    value: "[Filtered]",
    mechanism: { type: "onerror", handled: false },
    stacktrace: { frames: [{ filename: "app:///main.jsbundle", lineno: 1, colno: 42 }] },
  });
});

test("a report keeps an error's code only when it looks like one (MAR-831)", () => {
  const sentCode = (error_code) => redactEvent({ type: undefined, tags: { error_code } }).tags.error_code;
  for (const code of ["ERR_NOTIFICATIONS_SERVER_ERROR", "E_REGISTRATION_FAILED", "42501", "-25308"])
    assert.equal(sentCode(code), code);
  for (const text of ["ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]", "0f9c2d1e-1234-4321-8321-cba987654321", email, "", undefined])
    assert.equal(sentCode(text), undefined, text);
});

test("only the JavaScript engine's own messages stay readable, without the names in them", () => {
  const messages = {
    [`Cannot read property '${name}' of undefined`]: "Cannot read property [Filtered] of undefined",
    [`Cannot read properties of null (reading '${name}')`]: "Cannot read property [Filtered] of null",
    [`${name}.map is not a function (it is undefined)`]: "[Filtered] is not a function",
    [`Property '${name}' doesn't exist`]: "Property [Filtered] doesn't exist",
    [`JSON Parse error: Unexpected token: ${name}`]: "JSON Parse error",
    "Maximum call stack size exceeded (native stack depth)": "Maximum call stack size exceeded",
    "Network request failed": "Network request failed",
    [`Network request failed for ${name}`]: "[Filtered]",
    [`Invalid URL: padelaso://join/${code}`]: "[Filtered]",
    [`${name} of undefined\nCannot read property`]: "[Filtered]",
    "": "[Filtered]",
  };
  for (const [value, expected] of Object.entries(messages)) {
    const sent = redactEvent({ type: undefined, exception: { values: [{ type: "TypeError", value }] } });
    assert.equal(sent.exception.values[0].value, expected, value);
  }
});
