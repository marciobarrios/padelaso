"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import type { Group } from "@padelaso/domain/types";
import { DEFAULT_GROUP_TIMEZONE } from "@padelaso/domain/season-lifecycle";
import { Card, CardContent } from "@/components/ui/card";
import { invalidate, keys, matchAll } from "@/lib/db-hooks";
import { setSeasonsEnabled } from "@/lib/supabase-mutations";
import { timeZoneLabel } from "@padelaso/domain/season-copy";
import { useMessage } from "@/i18n/message";
import { noteSeasonsOff } from "@/lib/season-notices";
import { cn } from "@/lib/utils";

const ConfirmDialog = dynamic(() =>
  import("@/components/confirm-dialog").then((m) => ({ default: m.ConfirmDialog }))
);

/**
 * «Temporadas trimestrales» (MAR-236 §5). Admins switch it; everyone else
 * sees the state. Turning it off asks first; turning it on doesn't.
 */
export function SeasonsSetting({ group, isAdmin, userId }: { group: Group; isAdmin: boolean; userId?: string }) {
  const t = useTranslations("seasons.setting");
  const seasons = useTranslations("seasons");
  const m = useMessage();
  const [pending, setPending] = useState<boolean | null>(null);
  const [error, setError] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmMounted, setConfirmMounted] = useState(false);
  const enabled = pending ?? group.seasonsEnabled !== false;
  // Whoever sees seasons off here gets the «vuelven a estar activas» notice when they come back on.
  useEffect(() => {
    if (userId && group.seasonsEnabled === false) noteSeasonsOff(userId, group.id);
  }, [userId, group.id, group.seasonsEnabled]);

  async function save(next: boolean) {
    setPending(next);
    setError(false);
    try {
      await setSeasonsEnabled(group.id, next);
      await invalidate(keys.groups(), matchAll.competition);
    } catch {
      setError(true);
    } finally {
      setPending(null);
    }
  }

  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p id="seasons-setting-label" className="text-sm font-medium">{t("title")}</p>
            <p id="seasons-setting-description" className="text-xs text-muted-foreground">
              {seasons("settingDescription")}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-labelledby="seasons-setting-label"
            aria-describedby="seasons-setting-description"
            disabled={!isAdmin || pending !== null}
            onClick={() => {
              if (enabled) {
                setConfirmMounted(true);
                setConfirmOpen(true);
              } else {
                void save(true);
              }
            }}
            className={cn(
              "relative mt-0.5 inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60",
              enabled ? "bg-primary" : "bg-muted",
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "inline-block size-5 rounded-full bg-background shadow transition-transform",
                enabled ? "translate-x-6" : "translate-x-1",
              )}
            />
          </button>
        </div>
        {!enabled && <p className="text-xs text-muted-foreground">{seasons("disabledNotice")}</p>}
        {!isAdmin && (
          <p className="text-xs text-muted-foreground">{t("adminsOnly")}</p>
        )}
        {error && (
          <p role="alert" className="text-xs text-destructive">{t("saveError")}</p>
        )}
        <p className="border-t border-border pt-3 text-xs text-muted-foreground">
          {t("timeZone", { zone: m(timeZoneLabel(group.timezone ?? DEFAULT_GROUP_TIMEZONE)) })}
        </p>
      </CardContent>
      {confirmMounted && (
        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          title={seasons("disableTitle")}
          description={seasons("disableDescription")}
          confirmLabel={t("disable")}
          onConfirm={() => void save(false)}
        />
      )}
    </Card>
  );
}
