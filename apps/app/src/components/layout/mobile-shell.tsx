"use client";

import { DetailLink } from "./detail-link";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { Home, Users, BarChart3, Plus, Settings, LogOut } from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { useGroup } from "@/components/group/group-provider";
import { Button, buttonVariants } from "@/components/ui/button";
import { isSampleGroup } from "@padelaso/domain/groups";
import { clearSampleGroupCookie } from "@/lib/active-group-cookie";
import { cn } from "@/lib/utils";
import { LoadingFallback } from "./loading-fallback";
import { PullToRefresh } from "./pull-to-refresh";

const NAV_ITEMS = [
  { href: "/", label: "home", icon: Home },
  { href: "/players", label: "players", icon: Users },
  { href: "/matches/new", label: "newMatch", icon: Plus },
  { href: "/stats", label: "stats", icon: BarChart3 },
  { href: "/settings", label: "settings", icon: Settings },
] as const;

/**
 * A tab stays marked on its own pages: the match list and a match under Inicio,
 * a player's profile under Jugadores, a group's settings under Ajustes.
 * DESIGN.md's «Tab bar» table lists them; the phone marks the same tabs.
 */
function isCurrent(href: string, pathname: string) {
  if (href === "/") return pathname === "/" || (pathname.startsWith("/matches") && pathname !== "/matches/new");
  if (href === "/settings" && /^\/groups\/[^/]+$/.test(pathname) && pathname !== "/groups/onboarding") return true;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function BottomNav() {
  const t = useTranslations();
  const pathname = usePathname();
  const { activeGroup } = useGroup();
  const sample = isSampleGroup(activeGroup?.id);
  // Nothing can be recorded or set in the sample.
  const items = sample ? NAV_ITEMS.filter(({ label }) => label !== "newMatch" && label !== "settings") : NAV_ITEMS;
  // Only iOS WebKit supports -webkit-touch-callout. Safari there adds its own gap
  // under the bar, so iOS gets less padding than every other browser.
  return (
    <nav className="fixed bottom-0 inset-x-0 z-40 border-t-[3px] border-line bg-card pb-[max(0.5rem,env(safe-area-inset-bottom))] supports-[-webkit-touch-callout:none]:pb-[max(0px,calc(env(safe-area-inset-bottom)-1rem))]">
      {sample && <SampleGroupActions />}
      <div className={cn("grid items-center max-w-lg mx-auto px-2 pt-2 gap-1", sample ? "grid-cols-3" : "grid-cols-5")}>
        {items.map(({ href, label, icon: Icon }) =>
          label === "newMatch" ? (
            <DetailLink
              key={href}
              href={href}
              prefetch={pathname !== href}
              aria-label={t("matches.newMatch")}
              className="relative -mt-5 grid size-14 sm:size-16 self-start justify-self-center place-items-center -rotate-4 rounded-[20px] border-[3px] border-line bg-court text-white shadow-print transition-[rotate,scale,translate,box-shadow] duration-200 ease-out hover:rotate-0 hover:scale-105 active:translate-x-0.5 active:translate-y-0.5 active:scale-100 active:shadow-none motion-reduce:transition-none"
            >
              <Plus className="size-8" strokeWidth={3} />
            </DetailLink>
          ) : (
            <DetailLink
              key={href}
              href={href}
              prefetch={pathname !== href}
              aria-current={isCurrent(href, pathname) ? "page" : undefined}
              className="relative flex min-h-[58px] flex-col items-center justify-center gap-1 rounded-[16px] text-center text-[11px] min-[370px]:text-xs leading-tight font-bold text-muted-foreground hover:bg-muted aria-[current=page]:bg-sun aria-[current=page]:text-ink"
            >
              <Icon className="size-6" strokeWidth={2.25} />
              <span className="max-w-full tracking-tight break-words">{t(`nav.${label}`)}</span>
            </DetailLink>
          ),
        )}
      </div>
    </nav>
  );
}

/** Always in view in the sample group: out of it, or on to a group of their own. */
function SampleGroupActions() {
  const t = useTranslations("groups.sample");
  const leave = () => {
    clearSampleGroupCookie();
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load, so no page of the sample stays in the router's cache
    window.location.assign("/");
  };
  return (
    <div className="mx-auto flex max-w-lg gap-2 px-3 pt-3">
      <Button variant="outline" onClick={leave}>
        <LogOut aria-hidden="true" />
        {t("leave")}
      </Button>
      <Link href="/groups/onboarding?create" prefetch={false} className={cn(buttonVariants(), "min-w-0 flex-1")}>
        <Plus aria-hidden="true" />
        {t("create")}
      </Link>
    </div>
  );
}

export function SignOutButton() {
  const { signOut } = useAuth();
  const t = useTranslations("nav");
  return (
    <Button className="w-full" variant="outline" onClick={signOut}>
      <LogOut />
      {t("signOut")}
    </Button>
  );
}

/**
 * `refreshable`: pulling down refreshes the page (default). The scorekeeper
 * turns it off so a pull while scoring court-side never refetches the match.
 */
export function MobileShell({ children, refreshable = true }: { children: React.ReactNode; refreshable?: boolean }) {
  const { user } = useAuth();
  const { groups, activeGroup, loading } = useGroup();
  const sample = isSampleGroup(activeGroup?.id);
  if (!user || loading || (groups.length === 0 && !sample)) return <LoadingFallback />;
  // Every screen keeps the tab bar, so home is one tap away from any match or
  // player. The pinned scorer skips the shell to take the whole screen.
  return (
    <div className="flex flex-col min-h-dvh">
      <main className={cn("flex-1", sample ? "pb-44" : "pb-28")}>
        {refreshable ? <PullToRefresh>{children}</PullToRefresh> : children}
      </main>
      <BottomNav />
    </div>
  );
}
