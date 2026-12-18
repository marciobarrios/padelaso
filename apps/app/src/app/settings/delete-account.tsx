"use client";

import { useActionState, useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import posthog from "posthog-js";
import type { GroupSummary } from "@padelaso/data/queries";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { deleteMyAccount } from "./actions";

interface DeleteAccountProps {
  /** Groups nobody else belongs to: deleting the account deletes them. */
  groupsDeleted: GroupSummary[];
}

/** «Eliminar cuenta» (MAR-409): says what goes and what stays, then deletes. */
export function DeleteAccount({ groupsDeleted }: DeleteAccountProps) {
  const t = useTranslations("settings.deleteAccount");
  const tCommon = useTranslations("common");
  const dialog = useRef<HTMLDialogElement>(null);
  const { signOut } = useAuth();
  const [state, remove, pending] = useActionState(deleteMyAccount, "idle");
  const deleted = state === "deleted";

  const signedOut = useRef(false);

  // Signing out fires SIGNED_OUT, and the auth provider goes to the login page.
  useEffect(() => {
    if (!deleted || signedOut.current) return;
    signedOut.current = true;
    // Captured before signOut, which resets the PostHog identity.
    posthog.capture("account_deleted", { groups_deleted_count: groupsDeleted.length });
    void signOut();
  }, [deleted, signOut, groupsDeleted.length]);

  return (
    <section aria-labelledby="delete-account-title" className="space-y-3">
      <h2 id="delete-account-title" className="px-1 text-2xl">{t("title")}</h2>
      <div data-box className="space-y-4">
      <p className="text-sm text-muted-foreground">{t("intro")}</p>
      <Button variant="outline" className="min-h-11 text-destructive hover:text-destructive" onClick={() => dialog.current?.showModal()}>{t("open")}</Button>
      <dialog
        ref={dialog}
        aria-labelledby="delete-account-confirm-title"
        onCancel={(event) => { if (pending || deleted) event.preventDefault(); }}
        className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-[22px] border-[3px] border-line bg-card text-foreground p-6 shadow-print backdrop:bg-black/30 backdrop:backdrop-blur-sm"
      >
        <h2 id="delete-account-confirm-title" className="font-heading text-2xl font-extrabold leading-tight">{t("confirmTitle")}</h2>
        <div className="text-sm text-muted-foreground my-4 space-y-3">
          <p>{t("removed")}</p>
          <p>{t("kept")}</p>
          <p>{t("handover")}</p>
          {groupsDeleted.length > 0 && (
            <div className="space-y-2">
              <p className="font-bold text-foreground">{t("groupsDeleted", { count: groupsDeleted.length })}</p>
              <ul className="list-disc pl-5 text-foreground">
                {groupsDeleted.map((group) => <li key={group.id} className="break-words">{group.emoji} {group.name}</li>)}
              </ul>
            </div>
          )}
          <p className="font-bold text-foreground">{t("irreversible")}</p>
        </div>
        {state === "failed" && !pending && <p role="alert" className="text-sm mb-4">{t("failed")}</p>}
        {state === "groupsChanged" && !pending && <p role="alert" className="text-sm mb-4">{t("groupsChanged")}</p>}
        <form action={remove} className="flex flex-wrap justify-end gap-2">
          {groupsDeleted.map((group) => <input key={group.id} type="hidden" name="group" value={group.id} />)}
          <Button type="button" autoFocus variant="outline" className="min-h-11" disabled={pending || deleted} onClick={() => dialog.current?.close()}>{tCommon("cancel")}</Button>
          <Button type="submit" variant="destructive" className="min-h-11" disabled={pending || deleted}>{pending || deleted ? t("deleting") : t("confirm")}</Button>
        </form>
      </dialog>
      </div>
    </section>
  );
}
