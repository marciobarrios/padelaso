"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { invitePath, memberCountLabel } from "@padelaso/domain/invites";
import type { GroupInvitePreview } from "@padelaso/data/queries";
import { Button, buttonVariants } from "@/components/ui/button";
import { useAuth } from "@/components/auth/auth-provider";
import { useGroup } from "@/components/group/group-provider";
import { invalidate, keys } from "@/lib/db-hooks";
import { joinGroupByCode } from "@/lib/supabase-mutations";
import { cn } from "@/lib/utils";

/**
 * Remembers, in this tab only, that the visitor tapped «Unirme» before being
 * sent to sign in. Back from Google, the page joins without a second tap. A
 * crafted link can't set it, so opening a link never joins anyone by itself.
 */
const JOIN_INTENT_KEY = "padelaso:join-intent";

function rememberJoinIntent(code: string) {
  try {
    sessionStorage.setItem(JOIN_INTENT_KEY, code);
  } catch {
    // Without storage the visitor taps «Unirme» once more after signing in.
  }
}

function takeJoinIntent(code: string): boolean {
  try {
    const stored = sessionStorage.getItem(JOIN_INTENT_KEY);
    sessionStorage.removeItem(JOIN_INTENT_KEY);
    return stored === code;
  } catch {
    return false;
  }
}

type Status = "idle" | "joining" | "signing-in" | "opening";

interface InviteContentProps {
  code: string;
  preview: GroupInvitePreview;
  signedIn: boolean;
  /** Set when the signed-in visitor already belongs to this group. */
  memberGroupId: string | null;
}

export function InviteContent({ code, preview, signedIn, memberGroupId }: InviteContentProps) {
  const router = useRouter();
  const { signInWithGoogle } = useAuth();
  const { setActiveGroup, setActiveGroupId } = useGroup();
  const [status, setStatus] = useState<Status>(memberGroupId ? "opening" : "idle");
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  async function join() {
    setStatus("joining");
    setError(null);
    try {
      const group = await joinGroupByCode(code);
      invalidate(keys.groups());
      setActiveGroup(group);
      router.replace("/");
    } catch (e) {
      const notFound = (e as { code?: string } | null)?.code === "P0002";
      setError(
        notFound
          ? "Esta invitación ya no es válida. Pide un enlace nuevo a quien te invitó."
          : "No pudimos unirte al grupo. Comprueba tu conexión e inténtalo de nuevo.",
      );
      setStatus("idle");
    }
  }

  useEffect(() => {
    if (started.current) return;
    if (memberGroupId) {
      started.current = true;
      takeJoinIntent(code);
      setActiveGroupId(memberGroupId);
      router.replace("/");
    } else if (signedIn && takeJoinIntent(code)) {
      started.current = true;
      void join();
    }
    // Runs once per page load; join() and the router are stable enough here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleJoin() {
    if (signedIn) {
      await join();
      return;
    }
    setStatus("signing-in");
    rememberJoinIntent(code);
    try {
      await signInWithGoogle(invitePath(code));
    } catch {
      setError("No pudimos abrir el inicio de sesión. Inténtalo de nuevo.");
      setStatus("idle");
    }
  }

  const busy = status !== "idle";
  const label = {
    idle: "Unirme al grupo",
    joining: "Uniéndote…",
    "signing-in": "Abriendo Google…",
    opening: "Abriendo el grupo…",
  }[status];

  return (
    <main className="min-h-dvh flex flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm space-y-8 text-center">
        <div className="space-y-2">
          <p className="text-7xl leading-none mb-6" aria-hidden="true">
            {preview.emoji}
          </p>
          <p className="text-sm text-muted-foreground">
            {memberGroupId ? "Ya formas parte de" : "Te han invitado a"}
          </p>
          <h1 className="text-3xl font-bold font-heading text-balance break-words">
            {preview.name}
          </h1>
          <p className="text-sm text-muted-foreground">
            {memberCountLabel(preview.memberCount)} en Padelaso
          </p>
        </div>

        <div className="space-y-3">
          <Button
            size="lg"
            className="w-full h-14 text-lg"
            onClick={handleJoin}
            disabled={busy}
            aria-busy={busy}
          >
            {label}
          </Button>
          {!signedIn && !memberGroupId && (
            <p className="text-xs text-muted-foreground">
              Entrarás con tu cuenta de Google.
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
      </div>
    </main>
  );
}

export function InvalidInvite() {
  return (
    <main className="min-h-dvh flex flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm space-y-6 text-center">
        <p className="text-6xl leading-none" aria-hidden="true">
          🤔
        </p>
        <div className="space-y-2">
          <h1 className="text-2xl font-bold font-heading">
            Esta invitación no es válida
          </h1>
          <p className="text-sm text-muted-foreground text-pretty">
            Puede que el enlace esté incompleto o que el grupo haya cambiado
            su código. Pide un enlace nuevo a quien te invitó.
          </p>
        </div>
        <Link
          href="/"
          className={cn(buttonVariants({ variant: "outline", size: "lg" }), "w-full")}
        >
          Ir a Padelaso
        </Link>
      </div>
    </main>
  );
}
