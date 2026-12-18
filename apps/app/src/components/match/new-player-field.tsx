"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { PLAYER_NAME_MAX_LENGTH, playerWithName } from "@padelaso/domain/players";
import type { PlayerId } from "@padelaso/domain/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * Types a player the group doesn't have yet into the match (MAR-547). A name
 * the group already has, in any spelling, offers that player instead.
 */
export function NewPlayerField({
  players,
  selectedIds,
  onPick,
  onAdd,
}: {
  players: readonly { id: PlayerId; name: string }[];
  selectedIds: readonly PlayerId[];
  onPick: (id: PlayerId) => void;
  onAdd: (name: string) => void;
}) {
  const t = useTranslations("matches.wizard.newPlayer");
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const existing = playerWithName(name, players);
  const picked = !!existing && selectedIds.includes(existing.id);

  return (
    <form
      className="space-y-2 pt-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim() || picked) return;
        if (existing) onPick(existing.id);
        else onAdd(name);
        setName("");
        // Ready for the next name, also after a tap on the button.
        input.current?.focus();
      }}
    >
      <label htmlFor="new-player-name" className="block text-sm font-medium">
        {t("label")}
      </label>
      <div className="flex gap-2">
        <Input
          ref={input}
          id="new-player-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={PLAYER_NAME_MAX_LENGTH}
          autoCapitalize="words"
          autoComplete="off"
          enterKeyHint="done"
        />
        <Button type="submit" variant="outline" disabled={!name.trim() || picked} className="h-12 max-w-1/2 shrink-0">
          <span className="truncate">{existing && !picked ? t("pick", { name: existing.name }) : t("add")}</span>
        </Button>
      </div>
      <p aria-live="polite" className="text-sm text-muted-foreground empty:hidden">
        {existing && t(picked ? "picked" : "exists", { name: existing.name })}
      </p>
    </form>
  );
}
