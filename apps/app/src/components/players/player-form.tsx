"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { PlayerSaveFailure } from "@padelaso/data/queries";
import { DEFAULT_PLAYER_EMOJI, PLAYER_NAME_MAX_LENGTH } from "@padelaso/domain/players";
import type { Player } from "@padelaso/domain/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/components/auth/auth-provider";
import { savePlayer } from "@/lib/supabase-mutations";
import { AvatarPicker, newPlayerAvatarSeed, type AvatarChoice } from "./avatar-picker";

interface PlayerFormProps {
  groupId: string;
  /** The player being edited; none to add one. */
  player?: Player;
  onSaved: () => void;
  /** While a save runs, so the dialog stays open until it settles. */
  onBusyChange: (busy: boolean) => void;
}

/** The «Nuevo jugador» and «Editar jugador» form, with the phone's name rules and messages (MAR-415). */
export function PlayerForm({ groupId, player, onSaved, onBusyChange }: PlayerFormProps) {
  const t = useTranslations("players");
  const { user } = useAuth();
  const [name, setName] = useState(player?.name ?? "");
  // A new player starts with a generated avatar; one being edited keeps its own.
  const [avatar, setAvatar] = useState<AvatarChoice>(() => ({
    emoji: player?.emoji ?? DEFAULT_PLAYER_EMOJI,
    avatarSeed: player ? (player.avatarSeed ?? null) : newPlayerAvatarSeed(),
  }));
  // One save at a time, so a late answer can't show a message for a name no longer in the field.
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<PlayerSaveFailure | null>(null);

  async function handleSubmit() {
    if (busy || !user) return;
    setBusy(true);
    onBusyChange(true);
    setError(null);
    const failure = await savePlayer({ groupId, userId: user.id, player, name, ...avatar });
    setBusy(false);
    onBusyChange(false);
    if (failure) setError(failure);
    else onSaved();
  }

  return (
    <div className="space-y-4">
      <Input
        placeholder={t("namePlaceholder")}
        value={name}
        onChange={(e) => {
          setName(e.target.value);
          setError(null);
        }}
        onKeyDown={(e) => e.key === "Enter" && handleSubmit()}
        readOnly={busy}
        aria-invalid={error !== null}
        autoFocus
      />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {t(error, { max: PLAYER_NAME_MAX_LENGTH })}
        </p>
      )}
      <AvatarPicker value={avatar} onChange={setAvatar} />
      <Button onClick={handleSubmit} disabled={busy} className="w-full">
        {player ? t("edit.save") : t("create.submit")}
      </Button>
    </div>
  );
}
