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
import { Input } from "@/components/ui/input";
import { EmojiPicker } from "./emoji-picker";
import { updatePlayer } from "@/lib/supabase-mutations";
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
  const [name, setName] = useState(player.name);
  const [emoji, setEmoji] = useState(player.emoji);

  async function handleSave() {
    if (!name.trim()) return;
    await updatePlayer(player.id, {
      name: name.trim(),
      emoji,
    });
    invalidate(matchAll.players);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{t("edit.title")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <Input
            placeholder={t("namePlaceholder")}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleSave()}
            autoFocus
          />
          <EmojiPicker value={emoji} onChange={setEmoji} />
          <Button onClick={handleSave} disabled={!name.trim()} className="w-full">
            {t("edit.save")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
