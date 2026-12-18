"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { DEFAULT_PLAYER_EMOJI, PLAYER_NAME_MAX_LENGTH, playerNameProblem } from "@padelaso/domain/players";
import { useAuth } from "@/components/auth/auth-provider";
import { EmojiPicker } from "@/components/players/emoji-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface CreatorPlayerStepProps {
  /** While the group is being created. */
  saving: boolean;
  /** Why the group wasn't created. */
  error: string | null;
  onBack: () => void;
  /** Creates the group, with the creator's player unless they leave it for later. */
  onCreate: (player?: { name: string; emoji: string }) => void;
}

/**
 * «¿Quién eres?» for whoever creates a group (MAR-541): the last step before it
 * is made, so the group and its creator's player are created together.
 */
export function CreatorPlayerStep({ saving, error, onBack, onCreate }: CreatorPlayerStepProps) {
  const t = useTranslations("groups");
  const who = useTranslations("join.who");
  const players = useTranslations("players");
  const { user } = useAuth();
  const [name, setName] = useState(String(user?.user_metadata?.full_name ?? ""));
  const [emoji, setEmoji] = useState<string>(DEFAULT_PLAYER_EMOJI);
  // A new group has no other players, so the name can't be taken.
  const problem = playerNameProblem(name, []);
  const message = problem === "tooLong" ? players("nameTooLong", { max: PLAYER_NAME_MAX_LENGTH }) : error;

  function submit() {
    if (!problem) onCreate({ name, emoji });
  }

  return (
    <div className="space-y-4">
      <Input
        placeholder={who("namePlaceholder")}
        value={name}
        onChange={(e) => setName(e.target.value)}
        // Not a repeat: Enter held down on the group's name must not skip this step.
        onKeyDown={(e) => e.key === "Enter" && !e.repeat && submit()}
        readOnly={saving}
        aria-invalid={problem === "tooLong"}
        autoFocus
      />
      <EmojiPicker value={emoji} onChange={setEmoji} />
      {message && <p role="alert" className="text-sm text-destructive">{message}</p>}
      <div className="flex gap-2">
        <Button variant="outline" onClick={onBack} disabled={saving} className="flex-1">
          {t("back")}
        </Button>
        <Button onClick={submit} disabled={!!problem || saving} className="flex-1">
          {saving ? t("creating") : t("createGroup")}
        </Button>
      </div>
      <div className="text-center">
        <button
          type="button"
          onClick={() => onCreate()}
          disabled={saving}
          className="min-h-11 text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          {t("addMeLater")}
        </button>
      </div>
    </div>
  );
}
