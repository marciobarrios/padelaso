"use client";

import { useState, type ReactNode } from "react";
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

// Long lists should only fetch the detail routes the user approaches.
export function DetailLink({ href, children, className }: {
  href: string;
  children: ReactNode;
  className: string;
}) {
  const [prefetch, setPrefetch] = useState(false);
  const prepare = () => setPrefetch(true);
  return (
    <Link
      href={href}
      className={cn("relative", className)}
      prefetch={prefetch}
      onFocus={prepare}
      onPointerEnter={prepare}
      onTouchStart={prepare}
    >
      {children}
      <PendingLink />
    </Link>
  );
}
