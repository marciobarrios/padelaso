"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import posthog from "posthog-js";
import { Check, ChevronDown, Plus, Settings, UserPlus } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CreatorPlayerStep } from "./creator-player-step";
import { useGroup } from "./group-provider";
import { useAuth } from "@/components/auth/auth-provider";
import { invalidate, keys } from "@/lib/supabase-hooks";
import { inviteCodeFailure } from "@padelaso/domain/invites";
import { createGroup, joinGroupByCode } from "@/lib/supabase-mutations";
import { cn, whoAreYouPath } from "@/lib/utils";
import { DEFAULT_GROUP_EMOJI, GROUP_EMOJIS, isSampleGroup } from "@padelaso/domain/groups";
import { newGroupCreation, type GroupCreation } from "@padelaso/data/queries";


export function GroupSwitcher({ home = false }: { home?: boolean }) {
  const t = useTranslations("groups");
  const who = useTranslations("join.who");
  const tInvites = useTranslations("invites");
  const { groups, activeGroup, setActiveGroup, setActiveGroupId } = useGroup();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"list" | "create" | "who" | "join">("list");
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState<string>(DEFAULT_GROUP_EMOJI);
  const [joinCode, setJoinCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Kept across failed tries, so a retry after a lost reply finds its group.
  const creation = useRef<GroupCreation | null>(null);
  // Set synchronously, so a second Enter before the re-render can't create again.
  const creating = useRef(false);
  const { user } = useAuth();

  const router = useRouter();

  function resetAndClose() {
    setMode("list");
    setName("");
    setEmoji(DEFAULT_GROUP_EMOJI);
    setJoinCode("");
    setError(null);
    setOpen(false);
    creation.current = null;
  }

  async function handleCreate(player?: { name: string; emoji: string }) {
    if (!name.trim() || !user || creating.current) return;
    creating.current = true;
    setSaving(true);
    setError(null);
    try {
      creation.current ??= newGroupCreation();
      const group = await createGroup(name.trim(), emoji, creation.current, player);
      posthog.capture("group_created", { group_id: group.id, source: "group_switcher" });
      if (player) posthog.capture("player_claimed", { group_id: group.id, method: "created_own" });
      invalidate(keys.groups());
      setActiveGroup(group);
      resetAndClose();
      router.push(`/groups/${group.id}/invite`);
    } catch {
      setError(t("createError"));
    } finally {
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
      posthog.capture("group_joined", { group_id: group.id, source: "group_switcher", method: "invite_code" });
      invalidate(keys.groups());
      setActiveGroup(group);
      resetAndClose();
      router.push(whoAreYouPath(group.id));
    } catch (e) {
      setError(inviteCodeFailure(e) === "too-many-attempts" ? tInvites("tooManyAttempts") : t("joinError"));
    } finally {
      setSaving(false);
    }
  }

  if (!activeGroup) return null;
  // The sample isn't one of the person's groups: only its name, on Inicio.
  if (isSampleGroup(activeGroup.id)) {
    return home ? (
      <span className="flex items-center gap-1.5">
        <span aria-hidden="true" className="shrink-0 text-[0.85em] leading-none tracking-normal">{activeGroup.emoji}</span>
        <span className="truncate">{activeGroup.name}</span>
      </span>
    ) : null;
  }

  return (
    <Drawer open={open} onOpenChange={(o) => { setOpen(o); if (!o) setMode("list"); }}>
      <DrawerTrigger asChild>
        <button className={home
          ? "flex w-full items-center gap-1.5 text-left"
          : "group-pill flex min-w-0 items-center gap-1 rounded-full bg-white/20 px-3 py-2 text-sm font-extrabold hover:bg-white/30"}>
          {home && (
            <span aria-hidden="true" className="shrink-0 text-[0.85em] leading-none tracking-normal">
              {activeGroup.emoji}
            </span>
          )}
          <span className="truncate">{activeGroup.name}</span>
          {home ? (
            <span className="group-switch ml-auto grid shrink-0 place-items-center rounded-full border-[2.5px] border-white/60 transition-colors hover:bg-white/15">
              <ChevronDown className="size-5" strokeWidth={2.75} />
            </span>
          ) : (
            <ChevronDown className="size-4 shrink-0" />
          )}
        </button>
      </DrawerTrigger>
      <DrawerContent aria-describedby={undefined}>
        <DrawerHeader>
          <DrawerTitle>
            {mode === "list" && t("yourGroups")}
            {mode === "create" && t("createGroup")}
            {mode === "who" && who("title")}
            {mode === "join" && t("joinGroup")}
          </DrawerTitle>
        </DrawerHeader>

        <div className="px-1 pb-6 space-y-3 overflow-y-auto">
          {mode === "list" && (
            <>
              {groups.map((group) => (
                <DrawerClose key={group.id} asChild>
                  <button
                    onClick={() => {
                      setActiveGroupId(group.id);
                      // Refresh the server-rendered empty Stats page and Wrapped banner too.
                      router.refresh();
                    }}
                    className={cn(
                      "w-full flex items-center gap-3 p-3 rounded-[13px] border-2 transition-all",
                      group.id === activeGroup.id
                        ? "border-primary bg-primary/10"
                        : "border-border hover:bg-muted/50"
                    )}
                  >
                    <span aria-hidden="true" className="shrink-0 text-xl leading-none">{group.emoji}</span>
                    <span className="flex-1 text-left font-medium truncate">
                      {group.name}
                    </span>
                    {group.id === activeGroup.id && (
                      <Check className="size-4 text-primary shrink-0" />
                    )}
                  </button>
                </DrawerClose>
              ))}

              <div className="flex gap-2 pt-2">
                <Button
                  variant="outline"
                  className="flex-1 rounded-[13px]"
                  onClick={() => setMode("create")}
                >
                  <Plus className="size-4 mr-1" />
                  {t("createGroup")}
                </Button>
                <Button
                  variant="outline"
                  className="flex-1 rounded-[13px]"
                  onClick={() => setMode("join")}
                >
                  <UserPlus className="size-4 mr-1" />
                  {t("join")}
                </Button>
              </div>

              <Button
                variant="outline"
                className="w-full rounded-[13px]"
                onClick={() => {
                  resetAndClose();
                  router.push(`/groups/${activeGroup.id}`);
                }}
              >
                <Settings className="size-4 mr-1" />
                {t("settings")}
              </Button>
            </>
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
                <div className="grid grid-cols-8 gap-1">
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
                <Button variant="outline" onClick={() => { setMode("list"); setError(null); }} className="flex-1">
                  {t("back")}
                </Button>
                <Button onClick={() => setMode("who")} disabled={!name.trim()} className="flex-1">
                  {t("next")}
                </Button>
              </div>
            </div>
          )}

          {mode === "who" && (
            <>
              <p className="text-sm text-muted-foreground">{who("createIntro")}</p>
              <CreatorPlayerStep
                saving={saving}
                error={error}
                onBack={() => { setMode("create"); setError(null); }}
                onCreate={handleCreate}
              />
            </>
          )}

          {mode === "join" && (
            <div className="space-y-4">
              <div>
                <p className="text-sm text-muted-foreground mb-2">
                  {t("enterCodeLength")}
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
                <Button variant="outline" onClick={() => { setMode("list"); setError(null); }} className="flex-1">
                  {t("back")}
                </Button>
                <Button onClick={handleJoin} disabled={joinCode.length < 6 || saving} className="flex-1">
                  {saving ? t("joining") : t("join")}
                </Button>
              </div>
            </div>
          )}
        </div>
      </DrawerContent>
    </Drawer>
  );
}
