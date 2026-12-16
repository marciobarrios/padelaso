"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { GroupSwitcher } from "@/components/group/group-switcher";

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
  const header = useRef<HTMLElement>(null);
  useEffect(() => {
    const node = header.current;
    if (!node) return;

    // A compact header changes the page height. Read scroll position only
    // on browser events, never as a snapshot during React's commit.
    const update = () => {
      const compact = window.scrollY > 8;
      if (compact === (node.dataset.compact === "true")) return;
      // On a nearly fitting page, shrinking could clamp scrollY back to 0.
      if (compact && document.documentElement.scrollHeight - window.innerHeight <= node.offsetHeight) {
        return;
      }
      node.dataset.compact = String(compact);
    };

    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);
  return (
    <header ref={header} className="app-header tab-header">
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
