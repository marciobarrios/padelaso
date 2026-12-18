"use client";

import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { GroupSwitcher } from "@/components/group/group-switcher";

/**
 * A tab screen's header scrolls away with the page: the tab bar already says
 * where you are. Detail screens keep a sticky PageHeader for back and actions.
 */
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
  return (
    <header className="app-header tab-header">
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
  intro,
}: {
  title: ReactNode;
  back?: boolean;
  backHref?: string;
  action?: ReactNode;
  /** One line under the title saying what the screen is for. */
  intro?: ReactNode;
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
      {intro && <p className="header-intro">{intro}</p>}
    </header>
  );
}
