import { playerMascot } from "@padelaso/domain/mascots";
import { cn } from "@/lib/utils";

interface PlayerAvatarProps {
  emoji: string;
  /** The drawn character worn instead of the emoji; an unknown id shows the emoji. */
  mascot?: string | null;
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
  mascot,
  name,
  size = "md",
  className,
}: PlayerAvatarProps) {
  const character = playerMascot(mascot);
  return (
    <div
      className={cn(
        "flex items-center justify-center rounded-full bg-muted shrink-0 overflow-hidden",
        sizeClasses[size],
        className
      )}
      title={name}
    >
      {character ? (
        // A 192 px file shown at 32–56 px; next/image would only add a request per size.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`/mascots/${character.id}.webp`}
          alt=""
          width={192}
          height={192}
          decoding="async"
          draggable={false}
          className="size-full scale-110 object-cover"
        />
      ) : (
        emoji
      )}
    </div>
  );
}
