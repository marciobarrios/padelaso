"use client";

import { Ball } from "@/components/layout/ball";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import posthog from "posthog-js";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Eye, Plus, UserPlus, LogOut } from "lucide-react";
import { useTranslations } from "next-intl";
import { useAuth } from "@/components/auth/auth-provider";
import { CreatorPlayerStep } from "@/components/group/creator-player-step";
import { useGroup } from "@/components/group/group-provider";
import { LoadingFallback } from "@/components/layout/loading-fallback";
import { invalidate, keys } from "@/lib/supabase-hooks";
import { inviteCodeFailure } from "@padelaso/domain/invites";
import { createGroup, joinGroupByCode } from "@/lib/supabase-mutations";
import { cn, whoAreYouPath } from "@/lib/utils";
import { DEFAULT_GROUP_EMOJI, GROUP_EMOJIS } from "@padelaso/domain/groups";
import { newGroupCreation, type GroupCreation } from "@padelaso/data/queries";


// Invite links (/groups/onboarding?code=X, the old format) are redirected to
// /join/X by page.tsx before this renders; «Unirse con código» is for typed codes.
/** `create`: straight to creating a group, also for someone who has one (from the sample group). */
export function GroupOnboardingContent({ create = false }: { create?: boolean }) {
  const t = useTranslations("groups");
  const who = useTranslations("join.who");
  const tInvites = useTranslations("invites");
  const tAuth = useTranslations("auth");
  const router = useRouter();
  const { user, loading, signOut } = useAuth();
  const { groups, loading: groupLoading, setActiveGroup } = useGroup();

  const [mode, setMode] = useState<"choice" | "create" | "who" | "join">(create ? "create" : "choice");
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState<string>(DEFAULT_GROUP_EMOJI);
  const [joinCode, setJoinCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Set once this page creates or joins a group and navigates on its own.
  const leaving = useRef(false);
  // Kept across failed tries, so a retry after a lost reply finds its group.
  const creation = useRef<GroupCreation | null>(null);
  // Set synchronously, so a second Enter before the re-render can't create again.
  const creating = useRef(false);

  useEffect(() => {
    if (loading) return;
    if (!user) {
      const current = window.location.pathname + window.location.search;
      router.replace(`/login?redirectTo=${encodeURIComponent(current)}`);
      return;
    }
    // Only for people who arrive with a group; a group made or joined here navigates itself.
    if (!groupLoading && groups.length > 0 && !create && !leaving.current) {
      router.replace("/");
    }
  }, [loading, groupLoading, user, groups.length, create, router]);

  async function handleCreate(player?: { name: string; emoji: string }) {
    if (!name.trim() || !user || creating.current) return;
    creating.current = true;
    setSaving(true);
    setError(null);
    try {
      creation.current ??= newGroupCreation();
      const group = await createGroup(name.trim(), emoji, creation.current, player);
      posthog.capture("group_created", { group_id: group.id, source: "onboarding" });
      if (player) posthog.capture("player_claimed", { group_id: group.id, method: "created_own" });
      invalidate(keys.groups());
      leaving.current = true;
      setActiveGroup(group);
      router.replace(`/groups/${group.id}/invite`);
    } catch {
      setError(t("createError"));
      setSaving(false);
      creating.current = false;
    }
  }

  async function handleJoin() {
    if (!joinCode.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const group = await joinGroupByCode(joinCode);
      posthog.capture("group_joined", { group_id: group.id, source: "onboarding", method: "invite_code" });
      leaving.current = true;
      invalidate(keys.groups());
      setActiveGroup(group);
      router.replace(whoAreYouPath(group.id));
    } catch (e) {
      setError(inviteCodeFailure(e) === "too-many-attempts" ? tInvites("tooManyAttempts") : t("joinError"));
      setSaving(false);
    }
  }

  if (loading || !user || groupLoading || (groups.length > 0 && !create)) {
    return <LoadingFallback />;
  }

  return (
    <div className="min-h-dvh flex flex-col items-center justify-center px-4 py-8 bg-court">
      <div className="w-full max-w-sm space-y-6 rounded-[24px] border-[3px] border-line bg-card p-5 shadow-print">
        <div className="text-center space-y-2">
          <Ball size={84} />
          <h1 className="text-2xl font-bold font-heading">{mode === "who" ? who("title") : t("onboarding.welcome")}</h1>
          <p className="text-sm text-muted-foreground">
            {mode === "who" ? who("createIntro") : t("onboarding.intro")}
          </p>
        </div>

        {mode === "choice" && (
          <div className="space-y-3">
            <Button
              size="lg"
              className="w-full h-14 text-lg"
              onClick={() => setMode("create")}
            >
              <Plus className="size-5 mr-2" />
              {t("createGroup")}
            </Button>
            <Button
              size="lg"
              variant="outline"
              className="w-full h-14 text-lg"
              onClick={() => setMode("join")}
            >
              <UserPlus className="size-5 mr-2" />
              {t("onboarding.joinWithCode")}
            </Button>
            <a href="/sample" className={cn(buttonVariants({ size: "lg", variant: "outline" }), "w-full h-14 text-lg")}>
              <Eye className="size-5 mr-2" aria-hidden="true" />
              {t("sample.explore")}
            </a>
          </div>
        )}

        {mode === "create" && (
          <div className="space-y-4">
            <Input
              placeholder={t("namePlaceholder")}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && name.trim() && setMode("who")}
              autoFocus
            />
            <div>
              <p className="text-sm text-muted-foreground mb-2">{t("icon")}</p>
              <div className="grid grid-cols-6 gap-1">
                {GROUP_EMOJIS.map((e) => (
                  <button
                    key={e}
                    type="button"
                    onClick={() => setEmoji(e)}
                    className={cn(
                      "size-10 text-xl rounded-lg flex items-center justify-center transition-colors",
                      emoji === e
                        ? "bg-primary/20 ring-2 ring-primary"
                        : "hover:bg-muted"
                    )}
                  >
                    {e}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => { setMode("choice"); setError(null); }} className="flex-1">
                {t("back")}
              </Button>
              <Button onClick={() => setMode("who")} disabled={!name.trim()} className="flex-1">
                {t("next")}
              </Button>
            </div>
          </div>
        )}

        {mode === "who" && (
          <CreatorPlayerStep
            saving={saving}
            error={error}
            onBack={() => { setMode("create"); setError(null); }}
            onCreate={handleCreate}
          />
        )}

        {mode === "join" && (
          <div className="space-y-4">
            <div>
              <p className="text-sm text-muted-foreground mb-2">
                {t("enterCode")}
              </p>
              <Input
                placeholder={t("codePlaceholder")}
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase().slice(0, 6))}
                onKeyDown={(e) => e.key === "Enter" && handleJoin()}
                className="text-center text-lg tracking-widest font-mono"
                maxLength={6}
                autoFocus
              />
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => { setMode("choice"); setError(null); }} className="flex-1">
                {t("back")}
              </Button>
              <Button onClick={handleJoin} disabled={joinCode.length < 6 || saving} className="flex-1">
                {saving ? t("joining") : t("join")}
              </Button>
            </div>
          </div>
        )}

        <div className="flex flex-col items-center gap-3 pt-4">
          <button
            onClick={async () => { await signOut(); router.replace("/login"); }}
            className="flex items-center justify-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            <LogOut className="size-3.5" />
            {tAuth("signOut")}
          </button>
        </div>
      </div>
    </div>
  );
}
