import type { BeforeSendFn, PostHogConfig } from "posthog-js";

const dimensions = {
  account_deleted: ["groups_deleted_count"],
  group_created: ["group_id", "source"],
  group_joined: ["group_id", "source", "method", "player_linked"],
  live_match_started: ["match_id", "group_id", "destination"],
  login_started: ["provider"],
  match_deleted: ["match_id", "group_id"],
  match_finished: ["match_id", "group_id", "source"],
  match_recorded: ["match_id", "group_id", "set_count", "event_count"],
  match_vote_cast: ["match_id", "vote_type"],
  player_claimed: ["group_id", "method"],
} as const;

const categories: Record<string, readonly string[]> = {
  source: ["onboarding", "group_switcher", "invite_link", "scorekeeper", "match_detail"],
  method: ["invite_code", "personal_invite", "claimed_existing", "created_own"],
  destination: ["pinned", "watch"],
  provider: ["google"],
  vote_type: ["mvp", "jugada_del_partido"],
};

export const minimizeBrowserEvent: BeforeSendFn = (event) => {
  if (!event || !Object.hasOwn(dimensions, event.event)) return null;

  // Rebuild rather than redact known URL keys. SDK enrichment, nested
  // properties and future event types are not trusted as telemetry fields.
  const allowed = dimensions[event.event as keyof typeof dimensions];
  const properties: NonNullable<typeof event.properties> = {};
  for (const key of ["distinct_id", ...allowed]) {
    const value = event.properties?.[key];
    if (key.endsWith("_id")) {
      if (typeof value === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)) {
        properties[key] = value;
      }
    } else if (key.endsWith("_count") && typeof value === "number" && Number.isSafeInteger(value) && value >= 0) {
      properties[key] = value;
    } else if (typeof value === "boolean" && key === "player_linked") {
      properties[key] = value;
    } else if (typeof value === "string" && categories[key]?.includes(value)) {
      properties[key] = value;
    }
  }
  return { uuid: event.uuid, event: event.event, timestamp: event.timestamp, properties };
};

export const posthogBrowserPrivacy = {
  autocapture: false,
  capture_pageview: false,
  capture_pageleave: false,
  capture_exceptions: false,
  capture_performance: false,
  capture_dead_clicks: false,
  disable_session_recording: true,
  disable_surveys: true,
  person_profiles: "never",
  persistence: "memory",
  advanced_disable_flags: true,
  disable_external_dependency_loading: true,
  before_send: minimizeBrowserEvent,
} satisfies Partial<PostHogConfig>;
