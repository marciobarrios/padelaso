import type { MCPAnalyticsOptions } from "@posthog/mcp";

export const posthogMcpPrivacy = {
  context: false,
  captureModel: false,
  enableConversationId: false,
  captureParameters: false,
  captureResponses: false,
  captureErrorMessages: false,
  enableExceptionAutocapture: false,
  sendInitializeEvent: false,
  sendToolsListEvent: false,
  beforeSend: (event) => {
    if (event.event !== "$mcp_tool_call") return null;
    const {
      $mcp_tool_name: tool,
      $mcp_duration_ms: duration,
      $mcp_is_error: isError,
    } = event.properties;
    if (typeof tool !== "string" || !/^[a-z_]+$/.test(tool)) return null;
    // The pinned SDK applies this hook to the final payload, before enqueue.
    // A constant ID is required by PostHog, but must not identify a user.
    return {
      event: event.event,
      type: event.type,
      timestamp: event.timestamp,
      distinct_id: "padelaso-mcp",
      options: { process_person_profile: false },
      properties: {
        $mcp_tool_name: tool,
        $mcp_duration_ms: typeof duration === "number" ? duration : 0,
        $mcp_is_error: isError === true,
      },
    };
  },
} satisfies MCPAnalyticsOptions;
