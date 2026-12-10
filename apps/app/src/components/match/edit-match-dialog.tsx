"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Match, MatchSet } from "@padelaso/domain/types";
import type { UpdateMatchRequest } from "@padelaso/data/queries";
import { ScoreInput } from "./score-input";
import { getMatchForEdit, updateMatch } from "@/lib/supabase-mutations";
import { invalidate, keys } from "@/lib/supabase-hooks";
import { revalidateGroupData } from "@/lib/server-actions";

interface EditMatchDialogProps {
  match: Match;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type Problem = "stale" | "saveFailed" | "missing";

/**
 * Corrects the score through update_match with the version read when the
 * dialog opened, so an edit made meanwhile on another device is never
 * overwritten: it is refused, and the dialog shows the fresh score (MAR-451).
 */
export function EditMatchDialog({
  match,
  open,
  onOpenChange,
}: EditMatchDialogProps) {
  const t = useTranslations("matches");
  const [sets, setSets] = useState<MatchSet[]>(match.sets);
  const [version, setVersion] = useState<number | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [saving, setSaving] = useState(false);
  // One retry key per request, so a retry whose reply was lost replays instead of looking stale.
  const receipt = useRef<{ signature: string; key: string } | null>(null);

  const refresh = () => {
    const playerIds = [...match.team1, ...match.team2];
    invalidate(
      keys.match(match.id),
      keys.matches(match.groupId),
      ...playerIds.map(keys.playerMatches),
    );
  };

  /** Reads the match's current score and version; `fresh` replaces what was typed. */
  async function read(fresh: boolean) {
    try {
      const detail = await getMatchForEdit(match.groupId, match.id);
      if (detail.status === "rejected") {
        setProblem("missing");
        return;
      }
      if (fresh) setSets(detail.match.sets);
      setVersion(detail.version);
    } catch {
      setProblem("saveFailed");
    }
  }

  useEffect(() => {
    // The dialog mounts afresh each time it opens, so this reads the version once per edit.
    void read(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSave() {
    if (version === null || saving) return;
    const signature = JSON.stringify({ sets, version });
    if (receipt.current?.signature !== signature)
      receipt.current = { signature, key: crypto.randomUUID() };
    const request: UpdateMatchRequest = {
      groupId: match.groupId,
      matchId: match.id,
      expectedVersion: version,
      patch: { sets },
      idempotencyKey: receipt.current.key,
    };
    setSaving(true);
    setProblem(null);
    try {
      const result = await updateMatch(request);
      if (result.status === "rejected") {
        if (result.code === "STALE_VERSION") {
          // Someone changed it meanwhile: show what they saved, never write over it.
          await read(true);
          refresh();
          setProblem("stale");
        } else {
          setProblem(result.code === "MATCH_NOT_FOUND" ? "missing" : "saveFailed");
        }
        return;
      }
      refresh();
      await revalidateGroupData();
      onOpenChange(false);
    } catch {
      setProblem("saveFailed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{t("edit.title")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <ScoreInput
            sets={sets}
            onChange={(next) => {
              setSets(next);
              if (problem === "saveFailed") setProblem(null);
            }}
          />
          {problem && (
            <p role="alert" className="text-sm text-destructive">
              {t(`edit.${problem}`)}
            </p>
          )}
          <Button
            onClick={handleSave}
            disabled={
              saving ||
              version === null ||
              sets.every((s) => s.team1Score === 0 && s.team2Score === 0)
            }
            className="w-full touch-manipulation"
          >
            {t("saveChanges")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
