"use client";

import { useState, type ReactNode } from "react";
import Link, { useLinkStatus } from "next/link";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

export function PendingLink() {
  const { pending } = useLinkStatus();
  const t = useTranslations("common");
  return pending ? (
    <span role="status" className="loading-delay absolute inset-x-3 bottom-0 h-1 rounded-full bg-sun">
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
