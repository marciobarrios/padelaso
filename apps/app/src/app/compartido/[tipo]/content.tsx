"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { SHARE_KIND_EMOJI, type ShareTargetKind } from "@padelaso/domain/share-links";
import { Button, buttonVariants } from "@/components/ui/button";
import { useAuth } from "@/components/auth/auth-provider";
import { LoadingFallback } from "@/components/layout/loading-fallback";
import { useGroup } from "@/components/group/group-provider";
import { cn } from "@/lib/utils";

/** A member opens the shared link: switch to its group, then go to what was shared. */
export function OpenSharedLink({ groupId, path }: { groupId: string; path: string }) {
  const router = useRouter();
  const { setActiveGroupId } = useGroup();
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    setActiveGroupId(groupId);
    router.replace(path);
  }, [groupId, path, router, setActiveGroupId]);
  return <LoadingFallback />;
}

/** What someone who can't open the link sees: what it is, and how to get in. */
export function SharedLinkLanding({
  kind,
  signedIn,
  signInPath,
}: {
  kind: ShareTargetKind;
  signedIn: boolean;
  signInPath: string;
}) {
  const t = useTranslations("cards.landing");
  const router = useRouter();
  const { signOut } = useAuth();
  return (
    <main className="min-h-dvh flex flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm space-y-6 text-center">
        <p className="text-6xl leading-none" aria-hidden="true">
          {SHARE_KIND_EMOJI[kind]}
        </p>
        <div className="space-y-2">
          <h1 className="text-2xl font-bold font-heading text-balance">{t(`${kind}.title`)}</h1>
          <p className="text-sm text-muted-foreground text-pretty">
            {signedIn ? t("notMember") : t("signInToOpen")}
          </p>
        </div>
        {signedIn ? (
          <div className="space-y-3">
            {/* Signed in with another account: sign out and back in, then return here. */}
            <Button
              size="lg"
              className="w-full"
              onClick={async () => {
                await signOut();
                router.replace(signInPath);
              }}
            >
              {t("switchAccount")}
            </Button>
            <Link href="/" className={cn(buttonVariants({ variant: "outline", size: "lg" }), "w-full")}>
              {t("goToApp")}
            </Link>
          </div>
        ) : (
          <Link href={signInPath} className={cn(buttonVariants({ size: "lg" }), "w-full")}>
            {t("signIn")}
          </Link>
        )}
      </div>
    </main>
  );
}
