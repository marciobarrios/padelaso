"use client";

import { useTranslations } from "next-intl";
import { MatchSet } from "@padelaso/domain/types";
import { MAX_SET_SCORE } from "@padelaso/domain/matches";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { teamTint } from "./team-colors";
import { Minus, Plus, Trash2 } from "lucide-react";

interface ScoreInputProps {
  sets: MatchSet[];
  onChange: (sets: MatchSet[]) => void;
}

export function ScoreInput({ sets, onChange }: ScoreInputProps) {
  const t = useTranslations("matches");
  function updateSet(index: number, field: keyof MatchSet, delta: number) {
    const updated = [...sets];
    const val = updated[index][field] + delta;
    if (val < 0) return;
    updated[index] = { ...updated[index], [field]: val };
    onChange(updated);
  }

  function addSet() {
    onChange([...sets, { team1Score: 0, team2Score: 0 }]);
  }

  function removeSet(index: number) {
    if (sets.length <= 1) return;
    onChange(sets.filter((_, i) => i !== index));
  }

  return (
    <div className="space-y-6">
      {sets.map((set, i) => (
        <div key={i} className="space-y-2">
          {/* The set's name centred over its score; the remove button keeps to the right. */}
          <div className="relative flex min-h-9 items-center justify-center">
            <span className="text-base font-bold text-muted-foreground">
              {t("set", { number: i + 1 })}
            </span>
            {sets.length > 1 && (
              <Button
                variant="ghost"
                size="icon"
                className="absolute right-0 size-9 touch-manipulation"
                onClick={() => removeSet(i)}
                aria-label={t("removeSet", { set: i + 1 })}
              >
                <Trash2 className="size-3.5" />
              </Button>
            )}
          </div>
          <div className="flex items-center justify-center gap-3">
            {/* Team 1 score */}
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="icon"
                className="size-11 rounded-full touch-manipulation"
                onClick={() => updateSet(i, "team1Score", -1)}
                aria-label={t("removeGame", { team: 1, set: i + 1 })}
                disabled={set.team1Score <= 0}
              >
                <Minus className="size-4" />
              </Button>
              <span className={cn("grid h-10 w-9 place-items-center rounded-[10px] border-2 border-line text-2xl font-heading font-bold tabular-nums", teamTint[1])}>
                {set.team1Score}
              </span>
              <Button
                variant="outline"
                size="icon"
                className="size-11 rounded-full touch-manipulation"
                onClick={() => updateSet(i, "team1Score", 1)}
                aria-label={t("addGame", { team: 1, set: i + 1 })}
                disabled={set.team1Score >= MAX_SET_SCORE}
              >
                <Plus className="size-4" />
              </Button>
            </div>

            <span className="text-lg text-muted-foreground font-heading">-</span>

            {/* Team 2 score */}
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="icon"
                className="size-11 rounded-full touch-manipulation"
                onClick={() => updateSet(i, "team2Score", -1)}
                aria-label={t("removeGame", { team: 2, set: i + 1 })}
                disabled={set.team2Score <= 0}
              >
                <Minus className="size-4" />
              </Button>
              <span className={cn("grid h-10 w-9 place-items-center rounded-[10px] border-2 border-line text-2xl font-heading font-bold tabular-nums", teamTint[2])}>
                {set.team2Score}
              </span>
              <Button
                variant="outline"
                size="icon"
                className="size-11 rounded-full touch-manipulation"
                onClick={() => updateSet(i, "team2Score", 1)}
                aria-label={t("addGame", { team: 2, set: i + 1 })}
                disabled={set.team2Score >= MAX_SET_SCORE}
              >
                <Plus className="size-4" />
              </Button>
            </div>
          </div>
        </div>
      ))}

      {sets.length < 5 && (
        <Button
          variant="outline"
          className="w-full touch-manipulation"
          onClick={addSet}
        >
          {t("addSet")}
        </Button>
      )}
    </div>
  );
}
