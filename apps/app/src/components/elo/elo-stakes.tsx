import { eloStakeLabel, eloStakesHint, formatEloChange, type EloStake } from "@padelaso/domain/elo-display";
import type { PlayerId } from "@padelaso/domain/types";
import { useMessage } from "@/i18n/message";
import { EloHelp } from "./elo-help";

/** «+11 / −22»: what a player's Elo gains if their team wins and drops if it loses (MAR-555). */
export function EloStakePills({ stake }: { stake: EloStake }) {
  const m = useMessage();
  return (
    <span role="img" aria-label={m(eloStakeLabel(stake))} className="mt-1 flex flex-wrap items-center gap-1 font-mono text-xs font-semibold tabular-nums">
      <span className="rounded-full bg-[#c9f5e2] px-1.5 py-0.5 text-ink">{formatEloChange(stake.win)}</span>
      <span className="whitespace-nowrap">
        <span className="mr-1 text-muted-foreground">/</span>
        <span className="rounded-full bg-[#ffd0e6] px-1.5 py-0.5 text-ink">{formatEloChange(stake.loss)}</span>
      </span>
    </span>
  );
}

/** What the stakes mean, with the Elo help that explains why some are bigger. */
export function EloStakesHint({ stakes, seasonsEnabled }: { stakes: ReadonlyMap<PlayerId, EloStake>; seasonsEnabled: boolean }) {
  const m = useMessage();
  return (
    <div className="flex items-center gap-1">
      <p className="flex-1 text-xs text-muted-foreground">{m(eloStakesHint(stakes))}</p>
      <EloHelp seasonsEnabled={seasonsEnabled} />
    </div>
  );
}
