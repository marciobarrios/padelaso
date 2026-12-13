import { playerAvatarUrl } from "@padelaso/domain/players";
import { cn } from "@/lib/utils";

interface PlayerAvatarProps {
  emoji: string;
  /** The generated DiceBear avatar's seed; without one the emoji shows. */
  avatarSeed?: string | null;
  name?: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const sizeClasses = {
  sm: "size-8 text-base",
  md: "size-10 text-xl",
  lg: "size-14 text-3xl",
};

export function PlayerAvatar({
  emoji,
  avatarSeed,
  name,
  size = "md",
  className,
}: PlayerAvatarProps) {
  return (
    <div
      className={cn(
        "flex items-center justify-center rounded-full bg-muted shrink-0 overflow-hidden",
        sizeClasses[size],
        className
      )}
      title={name}
    >
      {avatarSeed ? (
        // An SVG from DiceBear: next/image would only pass it through.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={playerAvatarUrl(avatarSeed)}
          alt=""
          loading="lazy"
          decoding="async"
          className="size-full"
        />
      ) : (
        emoji
      )}
    </div>
  );
}
