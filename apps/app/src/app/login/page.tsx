"use client";

import { Ball } from "@/components/layout/ball";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";
import { useTranslations } from "next-intl";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { LoadingFallback } from "@/components/layout/loading-fallback";
import { appleAppStoreId, appleAppStoreUrl } from "@/lib/apple-app-store";
import { isSafeInternalPath } from "@/lib/safe-redirect";

function LoginContent() {
  const t = useTranslations();
  const { user, loading, signInWithGoogle } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectToParam = searchParams.get("redirectTo");
  const redirectTo = isSafeInternalPath(redirectToParam) ? redirectToParam : "/";
  const error = searchParams.get("error");

  useEffect(() => {
    if (!loading && user) {
      router.replace(redirectTo);
    }
  }, [loading, user, router, redirectTo]);

  if (loading || user) {
    return <LoadingFallback />;
  }

  return (
    <div className="court-cover login-cover flex-1 flex flex-col items-center justify-center min-h-dvh px-6 gap-8">
      <Ball size={100} />
      <div className="text-center space-y-2">
        <h1 className="text-5xl font-heading font-extrabold">{t("common.appName")}</h1>
        <p className="text-muted-foreground">
          {t("common.tagline")}
        </p>
      </div>
      {error && (
        <p
          role="alert"
          className="text-sm text-destructive max-w-xs text-center"
        >
          {error}
        </p>
      )}
      <Button
        onClick={() => signInWithGoogle(redirectTo)}
        size="lg"
        className="w-full max-w-xs"
      >
        {t("auth.signInWithGoogle")}
      </Button>
      {/* Only accounts can read the sample, so this signs in first. */}
      <Button
        onClick={() => signInWithGoogle("/sample")}
        variant="outline"
        size="lg"
        className="-mt-4 w-full max-w-xs"
      >
        {t("groups.sample.explore")}
      </Button>
      <AppStoreLink />
    </div>
  );
}

function AppStoreLink() {
  const t = useTranslations();
  const id = appleAppStoreId();
  if (!id) return null;
  return (
    <a
      href={appleAppStoreUrl(id)}
      className="text-sm text-muted-foreground underline underline-offset-4"
    >
      {t("auth.downloadApp")}
    </a>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<LoadingFallback />}>
      <LoginContent />
    </Suspense>
  );
}
