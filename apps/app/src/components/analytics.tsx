"use client";

import { Analytics as VercelAnalytics, type BeforeSend } from "@vercel/analytics/next";
import { scrubInviteSecrets } from "@/lib/sentry-options";

// Page views carry the full URL, so an invite link (/join/CODE?p=TOKEN, or the
// same link inside a sign-in redirect) would reach the analytics dashboard.
const beforeSend: BeforeSend = (event) => ({ ...event, url: scrubInviteSecrets(event.url) });

export function Analytics() {
  return <VercelAnalytics beforeSend={beforeSend} />;
}
