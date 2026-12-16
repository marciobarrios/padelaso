"use client";

import type { Pathname } from "@/i18n/routing";
import { Link } from "@/i18n/navigation";
import { useSearchParams } from "next/navigation";
import { Suspense, type ReactNode } from "react";

/**
 * The app's Integraciones settings link to these guides with `?from=app`.
 * Only that flag is read, never a URL, so the return destination is fixed
 * here and cannot be pointed elsewhere (no open redirect).
 */
const APP_SETTINGS_URL = "https://app.padelaso.com/settings";

function useFromApp() {
  return useSearchParams().get("from") === "app";
}

type LinkProps = { className?: string; children: ReactNode };

function GuideLinkInner({ href, className, children }: LinkProps & { href: Pathname }) {
  return <Link href={useFromApp() ? { pathname: href, query: { from: "app" } } : href} className={className}>{children}</Link>;
}

/** Link between guide pages that keeps the `from=app` flag. */
export function GuideLink(props: LinkProps & { href: Pathname }) {
  return (
    <Suspense fallback={<Link href={props.href} className={props.className}>{props.children}</Link>}>
      <GuideLinkInner {...props} />
    </Suspense>
  );
}

function AppBackLinkInner({ className, children }: LinkProps) {
  if (!useFromApp()) return null;
  return <a href={APP_SETTINGS_URL} className={className}>{children}</a>;
}

/**
 * Back to the app's settings, shown only to visitors who came from there: the
 * nav's logo already leads everyone else home.
 */
export function AppBackLink(props: LinkProps) {
  return (
    <Suspense fallback={null}>
      <AppBackLinkInner {...props} />
    </Suspense>
  );
}
