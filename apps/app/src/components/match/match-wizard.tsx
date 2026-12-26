"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import posthog from "posthog-js";
import { useFormatter, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Player, PlayerId, MatchSet, MatchEventType, GroupId, ScheduledMatch } from "@padelaso/domain/types";
import { PlayerAvatar } from "@/components/players/player-avatar";
import { NewPlayerField } from "./new-player-field";
import { TeamPicker } from "./team-picker";
import { PairingSuggestionCard, team1Percent, useEloLabel } from "./pairing-suggestion";
import { useGroupRatingsBefore } from "@/lib/db-hooks";
import { eloStakes } from "@padelaso/domain/elo-display";
import { suggestPairings } from "@padelaso/domain/pairings";
import { EloStakePills, EloStakesHint } from "@/components/elo/elo-stakes";
import { typedPlayer, type TypedPlayer } from "@padelaso/domain/players";
import { ScoreInput } from "./score-input";
import { EventGrid } from "@/components/events/event-grid";
import { PlayerEventPicker } from "@/components/events/player-event-picker";
import { recordMatch } from "@/lib/match-writes";
import { useAuth } from "@/components/auth/auth-provider";
import { cn, recordResultPath } from "@/lib/utils";
import { useViewerTimeZone } from "@/lib/viewer-clock";
import { matchDay } from "@/i18n/config";
import { DEFAULT_GROUP_TIMEZONE } from "@padelaso/domain/season-lifecycle";
import { teamTint } from "./team-colors";
import { Check, ChevronLeft, ChevronRight, Radio, Watch } from "lucide-react";
import { Scoreboard } from "@/components/match/match-card";
import { EventFeed } from "@/components/events/event-feed";
import { getEventConfig } from "@padelaso/domain/events";

const STEPS = [
  "players",
  "teams",
  "score",
  "events",
  "confirm",
] as const;

interface PendingEvent {
  type: MatchEventType;
  playerId: PlayerId;
}

/** What was entered, kept when saving fails so the wizard can come back with it. */
interface Draft {
  typed?: TypedPlayer[];
  selectedIds: PlayerId[];
  team1: PlayerId[];
  team2: PlayerId[];
  sets: MatchSet[];
  pendingEvents: PendingEvent[];
  scheduledMatchId?: string;
}
const DRAFT_KEY = "padelaso:unsaved-match";

interface MatchWizardProps {
  players: Player[];
  groupId?: GroupId;
  /** Whether the Elo help also explains season points. */
  seasonsEnabled?: boolean;
  /** The scheduled match to record (MAR-797): its players, date and court are filled in. */
  scheduled?: ScheduledMatch;
}

export function MatchWizard({ players: roster, groupId, seasonsEnabled = true, scheduled }: MatchWizardProps) {
  const router = useRouter();
  const { user } = useAuth();
  const t = useTranslations("matches");
  const record = useTranslations("native.record");
  const tCommon = useTranslations("common");
  const eloLabel = useEloLabel();

  // With exactly four signed up, only the teams and the score are left.
  const [signedUp] = useState(() => (scheduled?.players ?? []).filter((id) => roster.some((player) => player.id === id)));
  const [step, setStep] = useState(signedUp.length === 4 ? 1 : 0);

  // Step 1: Selected players, and those typed here, who join the group when the match is saved
  const [typed, setTyped] = useState<TypedPlayer[]>([]);
  const players: Player[] = [
    ...roster,
    // A save that failed after adding them leaves them in the group too.
    ...typed
      .filter(({ id }) => !roster.some((player) => player.id === id))
      .map((player) => ({ ...player, groupId: groupId ?? "", createdAt: "" })),
  ];
  const [selectedIds, setSelectedIds] = useState<PlayerId[]>(signedUp.slice(0, 4));

  // Step 2: Teams
  const [team1, setTeam1] = useState<PlayerId[]>(signedUp.length === 4 ? signedUp.slice(0, 2) : []);
  const [team2, setTeam2] = useState<PlayerId[]>(signedUp.length === 4 ? signedUp.slice(2) : []);

  // Step 3: Score
  const [sets, setSets] = useState<MatchSet[]>([
    { team1Score: 0, team2Score: 0 },
  ]);

  // Step 4: Events
  const [pendingEvents, setPendingEvents] = useState<PendingEvent[]>([]);
  // The confirm step's preview has the date the saved match will have.
  const [previewDate] = useState(() => (scheduled ? new Date(scheduled.startsAt) : new Date()));
  const scheduledMatchId = scheduled?.id;
  // A save that failed after the wizard closed brings its draft back, on the confirm step.
  useEffect(() => {
    const saved = sessionStorage.getItem(DRAFT_KEY);
    if (!saved) return;
    const draft = JSON.parse(saved) as Draft;
    // Another match's draft waits for its own form.
    if (draft.scheduledMatchId !== scheduledMatchId) return;
    sessionStorage.removeItem(DRAFT_KEY);
    // sessionStorage exists only after hydration, so the draft can't seed the first render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTyped(draft.typed ?? []);
    setSelectedIds(draft.selectedIds);
    setTeam1(draft.team1);
    setTeam2(draft.team2);
    setSets(draft.sets);
    setPendingEvents(draft.pendingEvents);
    setStep(4);
  }, [scheduledMatchId]);
  const [pickerEventType, setPickerEventType] =
    useState<MatchEventType | null>(null);

  const selectedPlayers = players.filter((p) => selectedIds.includes(p.id));

  // Balanced pair suggestion from the group's Elo (MAR-243). Advice only: the
  // teams change only when the user taps it. Read when the wizard opens and again
  // on the teams step, so a match recorded meanwhile counts (MAR-555). A scheduled
  // match counts from when it was played: later results don't change its stakes.
  const [openedAt, setOpenedAt] = useState(() => new Date().toISOString());
  const ratingsAt = scheduled?.startsAt ?? openedAt;
  const { ratings } = useGroupRatingsBefore(groupId, ratingsAt);
  const pairing = useMemo(
    () =>
      ratings && selectedIds.length === 4
        ? suggestPairings(selectedIds, ratings)
        : undefined,
    [ratings, selectedIds]
  );
  const currentPercent =
    pairing && team1.length === 2 && team2.length === 2 ? team1Percent(pairing.players, team1, team2) : undefined;
  // What each player's Elo gains or loses with these teams (MAR-555).
  const stakes = ratings && team1.length === 2 && team2.length === 2 ? eloStakes(ratings, team1, team2) : undefined;
  const eloSubtitles =
    pairing &&
    new Map(
      pairing.players.map((p) => {
        const stake = stakes?.get(p.playerId);
        return [p.playerId, <>{eloLabel(p)}{stake && <EloStakePills stake={stake} />}</>];
      })
    );
  const allMatchPlayers = [...team1, ...team2]
    .map((id) => players.find((p) => p.id === id))
    .filter(Boolean) as Player[];

  // Toggle player selection (Step 1)
  function togglePlayer(id: PlayerId) {
    // Nothing is saved for a typed player yet: taking them out forgets them.
    setTyped((prev) => prev.filter((player) => player.id !== id));
    // Events belong to the four players of the match.
    setPendingEvents((prev) => prev.filter((event) => event.playerId !== id));
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 4 ? [...prev, id] : prev
    );
  }

  function addTyped(name: string) {
    const player = typedPlayer(crypto.randomUUID(), name, players);
    setTyped((prev) => [...prev, player]);
    setSelectedIds((prev) => [...prev, player.id]);
  }

  // Move to teams step: auto-split 2+2
  function initTeams() {
    if (selectedIds.length === 4) {
      setTeam1([selectedIds[0], selectedIds[1]]);
      setTeam2([selectedIds[2], selectedIds[3]]);
    }
  }

  // Swap tapped player with the first player on the other team
  function toggleTeam(playerId: PlayerId) {
    if (team1.includes(playerId)) {
      const swapTarget = team2[0];
      setTeam1((prev) => prev.map((id) => (id === playerId ? swapTarget : id)));
      setTeam2((prev) => prev.map((id) => (id === swapTarget ? playerId : id)));
    } else {
      const swapTarget = team1[0];
      setTeam2((prev) => prev.map((id) => (id === playerId ? swapTarget : id)));
      setTeam1((prev) => prev.map((id) => (id === swapTarget ? playerId : id)));
    }
  }

  // Event selection
  function handleEventSelect(type: MatchEventType) {
    setPickerEventType(type);
  }

  function handlePlayerEventSelect(playerId: PlayerId) {
    setPendingEvents((prev) => [...prev, { type: pickerEventType!, playerId }]);
    setPickerEventType(null);
  }

  const eventCounts = new Map<MatchEventType, number>();
  for (const e of pendingEvents) {
    eventCounts.set(e.type, (eventCounts.get(e.type) ?? 0) + 1);
  }

  // The draft this form left behind. A save that fails at once leaves the form
  // open, so nothing reads that draft back: saving again has to forget it (MAR-638).
  const ownDraft = useRef<string>(null);

  // Save match: the match page opens at once with the new match, and the
  // insert follows. If it fails, the wizard comes back with what was entered.
  function save({ live = false }: { live?: boolean } = {}) {
    if (!user) return null;
    // Another form's draft stays: that match is still unsaved.
    if (ownDraft.current && sessionStorage.getItem(DRAFT_KEY) === ownDraft.current) {
      sessionStorage.removeItem(DRAFT_KEY);
    }
    const draft: Draft = { typed, selectedIds, team1, team2, sets, pendingEvents, scheduledMatchId };
    return recordMatch({
      userId: user.id,
      groupId,
      team1,
      team2,
      sets: live ? [{ team1Score: 0, team2Score: 0 }] : sets,
      events: pendingEvents,
      typed,
      live,
      scheduled,
      onError: (alreadyRecorded) => {
        // Saving again can't work: Home shows the result someone else recorded.
        if (alreadyRecorded) {
          router.push("/");
          return;
        }
        ownDraft.current = JSON.stringify(draft);
        sessionStorage.setItem(DRAFT_KEY, ownDraft.current);
        router.push(scheduled ? recordResultPath(scheduled.id) : "/matches/new");
      },
    });
  }

  function handleSave() {
    const matchId = save();
    if (!matchId) return;
    posthog.capture("match_recorded", {
      match_id: matchId,
      group_id: groupId,
      set_count: sets.length,
      event_count: pendingEvents.length,
    });
    router.replace(`/matches/${matchId}`);
  }

  // Create the match with an empty scoreboard. The "pinned" variant jumps
  // into the big-button scorer; the "watch" variant goes to the setup page
  // so the user can mint a token and copy the Shortcut URLs before the
  // first point. An existing Shortcut token is repointed at the new match.
  const canStartLive = team1.length === 2 && team2.length === 2;
  function startLiveMatch(destination: "pinned" | "watch") {
    if (!canStartLive) return;
    const matchId = save({ live: true });
    if (!matchId) return;
    posthog.capture("live_match_started", { match_id: matchId, group_id: groupId, destination });
    router.replace(
      destination === "pinned"
        ? `/matches/${matchId}/scorekeeper?pinned=1`
        : `/matches/${matchId}/scorekeeper`
    );
  }

  // Navigation
  function canAdvance(): boolean {
    switch (step) {
      case 0:
        return selectedIds.length === 4;
      case 1:
        return team1.length === 2 && team2.length === 2;
      case 2:
        return sets.some((s) => s.team1Score > 0 || s.team2Score > 0);
      case 3:
        return true; // Events are optional
      case 4:
        return true;
      default:
        return false;
    }
  }

  function goNext() {
    if (step === 0) {
      initTeams();
      setOpenedAt(new Date().toISOString());
    }
    if (step < STEPS.length - 1) setStep(step + 1);
  }

  function goBack() {
    if (step > 0) setStep(step - 1);
  }

  // Player map for confirm step
  const playerMap = new Map(players.map((p) => [p.id, p]));

  return (
    <div className="flex flex-col flex-1 max-w-lg mx-auto w-full">
      {/* Progress bar */}
      <div className="wizard-progress mx-4 flex gap-1.5 pb-5 pt-1">
        {STEPS.map((_, i) => (
          <div
            key={i}
            className={cn(
              "h-2.5 flex-1 rounded-full transition-colors",
              i <= step ? "bg-sun" : "bg-white/25"
            )}
          />
        ))}
      </div>

      <div className="px-4 pt-6 pb-1">
        <h2 className="text-[28px] font-extrabold font-heading">{record("progress", { current: step + 1, total: STEPS.length, step: t(`wizard.steps.${STEPS[step]}`) })}</h2>
        {scheduled && <ScheduledDetails match={scheduled} />}
      </div>

      {/* Content */}
      <div className="flex-1 px-4 py-4 overflow-y-auto">
        {/* Step 0: Select players */}
        {step === 0 && (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground mb-3">
              {t("wizard.pickPlayers", { selected: selectedIds.length })}
            </p>
            <div className="grid grid-cols-2 gap-2">
              {players.map((player) => {
                const selected = selectedIds.includes(player.id);
                return (
                  <button
                    key={player.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => togglePlayer(player.id)}
                    className={cn(
                      "flex items-center gap-2 min-h-17 p-2.5 rounded-xl border-2 border-line font-bold transition-colors",
                      selected
                        ? "bg-sun text-ink shadow-print"
                        : "bg-card hover:bg-muted"
                    )}
                  >
                    <PlayerAvatar emoji={player.emoji} size="md" />
                    <span className="font-medium text-sm truncate">
                      {player.name}
                    </span>
                    {selected && (
                      <Check className="size-4 text-ink ml-auto shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
            {groupId && selectedIds.length < 4 && (
              <NewPlayerField players={players} selectedIds={selectedIds} onPick={togglePlayer} onAdd={addTyped} />
            )}
            {typed.length > 0 && <p className="text-sm text-muted-foreground">{t("wizard.newPlayer.hint")}</p>}
          </div>
        )}

        {/* Step 1: Teams */}
        {step === 1 && (
          <div className="space-y-6">
            {pairing && (
              <PairingSuggestionCard
                suggestion={pairing}
                players={selectedPlayers}
                team1={team1}
                team2={team2}
                onUse={(suggested1, suggested2) => {
                  setTeam1(suggested1);
                  setTeam2(suggested2);
                }}
              />
            )}
            <TeamPicker
              players={selectedPlayers}
              team1={team1}
              team2={team2}
              onToggle={toggleTeam}
              subtitles={eloSubtitles}
              footer={
                currentPercent !== undefined && (
                  <div className="space-y-2">
                    <p className="text-sm text-center tabular-nums">
                      {t.rich("wizard.currentOdds", {
                        team1Percent: currentPercent,
                        team2Percent: 100 - currentPercent,
                        muted: (chunks) => <span className="text-muted-foreground">{chunks}</span>,
                        team1: (chunks) => <span className={cn("rounded-md px-1.5 py-0.5 font-bold box-decoration-clone", teamTint[1])}>{chunks}</span>,
                        team2: (chunks) => <span className={cn("rounded-md px-1.5 py-0.5 font-bold box-decoration-clone", teamTint[2])}>{chunks}</span>,
                        percent: (chunks) => <span className="font-medium">{chunks}</span>,
                      })}
                    </p>
                    {stakes && <EloStakesHint stakes={stakes} seasonsEnabled={seasonsEnabled} />}
                  </div>
                )
              }
            />
          </div>
        )}

        {/* Step 2: Score */}
        {step === 2 && (
          <div className="space-y-4">
            <div className="mb-4 flex items-center justify-center gap-4 text-base font-heading font-bold">
              <span className={cn("rounded-full px-3 py-1", teamTint[1])}>{t("team1")}</span>
              <span className="text-muted-foreground">{t("wizard.versus")}</span>
              <span className={cn("rounded-full px-3 py-1", teamTint[2])}>{t("team2")}</span>
            </div>
            <ScoreInput sets={sets} onChange={setSets} />
            {/* Apart from the score: these start live scoring instead of saving it. */}
            <div className="mt-6 space-y-2 border-t-2 border-dashed border-border pt-6">
              <Button
                variant="outline"
                className="w-full"
                onClick={() => startLiveMatch("pinned")}
                disabled={!canStartLive}
              >
                <Radio className="size-4 mr-2" />
                {t("wizard.startLive")}
              </Button>
              <p className="text-xs text-muted-foreground text-center">
                {t("wizard.startLiveHint")}
              </p>
              <Button
                variant="outline"
                className="mt-3 w-full"
                onClick={() => startLiveMatch("watch")}
                disabled={!canStartLive}
              >
                <Watch className="size-4 mr-2" />
                {t("wizard.setUpWatch")}
              </Button>
              <p className="text-xs text-muted-foreground text-center">
                {t("wizard.setUpWatchHint")}
              </p>
            </div>
          </div>
        )}

        {/* Step 3: Events */}
        {step === 3 && (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground text-center">
              {t("wizard.eventsOptional")}
            </p>
            <EventGrid counts={eventCounts} onSelect={handleEventSelect} />
            {pendingEvents.length > 0 && (
              <div className="space-y-1 mt-4">
                <p className="text-xs text-muted-foreground">
                  {t("wizard.eventsRecorded", { count: pendingEvents.length })}
                </p>
                <div className="flex flex-wrap gap-1">
                  {pendingEvents.map((e, i) => {
                    const config = getEventConfig(e.type);
                    const player = playerMap.get(e.playerId);
                    return (
                      <button
                        key={i}
                        type="button"
                        onClick={() =>
                          setPendingEvents((prev) =>
                            prev.filter((_, idx) => idx !== i)
                          )
                        }
                        className="flex items-center gap-1 px-2 py-1 rounded-full bg-muted text-xs hover:bg-destructive/20 transition-colors"
                        title={t("wizard.tapToRemove")}
                      >
                        <span>{config.emoji}</span>
                        <span>{player?.name}</span>
                        <span className="text-muted-foreground">×</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <PlayerEventPicker
              open={pickerEventType !== null}
              onClose={() => setPickerEventType(null)}
              eventType={pickerEventType}
              players={allMatchPlayers}
              onSelect={handlePlayerEventSelect}
            />
          </div>
        )}

        {/* Step 4: Confirm — the match as the home list will show it, and its events as on the match page */}
        {step === 4 && (
          <div className="space-y-6">
            <Scoreboard
              match={{
                id: "preview",
                date: previewDate,
                team1,
                team2,
                sets,
                groupId: groupId ?? "",
                createdBy: user?.id,
                createdAt: previewDate,
                courtNumber: scheduled?.courtNumber ?? undefined,
              }}
              playerMap={playerMap}
            />
            {pendingEvents.length > 0 && (
              <section className="space-y-3">
                <h3 className="px-1 text-lg font-heading font-bold">
                  {t("wizard.eventCount", { count: pendingEvents.length })}
                </h3>
                <EventFeed
                  // Newest first, like the match page; the id is the event's place in the list.
                  events={pendingEvents.map((e, i) => ({
                    id: String(i),
                    matchId: "preview",
                    playerId: e.playerId,
                    type: e.type,
                    createdAt: new Date(i),
                  }))}
                  playerMap={playerMap}
                  onRemove={(id) => setPendingEvents((prev) => prev.filter((_, idx) => idx !== Number(id)))}
                />
              </section>
            )}
          </div>
        )}
      </div>

      {/* Navigation */}
      <div className="sticky bottom-0 border-t-[3px] border-line bg-card p-4 pb-[max(1rem,env(safe-area-inset-bottom))] flex gap-3 [&>button]:min-w-0">
        {step === 0 ? (
          <Button variant="outline" onClick={() => router.back()} className="flex-1">
            {tCommon("cancel")}
          </Button>
        ) : (
          <Button variant="outline" onClick={goBack} className="flex-1">
            <ChevronLeft className="size-4 mr-1" />
            {t("wizard.back")}
          </Button>
        )}
        {step < STEPS.length - 1 ? (
          <Button
            onClick={goNext}
            disabled={!canAdvance()}
            className="flex-1"
          >
            {t("wizard.next")}
            <ChevronRight className="size-4 ml-1" />
          </Button>
        ) : (
          <Button onClick={handleSave} className="flex-1 whitespace-nowrap">
            {t("wizard.save")}
          </Button>
        )}
      </div>
    </div>
  );
}

/** When and where the match being recorded was scheduled. */
function ScheduledDetails({ match }: { match: ScheduledMatch }) {
  const card = useTranslations("matches.card");
  const format = useFormatter();
  const timeZone = useViewerTimeZone(DEFAULT_GROUP_TIMEZONE);
  const when = format.dateTime(new Date(match.startsAt), { ...matchDay, hour: "numeric", minute: "2-digit", timeZone });
  return (
    <p className="mt-1 text-sm break-words text-pretty text-muted-foreground first-letter:uppercase">
      {[when, match.place, match.courtNumber && card("court", { number: match.courtNumber })].filter(Boolean).join(" · ")}
    </p>
  );
}
