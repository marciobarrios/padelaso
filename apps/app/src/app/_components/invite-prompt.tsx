"use client";

import { useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { X } from "lucide-react";
import type { Group } from "@padelaso/domain/types";
import { InviteActions } from "@/components/group/invite-actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useGroupMembers } from "@/lib/db-hooks";

const storageKey = (groupId: string) => `padelaso:invite-prompt-dismissed:${groupId}`;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function isDismissed(groupId: string): boolean {
  try {
    return localStorage.getItem(storageKey(groupId)) === "1";
  } catch {
    return false;
  }
}

function dismiss(groupId: string) {
  try {
    localStorage.setItem(storageKey(groupId), "1");
  } catch {
    // Without storage it hides until the next visit only.
  }
  listeners.forEach((listener) => listener());
}

/** Shown on Home while nobody else has joined the group, until dismissed. */
export function InvitePrompt({ group }: { group: Group }) {
  const t = useTranslations("groups.invite");
  // Hidden on the server and until storage says otherwise, so it never flashes.
  const dismissed = useSyncExternalStore(subscribe, () => isDismissed(group.id), () => true);
  // Once dismissed, Home no longer asks for the members.
  const members = useGroupMembers(dismissed ? undefined : group.id);

  if (dismissed || members.length !== 1) return null;

  return (
    <Card className="mb-6">
      <CardContent className="p-4 space-y-3">
        <div className="flex items-start gap-2">
          <div className="flex-1 space-y-1">
            <h2 className="font-heading font-bold">{t("title")}</h2>
            <p className="text-sm text-muted-foreground">{t("prompt")}</p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="-mt-1 -mr-1 size-11 shrink-0"
            aria-label={t("dismiss")}
            onClick={() => dismiss(group.id)}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
        <InviteActions group={group} compact />
      </CardContent>
    </Card>
  );
}
