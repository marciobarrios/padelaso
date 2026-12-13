"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { UserPlus } from "lucide-react";
import { isDuplicatePlayerNameError, type LinkPlayerResult } from "@padelaso/data/queries";
import { DEFAULT_PLAYER_EMOJI } from "@padelaso/domain/players";
import { useAuth } from "@/components/auth/auth-provider";
import { useGroup } from "@/components/group/group-provider";
import { LoadingFallback } from "@/components/layout/loading-fallback";
import { AvatarPicker, newPlayerAvatarSeed, type AvatarChoice } from "@/components/players/avatar-picker";
import { PlayerAvatar } from "@/components/players/player-avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { invalidate, keys, matchAll, usePlayers } from "@/lib/db-hooks";
import { claimPlayer, createOwnPlayer } from "@/lib/supabase-mutations";

/**
 * «¿Quién eres?»: a new member picks the player the organiser already made
 * for them, or creates one, so their matches and stats count as theirs.
 * Members with a linked player in the group skip straight to the app.
 */
export function WhoAreYouContent({ groupId }: { groupId: string }) {
  const t = useTranslations("join.who");
  const playerCopy = useTranslations("players");
  const router = useRouter();
  const { user } = useAuth();
  const { groups } = useGroup();
  const { players, loaded } = usePlayers(groupId);
  const [mode, setMode] = useState<"pick" | "create">("pick");
  const [name, setName] = useState("");
  const [avatar, setAvatar] = useState<AvatarChoice>(() => ({
    emoji: DEFAULT_PLAYER_EMOJI,
    avatarSeed: newPlayerAvatarSeed(),
  }));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The name the database refused, so the message goes once the field changes.
  const [takenName, setTakenName] = useState<string | null>(null);

  const group = groups.find((g) => g.id === groupId);
  const alreadyLinked = !!user && players.some((p) => p.userId === user.id);
  const free = players.filter((p) => !p.userId);

  useEffect(() => {
    if (loaded && alreadyLinked) router.replace("/");
  }, [loaded, alreadyLinked, router]);

  function openCreate() {
    setName((current) => current || String(user?.user_metadata?.full_name ?? ""));
    setError(null);
    setMode("create");
  }

  async function finish(result: LinkPlayerResult, takenName?: string) {
    if (result.status === "taken") {
      await invalidate(keys.players(groupId));
      setError(t("taken", { name: takenName ?? "" }));
      setBusy(null);
      return;
    }
    // Linked now, or already had a player here: either way this step is done.
    invalidate(matchAll.players);
    router.replace("/");
  }

  async function pick(playerId: string, playerName: string) {
    if (!user || busy) return;
    setBusy(playerId);
    setError(null);
    try {
      await finish(await claimPlayer(playerId, user.id), playerName);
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
      await finish(await createOwnPlayer({ name: submitted, ...avatar }, user.id, groupId));
    } catch (cause) {
      if (isDuplicatePlayerNameError(cause)) setTakenName(submitted);
      else setError(t("failed"));
      setBusy(null);
    }
  }

  if (!user || !loaded || alreadyLinked) return <LoadingFallback />;

  return (
    <main className="min-h-dvh flex flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm space-y-6">
        <div className="text-center space-y-2">
          {group && (
            <p className="text-5xl leading-none mb-4" aria-hidden="true">
              {group.emoji}
            </p>
          )}
          <h1 className="text-3xl font-bold font-heading">{t("title")}</h1>
          <p className="text-sm text-muted-foreground text-pretty">
            {mode === "pick" ? t("intro") : t("createIntro")}
          </p>
        </div>

        {mode === "pick" && (
          <div className="space-y-3">
            {free.length > 0 ? (
              <ul className="rounded-xl border border-border divide-y divide-border overflow-hidden">
                {free.map((player) => (
                  <li key={player.id}>
                    <button
                      type="button"
                      onClick={() => pick(player.id, player.name)}
                      disabled={!!busy}
                      aria-busy={busy === player.id}
                      className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-muted/50 active:bg-muted transition-colors disabled:opacity-60"
                    >
                      <PlayerAvatar emoji={player.emoji} avatarSeed={player.avatarSeed} name={player.name} />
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
            <AvatarPicker value={avatar} onChange={setAvatar} />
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
