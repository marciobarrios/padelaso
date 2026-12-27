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
import { MAX_RECORDED_SETS, MAX_SET_SCORE, matchSetsProblem } from "@padelaso/domain/matches";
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
  // The same set rules as recording a match on the phone, in the shared catalog.
  const rules = useTranslations("native.record");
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

  /**
   * Reads the match's score and version together, so an edit never names a
   * version newer than the score it started from. False when the read failed.
   */
  async function read() {
    try {
      const detail = await getMatchForEdit(match.groupId, match.id);
      if (detail.status === "rejected") {
        setProblem("missing");
        return false;
      }
      setSets(detail.match.sets);
      setVersion(detail.version);
      return true;
    } catch {
      setProblem("saveFailed");
      return false;
    }
  }

  useEffect(() => {
    // The dialog mounts afresh each time it opens, so this reads the match once per edit.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read() sets state only after its request
    void read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setsIssue = matchSetsProblem(sets);

  async function handleSave() {
    if (version === null || saving || setsIssue) return;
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
          // If that read fails, the old version stays and the next save is refused again.
          refresh();
          if (await read()) setProblem("stale");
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
          {/* Editable only once the versioned score has loaded, and not while it saves or reads again. */}
          {version !== null && (
            <fieldset disabled={saving} className="min-w-0">
              <ScoreInput
                sets={sets}
                onChange={(next) => {
                  setSets(next);
                  if (problem === "saveFailed") setProblem(null);
                }}
              />
            </fieldset>
          )}
          {problem && (
            <p role="alert" className="text-sm text-destructive">
              {t(`edit.${problem}`)}
            </p>
          )}
          {setsIssue && version !== null && (
            <p role="alert" className="text-sm text-destructive">
              {setsIssue.problem === "count"
                ? rules("setsCount", { sets: MAX_RECORDED_SETS })
                : rules(setsIssue.problem === "score" ? "setScore" : "setEmpty", {
                    number: setsIssue.set,
                    max: MAX_SET_SCORE,
                  })}
            </p>
          )}
          <Button
            onClick={handleSave}
            disabled={saving || version === null || setsIssue !== null}
            className="mt-2 w-full touch-manipulation"
          >
            {t("saveChanges")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
