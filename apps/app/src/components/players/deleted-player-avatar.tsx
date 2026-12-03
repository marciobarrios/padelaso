import { UserRoundX } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

const sizes = {
  sm: "size-8",
  md: "size-10",
} as const;

export function DeletedPlayerAvatar({ size = "sm" }: { size?: keyof typeof sizes }) {
  const t = useTranslations();
  return (
    <span
      role="img"
      aria-label={t("common.deletedPlayer")}
      title={t("common.deletedPlayer")}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground",
        sizes[size],
      )}
    >
      <UserRoundX className="size-1/2" aria-hidden="true" />
    </span>
  );
}
