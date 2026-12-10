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
import { Plus } from "lucide-react";
import { PlayerForm } from "./player-form";
import { useGroup } from "@/components/group/group-provider";
import { invalidate, keys } from "@/lib/supabase-hooks";

export function CreatePlayerDialog() {
  const t = useTranslations("players");
  const { activeGroup } = useGroup();

  const [open, setOpen] = useState(false);
  // A new form after each player, so the next one starts empty.
  const [formKey, setFormKey] = useState(0);
  // Closing mid-save would let a reopened form start a second save.
  const [saving, setSaving] = useState(false);

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && setOpen(next)}>
      <DialogTrigger render={<Button size="icon" variant="ghost" aria-label={t("create.title")} />}>
        <Plus className="size-5" aria-hidden="true" />
      </DialogTrigger>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{t("create.title")}</DialogTitle>
        </DialogHeader>
        {activeGroup && (
          <PlayerForm
            key={formKey}
            groupId={activeGroup.id}
            onBusyChange={setSaving}
            onSaved={() => {
              invalidate(keys.players(activeGroup.id));
              setFormKey((key) => key + 1);
              setOpen(false);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
