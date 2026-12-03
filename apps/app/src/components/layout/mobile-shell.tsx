"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { Home, Users, BarChart3, LogOut, Settings } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/components/auth/auth-provider";
import { useGroup } from "@/components/group/group-provider";
import { GroupSwitcher } from "@/components/group/group-switcher";
import { MobileShellSkeleton } from "./skeletons";

const NAV_ITEMS = [
  { href: "/", label: "home", icon: Home },
  { href: "/players", label: "players", icon: Users },
  { href: "/stats", label: "stats", icon: BarChart3 },
] as const;

export function MobileShell({ children }: { children: React.ReactNode }) {
  const t = useTranslations("nav");
  const pathname = usePathname();
  const { user, signOut } = useAuth();
  const { groups, loading: groupLoading } = useGroup();

  // SSR's requireGroupContext is the auth gate; a duplicate client redirect here once produced a loop on SSR/client state mismatch.
  if (!user || groupLoading || groups.length === 0) {
    return <MobileShellSkeleton />;
  }

  return (
    <div className="flex flex-col min-h-dvh">
      {/* Group switcher bar */}
      <div className="relative mx-auto flex w-full max-w-lg items-center justify-center px-14 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] in-[.ios-web-app]:pt-[calc(env(safe-area-inset-top)+1.25rem)]">
        <GroupSwitcher />
        <Link href="/settings" aria-label={t("settings")} className="absolute left-2 p-3 rounded-full focus-visible:ring-2 focus-visible:ring-ring"><Settings className="size-5" /></Link>
      </div>
      <main className="flex-1 overflow-y-auto pb-20">{children}</main>
      <nav className="fixed bottom-0 inset-x-0 z-50 border-t border-border bg-background pb-[env(safe-area-inset-bottom)]">
        <div className="flex items-center justify-around h-16 max-w-lg mx-auto">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const active =
              href === "/" ? pathname === "/" : pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                prefetch
                className={cn(
                  "flex flex-col items-center gap-1 px-3 py-2 text-xs transition-colors",
                  active
                    ? "text-primary"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Icon className="size-5" />
                <span>{t(label)}</span>
              </Link>
            );
          })}
          <button
            onClick={signOut}
            className="flex flex-col items-center gap-1 px-3 py-2 text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            {user.user_metadata?.avatar_url ? (
              <Image
                src={user.user_metadata.avatar_url}
                alt=""
                width={20}
                height={20}
                className="size-5 rounded-full"
              />
            ) : (
              <LogOut className="size-5" />
            )}
            <span>{t("signOut")}</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
