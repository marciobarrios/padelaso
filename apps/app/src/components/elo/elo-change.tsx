import { eloChangeLabel, formatEloChange } from "@padelaso/domain/elo-display";
import { useMessage } from "@/i18n/message";
import { cn } from "@/lib/utils";

/** Signed «Variación de Elo» with a spelled-out label for screen readers. */
export function EloChange({ change, className }: { change: number; className?: string }) {
  const m = useMessage();
  return (
    <span
      role="img"
      aria-label={m(eloChangeLabel(change))}
      className={cn(
        "tabular-nums",
        change > 0 ? "text-primary" : "text-muted-foreground",
        className,
      )}
    >
      {formatEloChange(change)}
    </span>
  );
}
