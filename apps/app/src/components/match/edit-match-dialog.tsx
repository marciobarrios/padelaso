"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Match, MatchSet } from "@padelaso/domain/types";
import { ScoreInput } from "./score-input";
import { updateMatch } from "@/lib/supabase-mutations";
import { invalidate, keys } from "@/lib/supabase-hooks";
import { revalidateGroupData } from "@/lib/server-actions";

interface EditMatchDialogProps {
  match: Match;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function EditMatchDialog({
  match,
  open,
  onOpenChange,
}: EditMatchDialogProps) {
  const t = useTranslations("matches");
  const [sets, setSets] = useState<MatchSet[]>(match.sets);

  async function handleSave() {
    await updateMatch(match.id, { sets });
    const playerIds = [...match.team1, ...match.team2];
    invalidate(
      keys.match(match.id),
      keys.matches(match.groupId),
      ...playerIds.map(keys.playerMatches),
    );
    await revalidateGroupData();
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{t("edit.title")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <ScoreInput sets={sets} onChange={setSets} />
          <Button
            onClick={handleSave}
            disabled={sets.every(
              (s) => s.team1Score === 0 && s.team2Score === 0
            )}
            className="w-full touch-manipulation"
          >
            {t("saveChanges")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
