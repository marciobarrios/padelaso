"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Plus } from "lucide-react";
import { isDuplicatePlayerNameError } from "@padelaso/data/queries";
import { EmojiPicker } from "./emoji-picker";
import { createPlayer } from "@/lib/supabase-mutations";
import { useAuth } from "@/components/auth/auth-provider";
import { useGroup } from "@/components/group/group-provider";
import { invalidate, keys } from "@/lib/supabase-hooks";

export function CreatePlayerDialog() {
  const t = useTranslations("players");
  const failures = useTranslations("native.players");
  const { user } = useAuth();
  const { activeGroup } = useGroup();

  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("😎");
  // The name the database refused, so the message goes once the field changes.
  const [takenName, setTakenName] = useState<string | null>(null);

  async function handleCreate() {
    const submitted = name.trim();
    if (!submitted || !user || !activeGroup) return;
    try {
      await createPlayer(submitted, emoji, user.id, activeGroup.id);
    } catch (error) {
      // Another member saved a player with this name first (MAR-430).
      if (!isDuplicatePlayerNameError(error)) throw error;
      setTakenName(submitted);
      return;
    }
    invalidate(keys.players(activeGroup.id));
    setName("");
    setEmoji("😎");
    setOpen(false);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button size="icon" variant="ghost" aria-label={t("create.title")} />}>
        <Plus className="size-5" aria-hidden="true" />
      </DialogTrigger>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{t("create.title")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <Input
            placeholder={t("namePlaceholder")}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleCreate()}
            autoFocus
          />
          {takenName === name.trim() && (
            <p role="alert" className="text-sm text-destructive">
              {failures("duplicateName")}
            </p>
          )}
          <EmojiPicker value={emoji} onChange={setEmoji} />
          <Button onClick={handleCreate} disabled={!name.trim()} className="w-full">
            {t("create.submit")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
