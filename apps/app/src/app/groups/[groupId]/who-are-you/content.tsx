"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import posthog from "posthog-js";
import { useTranslations } from "next-intl";
import { UserPlus } from "lucide-react";
import { isDuplicatePlayerNameError, type LinkPlayerResult } from "@padelaso/data/queries";
import { useAuth } from "@/components/auth/auth-provider";
import { Ball } from "@/components/layout/ball";
import { LoadingFallback } from "@/components/layout/loading-fallback";
import { EmojiPicker } from "@/components/players/emoji-picker";
import { PlayerAvatar } from "@/components/players/player-avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { invalidate, keys, matchAll, usePlayers } from "@/lib/db-hooks";
import { setSignUp } from "@/lib/match-writes";
import { claimPlayer, createOwnPlayer } from "@/lib/supabase-mutations";

/**
 * «¿Quién eres?»: a new member picks the player the organiser already made
 * for them, or creates one, so their matches and stats count as theirs.
 * Members with a linked player in the group skip straight to the app.
 * `scheduledMatchId`: they came to sign up for that match, so picking does it,
 * and so does already having a player.
 */
export function WhoAreYouContent({ groupId, scheduledMatchId }: { groupId: string; scheduledMatchId?: string }) {
  const t = useTranslations("join.who");
  const playerCopy = useTranslations("players");
  const router = useRouter();
  const { user } = useAuth();
  const { players, loaded } = usePlayers(groupId);
  const [mode, setMode] = useState<"pick" | "create">("pick");
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("😎");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The name the database refused, so the message goes once the field changes.
  const [takenName, setTakenName] = useState<string | null>(null);

  const ownPlayerId = user ? players.find((p) => p.userId === user.id)?.id : undefined;
  const free = players.filter((p) => !p.userId);

  // Once: after picking, the players read again show the link too.
  const signedUp = useRef(false);
  const signUp = useCallback((playerId: string | undefined) => {
    if (!scheduledMatchId || !playerId || signedUp.current) return;
    signedUp.current = true;
    void setSignUp({ scheduledMatchId, groupId, playerId, signedUp: true });
  }, [scheduledMatchId, groupId]);

  useEffect(() => {
    if (!loaded || !ownPlayerId) return;
    signUp(ownPlayerId);
    router.replace("/");
  }, [loaded, ownPlayerId, signUp, router]);

  function openCreate() {
    setName((current) => current || String(user?.user_metadata?.full_name ?? ""));
    setError(null);
    setMode("create");
  }

  async function finish(result: LinkPlayerResult, method: "claimed_existing" | "created_own", takenName?: string) {
    if (result.status === "taken") {
      await invalidate(keys.players(groupId));
      setError(t("taken", { name: takenName ?? "" }));
      setBusy(null);
      return;
    }
    signUp(result.playerId);
    posthog.capture("player_claimed", { group_id: groupId, method });
    // Linked now, or already had a player here: either way this step is done.
    invalidate(matchAll.players);
    router.replace("/");
  }

  async function pick(playerId: string, playerName: string) {
    if (!user || busy) return;
    setBusy(playerId);
    setError(null);
    try {
      await finish(await claimPlayer(playerId, user.id), "claimed_existing", playerName);
    } catch {
      setError(t("failed"));
      setBusy(null);
    }
  }

  async function create() {
    const submitted = name.trim();
    if (!user || busy || !submitted) return;
    setBusy("create");
    setError(null);
    setTakenName(null);
    try {
      await finish(await createOwnPlayer(submitted, emoji, user.id, groupId), "created_own");
    } catch (cause) {
      if (isDuplicatePlayerNameError(cause)) setTakenName(submitted);
      else setError(t("failed"));
      setBusy(null);
    }
  }

  if (!user || !loaded || ownPlayerId) return <LoadingFallback />;

  return (
    <main className="min-h-dvh flex flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm space-y-6">
        <div className="text-center space-y-2">
          <Ball />
          <h1 className="text-4xl font-extrabold font-heading">{t("title")}</h1>
          <p className="text-sm text-muted-foreground text-pretty">
            {mode === "create" ? t("createIntro") : scheduledMatchId ? t("signUpIntro") : t("intro")}
          </p>
        </div>

        {mode === "pick" && (
          <div className="space-y-3">
            {free.length > 0 ? (
              <ul className="rounded-xl border-[3px] border-line bg-card shadow-print divide-y divide-border overflow-hidden">
                {free.map((player) => (
                  <li key={player.id}>
                    <button
                      type="button"
                      onClick={() => pick(player.id, player.name)}
                      disabled={!!busy}
                      aria-busy={busy === player.id}
                      className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-muted/50 active:bg-muted transition-colors disabled:opacity-60"
                    >
                      <PlayerAvatar emoji={player.emoji} name={player.name} />
                      <span className="font-medium flex-1 break-words">{player.name}</span>
                      {busy === player.id && (
                        <span className="text-xs text-muted-foreground">{t("linking")}</span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-center text-sm text-muted-foreground">{t("noneFree")}</p>
            )}
            <Button variant="outline" size="lg" className="w-full" onClick={openCreate} disabled={!!busy}>
              <UserPlus className="size-4 mr-2" />
              {t("notListed")}
            </Button>
          </div>
        )}

        {mode === "create" && (
          <div className="space-y-4">
            <Input
              placeholder={t("namePlaceholder")}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && create()}
              autoFocus
            />
            <EmojiPicker value={emoji} onChange={setEmoji} />
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" onClick={() => { setMode("pick"); setError(null); }} disabled={!!busy}>
                {t("back")}
              </Button>
              <Button className="flex-1" onClick={create} disabled={!name.trim() || !!busy} aria-busy={busy === "create"}>
                {busy === "create" ? t("creating") : t("create")}
              </Button>
            </div>
          </div>
        )}

        {(error || (mode === "create" && takenName === name.trim())) && (
          <p role="alert" className="text-sm text-center text-destructive">
            {error ?? playerCopy("duplicateName")}
          </p>
        )}

        <div className="text-center">
          <button
            type="button"
            onClick={() => router.replace("/")}
            disabled={!!busy}
            className="text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            {t("later")}
          </button>
        </div>
      </div>
    </main>
  );
}
