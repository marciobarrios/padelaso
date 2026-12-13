"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Shuffle } from "lucide-react";
import { PLAYER_EMOJIS } from "@padelaso/domain/players";
import { PlayerAvatar } from "./player-avatar";

/**
 * A new seed for a generated avatar. Random, so DiceBear only ever sees an
 * opaque value, never a name or an account.
 */
export const newPlayerAvatarSeed = () => crypto.randomUUID();

/** A player's avatar: an emoji, or the DiceBear avatar of `avatarSeed` when it has one. */
export interface AvatarChoice {
  emoji: string;
  avatarSeed: string | null;
}

interface AvatarPickerProps {
  value: AvatarChoice;
  onChange: (value: AvatarChoice) => void;
}

const tile = (selected: boolean) =>
  `size-10 text-xl rounded-lg flex items-center justify-center transition-colors ${
    selected ? "bg-primary/20 ring-2 ring-primary" : "hover:bg-muted"
  }`;

/**
 * The generated avatar first, with a button for another face, then the
 * emojis. Picking an emoji keeps the last face, so going back to it shows
 * the same one.
 */
export function AvatarPicker({ value, onChange }: AvatarPickerProps) {
  const t = useTranslations("players");
  const [seed, setSeed] = useState(() => value.avatarSeed ?? newPlayerAvatarSeed());
  const generated = value.avatarSeed !== null;

  function shuffle() {
    const next = newPlayerAvatarSeed();
    setSeed(next);
    onChange({ emoji: value.emoji, avatarSeed: next });
  }

  return (
    <div>
      <p className="text-sm text-muted-foreground mb-2">{t("pickAvatar")}</p>
      <div className="flex items-center gap-2 mb-2">
        <button
          type="button"
          onClick={() => onChange({ emoji: value.emoji, avatarSeed: seed })}
          aria-label={t("generatedAvatar")}
          aria-pressed={generated}
          className={`size-14 rounded-full flex items-center justify-center transition-colors ${
            generated ? "ring-2 ring-primary" : "opacity-70 hover:opacity-100"
          }`}
        >
          <PlayerAvatar emoji={value.emoji} avatarSeed={seed} size="lg" />
        </button>
        <button
          type="button"
          onClick={shuffle}
          className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
        >
          <Shuffle className="size-4" aria-hidden="true" />
          {t("shuffleAvatar")}
        </button>
      </div>
      <div className="grid grid-cols-8 gap-1">
        {PLAYER_EMOJIS.map((e) => (
          <button
            key={e}
            type="button"
            onClick={() => onChange({ emoji: e, avatarSeed: null })}
            aria-pressed={!generated && value.emoji === e}
            className={tile(!generated && value.emoji === e)}
          >
            {e}
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        <a href="https://www.dicebear.com/styles/fun-emoji/" target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">
          {t("avatarCredit")}
        </a>
      </p>
    </div>
  );
}
