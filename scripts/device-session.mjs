// Gets an iOS Simulator from nothing to signed in against the local Supabase
// stack in one command: seeds the test accounts, starts Metro, opens the dev
// client and signs in. It polls for each step instead of sleeping.
//
// Usage, from the repository root, with the stack running and Padelaso Dev installed:
//   pnpm device:session --agent-device <path> [--as admin|member] [--port <n>]
//
// <path> is the agent-device command for the open simulator (in T3 Code, the
// one device_open returns). Metro keeps running afterwards; the last line says
// how to stop it.
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";

const APP = "com.padelaso.mobile.dev";
const run = promisify(execFile);
const root = fileURLToPath(new URL("..", import.meta.url));
const appRoot = path.join(root, "apps/mobile");
const { values: options } = parseArgs({
  options: {
    "agent-device": { type: "string" },
    as: { type: "string", default: "member" },
    port: { type: "string" },
  },
});
const device = options["agent-device"];
if (!device || !["admin", "member"].includes(options.as)) {
  console.error("Usage: device:session --agent-device <path> [--as admin|member] [--port <n>]");
  process.exit(1);
}
const started = Date.now();
const log = (message) => console.log(`[${((Date.now() - started) / 1000).toFixed(1)}s] ${message}`);

async function until(what, timeoutMs, check) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const result = await check();
    if (result) return result;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}.`);
    await delay(250);
  }
}

const portIsFree = (port) =>
  new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.listen(port, "127.0.0.1", () => server.close(() => resolve(true)));
  });

async function choosePort() {
  if (options.port) return Number(options.port);
  for (let port = 8091; port < 8191; port++) if (await portIsFree(port)) return port;
  throw new Error("No free port between 8091 and 8190.");
}

// agent-device can leave a fallback screenshot in its working folder.
const deviceOptions = { cwd: os.tmpdir(), maxBuffer: 16 * 1024 * 1024 };

// agent-device exits non-zero when a selector isn't on screen yet; callers poll.
async function agent(...args) {
  try {
    return (await run(device, args, deviceOptions)).stdout;
  } catch (error) {
    if (error.code === "ENOENT") throw new Error(`No agent-device command at ${device}. Open the device again.`);
    return "";
  }
}

// The phone's language decides the labels, so accept each one the app ships.
const messages = ["es", "en", "ca"].map((locale) =>
  JSON.parse(fs.readFileSync(path.join(root, `packages/i18n/messages/${locale}.json`), "utf8")),
);
const labels = (pick) => messages.map(pick);
const text = {
  title: labels((m) => m.native.auth.password.title),
  submit: labels((m) => m.native.auth.password.submit),
  home: labels((m) => m.nav.settings),
  // iOS's own "Save Password?" sheet.
  notNow: ["Not Now", "Ahora no", "Ara no"],
};

// Lines look like `@e14 [button] "Sign in with password" [disabled]`.
async function screen() {
  const nodes = [...(await agent("snapshot", "-i")).matchAll(/^\s*(@e\d+) \[([^\]]+)\](?: "([^"]*)")?(.*)$/gm)].map(
    ([, ref, type, label = "", rest]) => ({ ref, type, label, disabled: rest.includes("[disabled]") }),
  );
  return {
    nodes,
    find: (type, names) => nodes.find((node) => node.type === type && (!names || names.includes(node.label))),
    has: (names) => nodes.some((node) => names.includes(node.label)),
  };
}

async function signIn(email, password) {
  let last = "";
  let submittedAt = 0;
  let homeAt = 0;
  let offered = false;
  await until("the signed-in home screen", 180_000, async () => {
    const view = await screen();
    const act = async (what, ...args) => {
      if (what !== last) log(what);
      last = what;
      await agent(...args);
      return false;
    };
    const notNow = view.find("button", text.notNow);
    if (notNow) {
      offered = submittedAt > 0;
      return act("Dismissing the save-password sheet", "press", notNow.ref);
    }
    // React Native's warning toast, which can sit on top of the sign-in button.
    if (view.nodes.some((node) => node.label.startsWith("!, "))) {
      return act("Dismissing a React Native warning", "react-native", "dismiss-overlay");
    }
    // The form stays up, with its button disabled, while the sign-in runs.
    if (Date.now() - submittedAt < 5_000 && view.has(text.title)) return false;
    const emailField = view.find("text-field");
    const passwordField = view.find("securetextfield");
    const submit = view.find("button", text.submit);
    if (submit && !submit.disabled) {
      await act(`Signing in as ${email}`, "press", submit.ref);
      submittedAt = Date.now();
      return false;
    }
    if (emailField && emailField.label !== email) return act("Filling the email", "fill", emailField.ref, email);
    if (passwordField) return act("Filling the password", "fill", passwordField.ref, password);
    if (view.has(text.title) || emailField) return act("Scrolling to the sign-in form", "scroll", "down");
    if (!view.has(text.home)) return false;
    homeAt ||= Date.now();
    // iOS offers to save the password a moment after the home screen appears.
    return !submittedAt || offered || Date.now() - homeAt > 4_000;
  });
  return submittedAt > 0;
}

const [status, seed, port] = await Promise.all([
  run("pnpm", ["exec", "supabase", "status", "-o", "env"], { cwd: root }).catch(() => null),
  run(process.execPath, [path.join(appRoot, "scripts/seed-local.mjs")]).catch((error) => error),
  choosePort(),
]);
if (!status || seed instanceof Error) {
  console.error(seed.stderr || "The local Supabase stack isn't running. Start it with `pnpm db:start`.");
  process.exit(1);
}
const env = Object.fromEntries(
  [...status.stdout.matchAll(/^([A-Z_]+)="?([^"\n]*)"?$/gm)].map((match) => [match[1], match[2]]),
);
const backend = new URL(env.API_URL).host;
log(`Seeded the test accounts on ${backend}`);

const logFile = path.join(appRoot, `.expo/metro-${port}.log`);
fs.mkdirSync(path.dirname(logFile), { recursive: true });
const output = fs.openSync(logFile, "w");
const metroEnv = {
  ...process.env,
  EXPO_NO_TELEMETRY: "1",
  EXPO_PUBLIC_APP_ENV: "development",
  EXPO_PUBLIC_SUPABASE_URL: env.API_URL,
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: env.PUBLISHABLE_KEY,
};
// With CI set, Metro stops watching files and serves stale code.
delete metroEnv.CI;
const metro = spawn("pnpm", ["exec", "expo", "start", "--dev-client", "--localhost", "--port", String(port)], {
  cwd: appRoot,
  env: metroEnv,
  detached: true,
  stdio: ["ignore", output, output],
});
metro.unref();
const stop = () => {
  try {
    process.kill(-metro.pid);
  } catch {
    // It already exited.
  }
};
const base = `http://127.0.0.1:${port}`;
try {
  await until("Metro", 60_000, async () => {
    if (metro.exitCode !== null) throw new Error(`Metro exited. See ${logFile}`);
    const response = await fetch(`${base}/status`).catch(() => null);
    return response?.ok;
  });
  // A bundle for a hosted backend must never reach the sign-in below.
  if (!fs.readFileSync(logFile, "utf8").includes(`Supabase backend ${backend}`)) {
    throw new Error(`Metro didn't report the local backend ${backend}. See ${logFile}`);
  }
  log(`Metro is ready on ${base}`);
  const link = `padelaso-dev://expo-development-client/?url=${encodeURIComponent(base)}`;
  await run(device, ["open", APP, link, "--no-snapshot"], deviceOptions);
  log("Opened the app; waiting for the bundle");
  const submitted = await signIn(`${options.as}@padelaso.test`, "padelaso-local");
  log(submitted ? "Signed in" : "Already signed in. To switch accounts, sign out from Settings and run this again.");
} catch (error) {
  stop();
  console.error(error.message);
  process.exit(1);
}
console.log(`Metro log: ${logFile}\nStop Metro: kill -- -${metro.pid}`);
process.exit(0);
