"use client";

import { useActionState, useRef } from "react";
import { useTranslations } from "next-intl";
import type { GroupSummary } from "@padelaso/data/queries";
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
  const [state, remove, pending] = useActionState(deleteMyAccount, null);

  return (
    <section aria-labelledby="delete-account-title" className="space-y-4">
      <div className="space-y-2">
        <h2 id="delete-account-title" className="text-xl font-bold font-heading">{t("title")}</h2>
        <p className="text-sm text-muted-foreground">{t("intro")}</p>
      </div>
      <Button variant="destructive" className="min-h-11" onClick={() => dialog.current?.showModal()}>{t("open")}</Button>
      <dialog
        ref={dialog}
        aria-labelledby="delete-account-confirm-title"
        onCancel={(event) => { if (pending) event.preventDefault(); }}
        className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-xl border border-border bg-background text-foreground p-5 backdrop:bg-black/50"
      >
        <h2 id="delete-account-confirm-title" className="text-lg font-bold">{t("confirmTitle")}</h2>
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
        <form action={remove} className="flex flex-wrap justify-end gap-2">
          <Button type="button" autoFocus variant="outline" className="min-h-11" disabled={pending} onClick={() => dialog.current?.close()}>{tCommon("cancel")}</Button>
          <Button type="submit" variant="destructive" className="min-h-11" disabled={pending}>{pending ? t("deleting") : t("confirm")}</Button>
        </form>
      </dialog>
    </section>
  );
}
