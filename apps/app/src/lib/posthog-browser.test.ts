import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const firstId = "159fa9b2-90e6-40ce-bf47-a95d050d098b";
const secondId = "8f0d7b6e-dc0d-4c70-9a7f-4f3f7818e5c4";

beforeEach(() => {
  vi.resetModules();
  const storage = new Map<string, string>();
  vi.stubGlobal("window", {
    crypto: { randomUUID: vi.fn().mockReturnValueOnce(firstId).mockReturnValue(secondId) },
    sessionStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("browser telemetry privacy", () => {
  it("forwards only approved fields and the project token on product events, not SDK enrichment", async () => {
    const { minimizeBrowserEvent } = await import("./posthog-browser");
    const uuid = "e77c9d94-ec41-4a46-8040-bfa6ee146c6c";
    const timestamp = new Date();
    const url = "https://padelaso.test/join/synthetic-code?player=synthetic-token#synthetic";
    const result = minimizeBrowserEvent({
      event: "group_joined",
      uuid,
      timestamp,
      $set: { email: "private@example.test" },
      properties: {
        token: "phc_synthetic",
        distinct_id: uuid,
        $process_person_profile: true,
        group_id: uuid,
        source: "invite_link",
        method: "synthetic_code",
        player_linked: true,
        $current_url: url,
        $referrer: url,
        $pathname: "/join/synthetic-code",
        nested: { url },
      },
    });
    expect(result).toEqual({
      event: "group_joined", uuid, timestamp,
      properties: {
        // MAR-664: without the project token PostHog drops the event.
        token: "phc_synthetic", distinct_id: firstId, $process_person_profile: false,
        group_id: uuid, source: "invite_link", player_linked: true,
      },
    });
  });

  it.each(["$identify", "$snapshot", "$exception", "$pageview", "$autocapture", "future_event"])(
    "drops %s entirely",
    async (event) => {
      const { minimizeBrowserEvent } = await import("./posthog-browser");
      expect(minimizeBrowserEvent({ uuid: "synthetic", event, properties: {} })).toBeNull();
    },
  );

  it("connects sign-in, onboarding and the first match across reloads, but not across sign-out", async () => {
    async function afterNavigation(event: string) {
      vi.resetModules();
      const { minimizeBrowserEvent } = await import("./posthog-browser");
      const payload = minimizeBrowserEvent({
        event, uuid: "synthetic-event", properties: { distinct_id: secondId },
      });
      return payload?.properties?.distinct_id;
    }

    expect(await afterNavigation("login_started")).toBe(firstId);
    expect(await afterNavigation("group_joined")).toBe(firstId);
    expect(await afterNavigation("match_recorded")).toBe(firstId);

    const { resetBrowserFunnelId } = await import("./posthog-browser");
    resetBrowserFunnelId();
    expect(await afterNavigation("login_started")).toBe(secondId);
  });

  it("still measures events within the document if session storage is blocked", async () => {
    Object.defineProperty(window, "sessionStorage", {
      get() { throw new Error("storage not available"); },
    });
    const { minimizeBrowserEvent, resetBrowserFunnelId } = await import("./posthog-browser");

    const capture = () => minimizeBrowserEvent({ event: "login_started", uuid: "synthetic-event", properties: {} });
    expect(capture()?.properties?.distinct_id).toBe(firstId);
    expect(capture()?.properties?.distinct_id).toBe(firstId);
    resetBrowserFunnelId();
    expect(capture()?.properties?.distinct_id).toBe(secondId);
  });
});
