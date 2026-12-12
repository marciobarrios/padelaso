import { useTranslations } from "next-intl";
import { PLAYER_EMOJIS } from "@padelaso/domain/players";
import {
  chooseEmoji,
  chooseMascot,
  PLAYER_MASCOTS,
  type PlayerAvatarChoice,
} from "@padelaso/domain/mascots";
import { cn } from "@/lib/utils";

interface AvatarPickerProps {
  value: PlayerAvatarChoice;
  onChange: (avatar: PlayerAvatarChoice) => void;
}

const option = "size-10 rounded-lg flex items-center justify-center transition-colors";
const selected = "bg-primary/20 ring-2 ring-primary";

/** A player's avatar: one of the drawn characters, or an emoji. */
export function AvatarPicker({ value, onChange }: AvatarPickerProps) {
  const t = useTranslations("players");
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">{t("pickAvatar")}</p>
      <div role="radiogroup" aria-label={t("avatarCharacters")} className="space-y-1">
        <p className="text-xs font-medium text-muted-foreground">{t("avatarCharacters")}</p>
        <div className="grid grid-cols-8 gap-1">
          {PLAYER_MASCOTS.map((mascot) => {
            const checked = value.mascot === mascot.id;
            return (
              <button
                key={mascot.id}
                type="button"
                role="radio"
                aria-checked={checked}
                aria-label={t(`mascots.${mascot.id}`)}
                title={t(`mascots.${mascot.id}`)}
                onClick={() => onChange(chooseMascot(mascot))}
                className={cn(option, "overflow-hidden", checked ? selected : "hover:bg-muted")}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- 52 small static files */}
                <img
                  src={`/mascots/${mascot.id}.webp`}
                  alt=""
                  width={192}
                  height={192}
                  loading="lazy"
                  decoding="async"
                  draggable={false}
                  className="size-9 object-cover"
                />
              </button>
            );
          })}
        </div>
      </div>
      <div role="radiogroup" aria-label={t("avatarEmojis")} className="space-y-1">
        <p className="text-xs font-medium text-muted-foreground">{t("avatarEmojis")}</p>
        <div className="grid grid-cols-8 gap-1">
          {PLAYER_EMOJIS.map((emoji) => {
            const checked = !value.mascot && value.emoji === emoji;
            return (
              <button
                key={emoji}
                type="button"
                role="radio"
                aria-checked={checked}
                onClick={() => onChange(chooseEmoji(emoji))}
                className={cn(option, "text-xl", checked ? selected : "hover:bg-muted")}
              >
                {emoji}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
