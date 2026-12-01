import { eloChangeLabel, formatEloChange } from "@padelaso/domain/elo-display";
import { cn } from "@/lib/utils";

/** Signed «Variación de Elo» with a spelled-out label for screen readers. */
export function EloChange({ change, className }: { change: number; className?: string }) {
  return (
    <span
      role="img"
      aria-label={eloChangeLabel(change)}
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
