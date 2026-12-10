"use client";

import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PlayerForm } from "./player-form";
import { invalidate, matchAll } from "@/lib/supabase-hooks";
import { Player } from "@padelaso/domain/types";

interface EditPlayerDialogProps {
  player: Player;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function EditPlayerDialog({
  player,
  open,
  onOpenChange,
}: EditPlayerDialogProps) {
  const t = useTranslations("players");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{t("edit.title")}</DialogTitle>
        </DialogHeader>
        <PlayerForm
          groupId={player.groupId}
          player={player}
          onSaved={() => {
            invalidate(matchAll.players);
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
