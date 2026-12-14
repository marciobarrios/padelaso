"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { GroupSwitcher } from "@/components/group/group-switcher";

function subscribe(onChange: () => void) {
  window.addEventListener("scroll", onChange, { passive: true });
  return () => window.removeEventListener("scroll", onChange);
}

export function TabHeader({
  title,
  summary,
  action,
  group = true,
}: {
  title?: ReactNode;
  summary?: ReactNode;
  action?: ReactNode;
  group?: boolean;
}) {
  const compact = useSyncExternalStore(
    subscribe,
    () => window.scrollY > 8,
    () => false,
  );
  return (
    <header className="app-header tab-header" data-compact={compact}>
      <div className="header-row">
        <h1>{title ?? <GroupSwitcher home />}</h1>
        {group && title && <GroupSwitcher />}
        {action}
      </div>
      {summary && <div className="header-summary">{summary}</div>}
    </header>
  );
}

export function PageHeader({
  title,
  back,
  backHref,
  action,
}: {
  title: ReactNode;
  back?: boolean;
  backHref?: string;
  action?: ReactNode;
}) {
  const router = useRouter();
  const t = useTranslations("common");
  return (
    <header className="app-header">
      <div className="header-row">
        {(back || backHref) && (
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("back")}
            onClick={() => (backHref ? router.push(backHref) : router.back())}
          >
            <ArrowLeft className="size-5" />
          </Button>
        )}
        <h1>{title}</h1>
        {action}
      </div>
    </header>
  );
}
