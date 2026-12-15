"use client";

import { createContext, useContext, useEffect, useState } from "react";
import type { Group } from "@padelaso/domain/types";
import { User } from "@supabase/supabase-js";
import posthog from "posthog-js";
import { getBrowserClient } from "@/lib/supabase";
import { GroupProvider } from "@/components/group/group-provider";
import { clearActiveGroupCookie } from "@/lib/active-group-cookie";

interface AuthContextValue {
  user: Pick<User, "id" | "user_metadata"> | null;
  loading: boolean;
  signInWithGoogle: (next?: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({
  children,
  initialUserId,
  initialGroups,
  initialActiveGroupId,
}: {
  children: React.ReactNode;
  initialUserId?: string;
  initialGroups?: Group[];
  initialActiveGroupId?: string;
}) {
  const supabase = getBrowserClient();
  const [user, setUser] = useState<AuthContextValue["user"]>(
    initialUserId ? { id: initialUserId, user_metadata: {} } : null,
  );
  const loading = false;

  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      // Re-key the realtime websocket on every auth event. supabase-js
      // skips INITIAL_SESSION internally, leaving the socket bound to the
      // anon key on a hydrated load — RLS then silently drops postgres_changes.
      if (session?.access_token) {
        supabase.realtime.setAuth(session.access_token);
      }
      // An account change must discard both prefetched routes and SWR data.
      if (initialUserId && session?.user && session.user.id !== initialUserId) {
        window.location.reload();
        return;
      }
      setUser(session?.user ?? null);
      // Identify with the stable Supabase user id; email/name are person properties only.
      // INITIAL_SESSION covers a page load with an existing session, SIGNED_IN a fresh login.
      if ((event === "INITIAL_SESSION" || event === "SIGNED_IN") && session?.user) {
        posthog.identify(session.user.id, {
          ...(session.user.email ? { email: session.user.email } : {}),
          ...(session.user.user_metadata?.full_name
            ? { name: session.user.user_metadata.full_name }
            : {}),
        });
      }
      if (event === "SIGNED_OUT") {
        posthog.reset();
      }
      if (event === "SIGNED_IN" && session?.user) {
        supabase.from("profiles").upsert(
          {
            id: session.user.id,
            display_name:
              session.user.user_metadata?.full_name ??
              session.user.email?.split("@")[0] ??
              "",
            avatar_url: session.user.user_metadata?.avatar_url ?? null,
          },
          { onConflict: "id" }
        );
      }
      if (event === "SIGNED_OUT") {
        window.location.replace("/login");
      }
    });

    return () => subscription.unsubscribe();
  }, [supabase, initialUserId]);

  async function signInWithGoogle(next?: string) {
    const callback = new URL("/auth/callback", window.location.origin);
    if (next) callback.searchParams.set("next", next);
    posthog.capture("login_started", { provider: "google" });
    await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: callback.toString(),
      },
    });
  }

  async function signOut() {
    clearActiveGroupCookie();
    await supabase.auth.signOut({ scope: "local" });
  }

  return (
    <AuthContext value={{ user, loading, signInWithGoogle, signOut }}>
      <GroupProvider
        key={user?.id}
        initialGroups={user ? initialGroups : undefined}
        initialActiveGroupId={user ? initialActiveGroupId : undefined}
      >
        {children}
      </GroupProvider>
    </AuthContext>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
