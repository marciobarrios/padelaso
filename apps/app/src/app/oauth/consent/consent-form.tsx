"use client";

import { useFormStatus } from "react-dom";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { decideAuthorization } from "./actions";

function DecisionButtons({ canApprove }: { canApprove: boolean }) {
  const { pending } = useFormStatus();
  const t = useTranslations();
  return (
    <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
      <Button type="submit" name="decision" value="deny" variant="outline" size="lg" disabled={pending}>
        {canApprove ? t("common.cancel") : t("oauth.back")}
      </Button>
      {canApprove && (
        <Button type="submit" name="decision" value="approve" size="lg" disabled={pending}>
          {pending ? t("oauth.connecting") : t("oauth.permit")}
        </Button>
      )}
    </div>
  );
}

/** Deny is always offered so the client learns the outcome instead of waiting. */
export function ConsentForm({ authorizationId, canApprove }: { authorizationId: string; canApprove: boolean }) {
  return (
    <form action={decideAuthorization}>
      <input type="hidden" name="authorization_id" value={authorizationId} />
      <DecisionButtons canApprove={canApprove} />
    </form>
  );
}
