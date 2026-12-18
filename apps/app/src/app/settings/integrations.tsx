"use client";

import { useRef, useState } from "react";
import useSWR from "swr";
import { useTranslations } from "next-intl";
import { getBrowserClient } from "@/lib/supabase";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import type { OAuthGrant } from "@supabase/supabase-js";

// `from=app` makes the guides' back link return here (apps/marketing/src/app/assistants/from-app.tsx).
const CONNECT_GUIDES_URL = "https://padelaso.com/assistants?from=app#conectar";
const ASSISTANTS_HELP_URL = "https://padelaso.com/assistants?from=app";

export function Integrations() {
  const t = useTranslations("settings.integrations");
  const tCommon = useTranslations("common");
  const { user } = useAuth();
  const { data: grants, error, isLoading, mutate } = useSWR(
    user ? ["oauth-grants", user.id] : null,
    async () => {
      const result = await getBrowserClient().auth.oauth.listGrants();
      if (result.error) throw result.error;
      return result.data;
    }
  );
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<OAuthGrant | null>(null);
  const [pending, setPending] = useState(false);
  const [revokeError, setRevokeError] = useState(false);
  const [message, setMessage] = useState("");

  async function revoke() {
    if (!selected || pending) return;
    setPending(true);
    setRevokeError(false);
    try {
      const result = await getBrowserClient().auth.oauth.revokeGrant({ clientId: selected.client.id });
      if (result.error) throw result.error;
      await mutate((current) => current?.filter((grant) => grant.client.id !== selected.client.id), { revalidate: false });
      setMessage(t("disconnected", { name: selected.client.name || t("unknownApp") }));
      dialog.current?.close();
    } catch {
      setRevokeError(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="integrations-title" className="space-y-3">
      <h2 id="integrations-title" className="px-1 text-2xl">{t("title")}</h2>
      <div data-box className="space-y-4">
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">{t("intro")}</p>
        <p className="text-sm text-muted-foreground">{t("revocationNote")}</p>
        <p className="text-sm"><a href={ASSISTANTS_HELP_URL} className="underline underline-offset-4">{t("whatToAsk")}</a></p>
      </div>
      {(!user || isLoading) && <p role="status">{t("loading")}</p>}
      {error && <div role="alert" className="space-y-2"><p>{t("loadError")}</p><Button variant="outline" onClick={() => void mutate()}>{tCommon("retry")}</Button></div>}
      {grants?.length === 0 && <div className="rounded-xl border border-border p-5 text-center space-y-2"><p className="font-bold">{t("emptyTitle")}</p><p className="text-sm text-muted-foreground">{t("emptyBody")}</p><p className="text-sm"><a href={CONNECT_GUIDES_URL} className="underline underline-offset-4">{t("connectGuide")}</a></p></div>}
      {grants && grants.length > 0 && <ul className="space-y-3">{grants.map((grant) => <li key={grant.client.id} className="rounded-xl border border-border p-4 space-y-3">
        <p className="font-bold break-words">{grant.client.name || t("unknownApp")}</p>
        <Button variant="outline" className="min-h-11 text-destructive hover:text-destructive" onClick={() => {
          setSelected(grant);
          setRevokeError(false);
          dialog.current?.showModal();
        }}>{t("disconnect")}<span className="sr-only"> {grant.client.name || t("unknownAppLower")}</span></Button>
      </li>)}</ul>}
      <p role="status" className="text-sm">{message}</p>
      <dialog ref={dialog} aria-labelledby="revoke-title" aria-describedby="revoke-description" onCancel={(event) => { if (pending) event.preventDefault(); }} className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-[22px] border-[3px] border-line bg-card text-foreground p-6 shadow-print backdrop:bg-black/30 backdrop:backdrop-blur-sm">
        <h2 id="revoke-title" className="font-heading text-2xl font-extrabold leading-tight break-words">{t("disconnectTitle", { name: selected?.client.name || t("unknownAppLower") })}</h2>
        <p id="revoke-description" className="text-sm text-muted-foreground my-4">{t("revocationNote")}</p>
        {revokeError && <p role="alert" className="text-sm mb-4">{t("disconnectError")}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button autoFocus variant="outline" className="min-h-11" disabled={pending} onClick={() => dialog.current?.close()}>{tCommon("cancel")}</Button>
          <Button variant="destructive" className="min-h-11" disabled={pending} onClick={() => void revoke()}>{pending ? t("disconnecting") : t("disconnect")}</Button>
        </div>
      </dialog>
      </div>
    </section>
  );
}
