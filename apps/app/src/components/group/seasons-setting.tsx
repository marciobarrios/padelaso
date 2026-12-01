"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import type { Group } from "@padelaso/domain/types";
import { DEFAULT_GROUP_TIMEZONE } from "@padelaso/domain/season-lifecycle";
import { Card, CardContent } from "@/components/ui/card";
import { invalidate, keys, matchAll } from "@/lib/db-hooks";
import { setSeasonsEnabled } from "@/lib/supabase-mutations";
import { SEASON_COPY, timeZoneLabel } from "@padelaso/domain/season-copy";
import { cn } from "@/lib/utils";

const ConfirmDialog = dynamic(() =>
  import("@/components/confirm-dialog").then((m) => ({ default: m.ConfirmDialog }))
);

/**
 * «Temporadas trimestrales» (MAR-236 §5). Admins switch it; everyone else
 * sees the state. Turning it off asks first; turning it on doesn't.
 */
export function SeasonsSetting({ group, isAdmin }: { group: Group; isAdmin: boolean }) {
  const [pending, setPending] = useState<boolean | null>(null);
  const [error, setError] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmMounted, setConfirmMounted] = useState(false);
  const enabled = pending ?? group.seasonsEnabled !== false;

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
            <p id="seasons-setting-label" className="text-sm font-medium">Temporadas trimestrales</p>
            <p id="seasons-setting-description" className="text-xs text-muted-foreground">
              {SEASON_COPY.settingDescription}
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
        {!enabled && <p className="text-xs text-muted-foreground">{SEASON_COPY.disabledNotice}</p>}
        {!isAdmin && (
          <p className="text-xs text-muted-foreground">Solo los administradores del grupo pueden cambiarlo.</p>
        )}
        {error && (
          <p role="alert" className="text-xs text-destructive">No se pudo guardar el cambio. Inténtalo de nuevo.</p>
        )}
        <p className="border-t border-border pt-3 text-xs text-muted-foreground">
          Zona horaria: {timeZoneLabel(group.timezone ?? DEFAULT_GROUP_TIMEZONE)} · las temporadas cambian a
          medianoche de esta zona
        </p>
      </CardContent>
      {confirmMounted && (
        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          title={SEASON_COPY.disableTitle}
          description={SEASON_COPY.disableDescription}
          confirmLabel="Desactivar"
          onConfirm={() => void save(false)}
        />
      )}
    </Card>
  );
}
