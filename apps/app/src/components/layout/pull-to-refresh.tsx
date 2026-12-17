"use client";

import type { ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRefreshScreen } from "@/lib/db-hooks";
import { Ball } from "./ball";
import { usePullToRefresh } from "./use-pull-to-refresh";

const MESSAGES = {
  pulling: "pulling",
  ready: "ready",
  refreshing: "refreshing",
  success: "done",
  error: "failed",
} as const;

/**
 * Pulling down at the top of the page fetches again every query on screen,
 * like the native app's RefreshControl. Browsers' own pull reloads the whole
 * page, and an iPhone Home Screen web app has none, so the shell brings its own.
 */
export function PullToRefresh({ children }: { children: ReactNode }) {
  const t = useTranslations("common.refresh");
  const refreshScreen = useRefreshScreen();
  const { containerRef, indicatorRef, status, refresh, refreshing } = usePullToRefresh(refreshScreen, true);
  const message = status === "idle" ? "" : t(MESSAGES[status]);

  return (
    // The whole screen above the tab bar takes the gesture, even under short pages.
    <div ref={containerRef} className="relative min-h-[calc(100dvh-7rem)]">
      <div
        ref={indicatorRef}
        aria-hidden="true"
        className="refresh-indicator pointer-events-none absolute top-0 inset-x-0 z-40 flex justify-center opacity-0"
      >
        <div className="flex h-11 items-center gap-2 rounded-full border border-border bg-background px-4 text-xs text-primary shadow-sm">
          <span className={refreshing ? "motion-safe:animate-spin" : undefined}>
            <Ball size={26} />
          </span>
          {message}
        </div>
      </div>
      {/* Keyboard and screen reader users get a button for the gesture. */}
      <button
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:right-2 focus:z-50 focus:rounded-full focus:bg-background focus:p-2"
        aria-label={t("action")}
        aria-busy={refreshing}
        disabled={refreshing}
        onClick={() => void refresh()}
      >
        <RefreshCw aria-hidden="true" />
      </button>
      <p role="status" className={status === "error" ? "mx-auto w-full max-w-lg px-4 pt-3 text-sm text-destructive" : "sr-only"}>
        {message}
      </p>
      {children}
    </div>
  );
}
