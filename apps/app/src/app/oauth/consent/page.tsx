import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Check, X } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { canUseMcpClient } from "@/lib/mcp/client-admission";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { isSafeClientRedirect, loginPath, parseAuthorizationId, requestedScopes } from "./_lib";
import { ConsentForm } from "./consent-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("oauth");
  return { title: t("metaTitle"), robots: { index: false } };
}

const CAN = ["groups", "read", "record", "removeEvent"] as const;
/** Scopes Supabase supports, named in `oauth.scopes`; others show as they are. */
const NAMED_SCOPES = ["openid", "email", "profile", "phone", "offline_access"] as const;
const isNamedScope = (scope: string): scope is (typeof NAMED_SCOPES)[number] =>
  (NAMED_SCOPES as readonly string[]).includes(scope);
// The grant is a full account token, so this describes the connection's tools
// and never promises that the application is unable to do more (`notOffered`).

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-12">
      <section
        aria-labelledby="consent-title"
        className="w-full max-w-md space-y-6 rounded-4xl bg-card p-6 text-card-foreground shadow-md ring-1 ring-foreground/5 dark:ring-foreground/10"
      >
        <p className="font-heading text-xs tracking-widest text-muted-foreground">PADELASO</p>
        {children}
      </section>
    </main>
  );
}

function Notice({ title, body, action }: { title: string; body: string; action: string }) {
  return (
    <Shell>
      <h1 id="consent-title" className="font-heading text-2xl font-bold text-balance">{title}</h1>
      <p role="alert" className="text-muted-foreground text-pretty">{body}</p>
      <Button size="lg" render={<Link href="/" />}>{action}</Button>
    </Shell>
  );
}

function hostOf(url: string) {
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

export default async function ConsentPage({
  searchParams,
}: {
  searchParams: Promise<{ authorization_id?: string | string[]; error?: string }>;
}) {
  const params = await searchParams;
  const t = await getTranslations("oauth");
  if (params.error === "expired") {
    return <Notice title={t("expired.title")} body={t("expired.body")} action={t("goToApp")} />;
  }
  const authorizationId = parseAuthorizationId(params.authorization_id);
  if (!authorizationId) {
    return <Notice title={t("invalid.title")} body={t("invalid.body")} action={t("goToApp")} />;
  }

  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(loginPath(authorizationId));

  const { data: details, error } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId);
  if (error || !details) {
    return <Notice title={t("expired.title")} body={t("expired.usedBody")} action={t("goToApp")} />;
  }
  // Supabase skips consent for a client the user already approved with these scopes.
  if (!("authorization_id" in details)) {
    if (!isSafeClientRedirect(details.redirect_url)) redirect("/oauth/consent?error=expired");
    redirect(details.redirect_url);
  }

  const clientName = details.client.name?.trim() || t("unknownClient");
  const destination = hostOf(details.redirect_uri);
  const identity = requestedScopes(details.scope).map((scope) =>
    isNamedScope(scope) ? t(`scopes.${scope}`) : scope,
  );
  const canApprove = await canUseMcpClient(details.client.id);

  return (
    <Shell>
      <div className="space-y-2">
        <h1 id="consent-title" className="font-heading text-2xl font-bold text-balance">
          {t("title", { client: clientName })}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t.rich("signedInAs", {
            email: details.user.email || user.email || "",
            strong: (chunks) => <span className="font-medium text-foreground">{chunks}</span>,
          })}
        </p>
      </div>

      {canApprove ? (
        <>
          <div className="space-y-3">
            <h2 className="text-sm font-medium">{t("permission")}</h2>
            <ul className="space-y-2 text-sm">
              {CAN.map((item) => (
                <li key={item} className="flex gap-2">
                  <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
                  <span>{t(`can.${item}`)}</span>
                </li>
              ))}
              <li className="flex gap-2 text-muted-foreground">
                <X aria-hidden className="mt-0.5 size-4 shrink-0" />
                <span>{t("notOffered")}</span>
              </li>
            </ul>
            {identity.length > 0 && (
              <p className="text-xs text-muted-foreground">
                {t("alsoReceives", { scopes: identity.join(", ") })}
              </p>
            )}
          </div>
          <div className="space-y-2 text-xs text-muted-foreground text-pretty">
            <p>{t("summary")}</p>
            <p>{t("revokeDelay")}</p>
            {destination && (
              <p>
                {t.rich("returnTo", {
                  host: destination,
                  strong: (chunks) => <span className="font-medium text-foreground">{chunks}</span>,
                })}
              </p>
            )}
          </div>
        </>
      ) : (
        <p role="alert" className="text-muted-foreground text-pretty">
          {t("notAllowed")}
        </p>
      )}

      <p className="text-xs text-muted-foreground">
        {t.rich("privacy", {
          link: (chunks) => (
            <a href="https://padelaso.com/privacidad" target="_blank" rel="noopener noreferrer" className="underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4">
              {chunks}
            </a>
          ),
        })}
      </p>
      <ConsentForm authorizationId={authorizationId} canApprove={canApprove} />
    </Shell>
  );
}
