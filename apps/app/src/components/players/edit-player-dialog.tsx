"use client";

import { useState } from "react";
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
  // Closing mid-save would let a reopened form start a second save.
  const [saving, setSaving] = useState(false);

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{t("edit.title")}</DialogTitle>
        </DialogHeader>
        <PlayerForm
          groupId={player.groupId}
          player={player}
          onBusyChange={setSaving}
          onSaved={() => {
            invalidate(matchAll.players);
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
