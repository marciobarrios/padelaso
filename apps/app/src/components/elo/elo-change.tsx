import { eloChangeLabel, formatEloChange } from "@padelaso/domain/elo-display";
import { useMessage } from "@/i18n/message";
import { cn } from "@/lib/utils";

/** Signed «Variación de Elo» with a spelled-out label for screen readers. */
export function EloChange({ change, pill = false, className }: { change: number; pill?: boolean; className?: string }) {
  const m = useMessage();
  return (
    <span
      role="img"
      aria-label={m(eloChangeLabel(change))}
      className={cn(
        "tabular-nums",
        pill
          ? cn(
              "inline-block rounded-full px-2 py-0.5 font-mono text-xs font-semibold text-ink",
              change > 0 ? "bg-[#c9f5e2]" : change < 0 ? "bg-[#ffd0e6]" : "bg-muted text-muted-foreground",
            )
          : change > 0 ? "text-primary" : "text-muted-foreground",
        className,
      )}
    >
      {formatEloChange(change)}
    </span>
  );
}
