"use client";

import { useState, type ComponentProps } from "react";
import Link, { useLinkStatus } from "next/link";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

export function PendingLink() {
  const { pending } = useLinkStatus();
  const t = useTranslations("common");
  return pending ? (
    // A tint over the whole tapped item: a bar along its bottom read as a stray border.
    <span role="status" className="loading-delay pointer-events-none absolute inset-0 rounded-[inherit]">
      {/* Its own element: loading-delay and the pulse would both set `animation`. */}
      <span className="absolute inset-0 animate-pulse rounded-[inherit] bg-foreground/[0.07]" />
      <span className="sr-only">{t("loading")}</span>
    </span>
  ) : null;
}

// Every page runs on the server, so each prefetch costs a render (two requests: the route, then
// its data). Links on signed-in pages therefore never prefetch just for being on screen: lists and
// tabs use this one, which fetches a page as soon as someone approaches it, and the rest pass
// `prefetch={false}`.
export function DetailLink({ children, className, prefetch: allowed = true, ...props }: Omit<ComponentProps<typeof Link>, "prefetch"> & {
  /** False when there's nothing to fetch, such as a link to the current page. */
  prefetch?: boolean;
}) {
  const [approached, setApproached] = useState(false);
  const prepare = () => setApproached(true);
  return (
    <Link
      {...props}
      className={cn("relative", className)}
      prefetch={allowed && approached}
      onFocus={prepare}
      onPointerEnter={prepare}
      onTouchStart={prepare}
    >
      {children}
      <PendingLink />
    </Link>
  );
}
