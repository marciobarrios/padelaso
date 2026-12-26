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
  method: ["invite_code", "personal_invite", "scheduled_match", "claimed_existing", "created_own"],
  destination: ["pinned", "watch"],
  provider: ["google"],
  vote_type: ["mvp", "jugada_del_partido"],
};

const funnelIdKey = "padelaso:funnel-id";
const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
let funnelId: string | undefined;

function getBrowserFunnelId(): string | undefined {
  if (funnelId) return funnelId;
  if (typeof window === "undefined") return undefined;

  try {
    const saved = window.sessionStorage.getItem(funnelIdKey);
    if (saved && uuidPattern.test(saved)) return (funnelId = saved);
  } catch {
    // When storage is blocked, still measure events within this document.
  }

  funnelId = window.crypto?.randomUUID?.();
  if (funnelId) {
    try {
      // Persist only our random ID, not PostHog state or any account data.
      window.sessionStorage.setItem(funnelIdKey, funnelId);
    } catch {
      // Memory-only fallback.
    }
  }
  return funnelId;
}

export function resetBrowserFunnelId(): void {
  funnelId = undefined;
  try {
    window.sessionStorage.removeItem(funnelIdKey);
  } catch {
    // Storage may be unavailable.
  }
}

export const minimizeBrowserEvent: BeforeSendFn = (event) => {
  if (!event || !Object.hasOwn(dimensions, event.event)) return null;

  // Rebuild rather than redact known URL keys. SDK enrichment, nested
  // properties and future event types are not trusted as telemetry fields.
  const allowed = dimensions[event.event as keyof typeof dimensions];
  const distinctId = getBrowserFunnelId();
  if (!distinctId) return null;
  const properties: NonNullable<typeof event.properties> = {
    distinct_id: distinctId,
    $process_person_profile: false,
  };
  // The project token, not a secret: PostHog drops every event without it (MAR-664).
  if (typeof event.properties?.token === "string") properties.token = event.properties.token;
  for (const key of allowed) {
    const value = event.properties?.[key];
    if (key.endsWith("_id")) {
      if (typeof value === "string" && uuidPattern.test(value)) {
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
