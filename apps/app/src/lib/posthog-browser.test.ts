import { describe, expect, it } from "vitest";
import { minimizeBrowserEvent, posthogBrowserPrivacy } from "./posthog-browser";

describe("browser telemetry privacy", () => {
  it("forwards only approved fields on product events, not SDK enrichment", () => {
    const uuid = "e77c9d94-ec41-4a46-8040-bfa6ee146c6c";
    const timestamp = new Date();
    const url = "https://padelaso.test/join/synthetic-code?player=synthetic-token#synthetic";
    const result = minimizeBrowserEvent({
      event: "group_joined",
      uuid,
      timestamp,
      $set: { email: "private@example.test" },
      properties: {
        distinct_id: uuid,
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
      properties: { distinct_id: uuid, group_id: uuid, source: "invite_link", player_linked: true },
    });
  });

  it.each(["$identify", "$snapshot", "$exception", "$pageview", "$autocapture", "future_event"])(
    "drops %s entirely",
    (event) => {
      expect(minimizeBrowserEvent({ uuid: "synthetic", event, properties: {} })).toBeNull();
    },
  );

  it("does not persist analytics IDs or enable replay", () => {
    expect(posthogBrowserPrivacy).toMatchObject({
      persistence: "memory", disable_session_recording: true, person_profiles: "never",
    });
  });
});
