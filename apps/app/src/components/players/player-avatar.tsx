import { cn } from "@/lib/utils";

interface PlayerAvatarProps {
  emoji: string;
  name?: string;
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
}

const sizeClasses = {
  xs: "size-6 text-xs",
  sm: "size-8 text-base",
  md: "size-10 text-xl",
  lg: "size-14 text-3xl",
};

export function PlayerAvatar({
  emoji,
  name,
  size = "md",
  className,
}: PlayerAvatarProps) {
  // A span, so the avatar can sit inside a sentence (the event feed's <p>).
  return (
    <span
      className={cn(
        "flex items-center justify-center rounded-full border-2 border-card shrink-0 text-ink",
        ["bg-[#c9f5e2]", "bg-[#ffd0e6]", "bg-[#ffe14d]", "bg-[#c9b6ff]", "bg-[#b9c8ff]", "bg-[#ffbc83]"][
          (emoji.codePointAt(0) ?? 0) % 6
        ],
        sizeClasses[size],
        className
      )}
      title={name}
    >
      {emoji}
    </span>
  );
}
