import type { Session, SupabaseClient } from "@supabase/supabase-js";
import type { AuthStorage } from "./storage.ts";
import { parseIncomingLink, pendingPath } from "./links.ts";

// A saved link is stored as «path id». The id names that one opening, so the
// mark a failed delete leaves (dismissPending) never hides a later opening of
// the same link. Paths never contain spaces.
const openingId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

/** What the sign-in screens tell the person; the text is in the catalog (native.auth.messages). */
export type AuthMessage =
  | "cancelled"
  | "callback"
  | "unavailable"
  | "expired"
  | "failed"
  | "storage"
  | "linking"
  | "signedOutLocally"
  | "providerLinked"
  | "appleLinked"
  | "wrongPassword"
  | "localStackDown";

export type AuthState = {
  status: "loading" | "ready" | "signedOut" | "error";
  session: Session | null;
  busy: boolean;
  message: AuthMessage | null;
  pending: string | null;
  revision: number;
};
type Attempt = { owner: string | null; expires: number };

/** Auth session ID from an access token, without trusting it for authorization. */
export function sessionId(token: string | undefined) {
  try {
    const part = token?.split(".")[1];
    if (!part) return null;
    const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(
      atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")),
    ) as { session_id?: unknown };
    return typeof claims.session_id === "string" ? claims.session_id : null;
  } catch {
    return null;
  }
}
type NativeAuth = {
  openBrowser(
    url: string,
    redirect: string,
  ): Promise<{ type: string; url?: string }>;
  /** `askName` also asks for the person's name, which Apple shares only the first time. */
  appleCredential(askName: boolean): Promise<{ token: string; nonce: string; fullName?: string | null }>;
};

/** Platform-independent coordinator; credentials never leave the Supabase client. */
export class AuthController {
  private state: AuthState = {
    status: "loading",
    session: null,
    busy: false,
    message: null,
    pending: null,
    revision: 0,
  };
  private listeners = new Set<() => void>();
  private epoch = 0;
  private validating: Promise<void> | null = null;
  private exchanging: Promise<void> | null = null;
  private interactive = false;
  /**
   * A sign-out hasn't erased everything yet; if it failed, `validate` finishes it.
   * «unread»: `start` couldn't read whether there is one, so `validate` reads it.
   */
  private leaving: boolean | "unread" = false;
  private lastCallback: string | null = null;
  private unsubscribe: (() => void) | null = null;
  private client: SupabaseClient;
  private storage: AuthStorage;
  private key: string;
  private scheme: string;
  private native: NativeAuth;
  private webOrigin: string | null;
  /** The id of the saved opening of `state.pending`, if it has one. */
  private pendingId: string | null = null;
  /** The latest link's save (handleUrl), and the opening it couldn't save. */
  private saving: Promise<void> = Promise.resolve();
  private unsaved: string | null = null;

  constructor(
    client: SupabaseClient,
    storage: AuthStorage,
    key: string,
    scheme: string,
    native: NativeAuth,
    /** Shared web links on this origin open in the app too. */
    webOrigin: string | null = null,
  ) {
    this.client = client;
    this.storage = storage;
    this.key = key;
    this.scheme = scheme;
    this.native = native;
    this.webOrigin = webOrigin;
  }
  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private update(patch: Partial<AuthState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((listener) => listener());
  }
  private accept(session: Session | null) {
    const changed = this.state.session?.user.id !== session?.user.id;
    this.update({
      session,
      status: session ? "ready" : "signedOut",
      revision: this.state.revision + (changed ? 1 : 0),
    });
  }
  private async clearAttempt() {
    await this.storage.removeItem(`${this.key}.attempt`);
    await this.storage.removeItem(`${this.key}-code-verifier`);
  }
  /** `stored`: the sign-out mark in storage, if the caller has just read it. */
  private async clearLocal(preservePending = false, stored?: string) {
    this.epoch++;
    if (!preservePending) this.leaving = true;
    this.accept(null); // Unmount user-owned state before any async cleanup.
    if (!preservePending) {
      this.pendingId = null;
      this.update({ pending: null });
    }
    // A durable tombstone prevents restoring a session if sign-out is interrupted.
    // «1»: the saved link is from before the sign-out, so discard it. «expired»: keep it.
    const mark = preservePending ? "expired" : "1";
    try {
      // Rewriting deletes it first, so one that's already there stays untouched:
      // closing the app in between would restore the session (MAR-708).
      const current =
        stored ??
        (await this.storage.getItem(`${this.key}.signed-out`).catch(() => null));
      if (current !== mark)
        await this.storage.setItem(`${this.key}.signed-out`, mark);
    } finally {
      // Without the tombstone, only erasing the session keeps a relaunch from restoring it.
      await this.eraseLocal(preservePending);
    }
  }
  private async eraseLocal(preservePending: boolean) {
    let revocationFailed = false;
    try {
      if (!preservePending) {
        await this.storage.removeItem(`${this.key}.pending`);
      }
      await this.clearAttempt();
    } finally {
      // The session goes even when the rest can't.
      try {
        const { error } = await this.client.auth.signOut({ scope: "local" });
        revocationFailed = !!error;
      } catch {
        revocationFailed = true;
      }
      // Even offline, erase the refresh token. No privileged revocation endpoint.
      await this.storage.removeItem(this.key);
      await this.storage.removeItem(`${this.key}-user`);
    }
    this.leaving = false;
    if (!preservePending) {
      // From here on, a saved link was opened after the sign-out: later starts
      // keep it (MAR-635). Only now, with the session erased, because replacing
      // the tombstone deletes it first.
      try {
        await this.storage.setItem(`${this.key}.signed-out`, "expired");
      } catch {
        // Signed out all the same; at worst the next start discards the link.
      }
    }
    if (revocationFailed)
      this.update({
        message: "signedOutLocally",
      });
  }
  /**
   * Retries a sign-out that failed halfway (MAR-669). A link that's pending now
   * was opened after it, so it's saved again once the old session is gone.
   * False if there was none to finish after all.
   */
  private async finishLeaving() {
    let stored: string | undefined;
    if (this.leaving === "unread") {
      // «expired» also stays after a finished sign-out, so only «1» is one to finish.
      stored =
        (await this.storage.getItem(`${this.key}.signed-out`)) ?? undefined;
      this.leaving = stored === "1";
      if (!this.leaving) return false;
    }
    const link = this.state.pending;
    const id = this.pendingId;
    try {
      await this.clearLocal(false, stored);
    } catch (error) {
      if (link && !this.state.pending) {
        this.pendingId = id;
        this.update({ pending: link });
      }
      throw error;
    }
    const pending = this.state.pending ?? link;
    if (pending) await this.keepLink(pending);
    return true;
  }
  /**
   * Linking issues a new session. Revoke the one it replaced so sign-out leaves
   * no orphaned server session behind. Failure does not undo a completed link.
   */
  private async revokeReplaced(previous: Session | null, next: Session) {
    const before = sessionId(previous?.access_token);
    const after = sessionId(next.access_token);
    if (!previous || !before || !after || before === after) return;
    try {
      await this.client.auth.admin.signOut(previous.access_token, "local");
    } catch {
      // The replaced refresh token is no longer stored on this device.
    }
  }
  /**
   * Apple leaves the name out of the token, so Supabase never sees it. Save it
   * where Google's goes, unless the account already has one. Without it the name
   * field just starts empty, so a failure doesn't stop the sign-in.
   */
  private async saveAppleName(session: Session, fullName: string | null | undefined) {
    const name = fullName?.trim();
    if (!name || session.user.user_metadata?.full_name) return;
    try {
      await this.client.auth.updateUser({ data: { full_name: name } });
    } catch {
      // Apple won't share it again; they can type it.
    }
  }
  async start(initialUrl: string | null) {
    this.unsubscribe?.();
    const { data } = this.client.auth.onAuthStateChange((event) => {
      // Never await Supabase methods inside its auth lock.
      if (event === "SIGNED_OUT") {
        this.epoch++;
        this.accept(null);
      }
      if (event === "TOKEN_REFRESHED" || event === "USER_UPDATED") {
        setTimeout(() => {
          if (!this.state.busy) void this.validate();
        }, 0);
      }
    });
    this.unsubscribe = () => data.subscription.unsubscribe();
    try {
      const tombstone = await this.storage
        .getItem(`${this.key}.signed-out`)
        .catch((error) => {
          this.leaving = "unread";
          throw error;
        });
      if (tombstone) {
        // Busy, so no sign-in can start that this would then undo.
        this.update({ busy: true });
        try {
          await this.clearLocal(tombstone === "expired", tombstone);
        } finally {
          this.update({ busy: false });
        }
      }
      const [path, id = null] = (await this.storage.getItem(`${this.key}.pending`))?.split(" ") ?? [];
      // An opening already reached whose delete failed (dismissPending) stays closed.
      const consumed = path ? await this.storage.getItem(`${this.key}.consumed`).catch(() => null) : null;
      const open = path && (id ?? path) !== consumed ? pendingPath(path) : null;
      this.pendingId = open ? id : null;
      this.update({ pending: open });
      if (initialUrl) await this.handleUrl(initialUrl);
      await this.validate();
    } catch {
      this.update({
        status: "error",
        session: null,
        message: "storage",
      });
    }
  }
  stop() {
    this.unsubscribe?.();
    void this.client.auth.stopAutoRefresh();
  }
  async foreground(active: boolean) {
    try {
      if (active) {
        // The provider transaction verifies the resulting account before routes
        // become accessible; foregrounding the auth browser must not race it.
        if (!this.state.busy) await this.validate();
        await this.client.auth.startAutoRefresh();
      } else await this.client.auth.stopAutoRefresh();
    } catch {
      this.update({
        status: "error",
        session: null,
        message: "unavailable",
      });
    }
  }
  validate = (): Promise<void> => {
    if (this.validating) return this.validating;
    const epoch = this.epoch;
    this.validating = (async () => {
      if (this.leaving) {
        // Finish the sign-out instead of restoring its account.
        this.update({ busy: true, message: null });
        try {
          if (await this.finishLeaving()) return;
        } catch {
          this.update({ status: "error", session: null, message: "storage" });
          return;
        } finally {
          this.update({ busy: false });
        }
      }
      try {
        const { data, error } = await this.client.auth.getSession();
        if (epoch !== this.epoch) return;
        if (error) throw error;
        if (!data.session) {
          if (this.state.status === "error") this.update({ message: null });
          this.accept(null);
          return;
        }
        // getSession only loads local state; getUser verifies against Auth.
        const verified = await this.client.auth.getUser();
        if (epoch !== this.epoch) return;
        if (verified.error) {
          if (verified.error.status === 401 || verified.error.status === 403) {
            try {
              await this.clearLocal(true);
              this.update({ message: "expired" });
            } catch {
              this.update({
                status: "error",
                session: null,
                message: "storage",
              });
            }
            return;
          }
          throw verified.error;
        }
        if (verified.data.user.id !== data.session.user.id)
          throw new Error("Account changed");
        if (this.state.status === "error") this.update({ message: null });
        this.accept({ ...data.session, user: verified.data.user });
      } catch {
        if (epoch === this.epoch)
          this.update({
            status: "error",
            session: null,
            message: "unavailable",
            revision: this.state.revision + 1,
          });
      }
    })().finally(() => {
      this.validating = null;
    });
    return this.validating;
  };
  /** Keeps a link's destination until it's opened, also across a restart. */
  private async keepLink(path: string) {
    const id = openingId();
    // Pending before it's saved: the router is already on its way to the
    // account screen, which would otherwise open the previous link (MAR-614).
    this.pendingId = id;
    this.update({ pending: path });
    this.saving = this.storage.setItem(`${this.key}.pending`, `${path} ${id}`).then(
      () => {},
      () => {
        this.unsaved = id;
        this.update({ message: "storage" });
      },
    );
    await this.saving;
  }
  async handleUrl(raw: string) {
    const link = parseIncomingLink(raw, this.scheme, this.webOrigin);
    if (link.kind === "destination") return this.keepLink(link.path);
    if (link.kind !== "callback") return;
    // Browser completion and the native Linking event can deliver the same URL.
    if (this.lastCallback === raw) return this.exchanging;
    if (this.exchanging) return this.exchanging;
    this.lastCallback = raw;
    this.exchanging = (async () => {
      this.update({ busy: true, message: null });
      let attempt: Attempt | null = null;
      try {
        const saved = await this.storage.getItem(`${this.key}.attempt`);
        attempt = saved ? (JSON.parse(saved) as Attempt) : null;
        if (
          link.failed ||
          !link.code ||
          !attempt ||
          !Number.isFinite(attempt.expires) ||
          attempt.expires < Date.now()
        )
          throw new Error("Invalid callback");
        const current = await this.client.auth.getSession();
        if (
          current.error ||
          (current.data.session?.user.id ?? null) !== attempt.owner
        )
          throw new Error("Account changed");
        const { data, error } = await this.client.auth.exchangeCodeForSession(
          link.code,
        );
        if (error || !data.session) throw error ?? new Error("Missing session");
        if (attempt.owner && data.session.user.id !== attempt.owner) {
          await this.clearLocal();
          throw new Error("Link changed account");
        }
        if (attempt.owner)
          await this.revokeReplaced(current.data.session, data.session);
        await this.validate();
        if (this.state.status === "ready" && attempt.owner)
          this.update({ message: "providerLinked" });
      } catch {
        this.update({
          message: attempt?.owner ? "linking" : "callback",
        });
      } finally {
        try {
          await this.clearAttempt();
        } catch {
          this.update({ message: "storage" });
        }
        this.update({ busy: this.interactive });
      }
    })().finally(() => {
      this.exchanging = null;
    });
    return this.exchanging;
  }
  async signIn(provider: "google" | "apple", link = false) {
    if (
      this.state.busy ||
      (link ? this.state.status !== "ready" : this.state.status !== "signedOut")
    )
      return;
    this.interactive = true;
    this.update({ busy: true, message: null });
    const owner = this.state.session?.user.id ?? null;
    try {
      if (this.validating) await this.validating;
      if (
        (this.state.session?.user.id ?? null) !== owner ||
        (link
          ? this.state.status !== "ready"
          : this.state.status !== "signedOut")
      )
        return;
      // Finish it first, or the next check would sign the new account out.
      if (this.leaving) await this.finishLeaving();
      await this.clearAttempt();
      await this.storage.removeItem(`${this.key}.signed-out`);
      if (provider === "apple") {
        const previous = link
          ? (await this.client.auth.getSession()).data.session
          : null;
        const credential = await this.native.appleCredential(!link);
        const args = {
          provider: "apple" as const,
          token: credential.token,
          nonce: credential.nonce,
        };
        const { data, error } = link
          ? await this.client.auth.linkIdentity(args)
          : await this.client.auth.signInWithIdToken(args);
        if (error || !("session" in data) || !data.session)
          throw error ?? new Error("Missing session");
        if (owner && data.session.user.id !== owner) {
          await this.clearLocal();
          throw new Error("Account changed");
        }
        if (link) await this.revokeReplaced(previous, data.session);
        else await this.saveAppleName(data.session, credential.fullName);
        await this.validate();
        if (link && this.state.status === "ready")
          this.update({ message: "appleLinked" });
      } else {
        const redirectTo = `${this.scheme}://auth/callback`;
        await this.storage.setItem(
          `${this.key}.attempt`,
          JSON.stringify({
            owner,
            expires: Date.now() + 10 * 60_000,
          } satisfies Attempt),
        );
        const args = {
          provider: "google" as const,
          options: {
            redirectTo,
            skipBrowserRedirect: true,
            queryParams: { prompt: "select_account" },
          },
        };
        const { data, error } = link
          ? await this.client.auth.linkIdentity(args)
          : await this.client.auth.signInWithOAuth(args);
        if (error || !data.url)
          throw error ?? new Error("Missing provider URL");
        const result = await this.native.openBrowser(data.url, redirectTo);
        if (result.type === "success" && result.url)
          await this.handleUrl(result.url);
        else {
          // A Linking event can finish just before the browser reports dismissal.
          if (this.exchanging) await this.exchanging;
          if (await this.storage.getItem(`${this.key}.attempt`)) {
            await this.clearAttempt();
            this.update({ message: "cancelled" });
          }
        }
      }
    } catch (error) {
      const cancelled =
        !!error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "ERR_REQUEST_CANCELED";
      this.update({
        message: cancelled
          ? "cancelled"
          : link
            ? "linking"
            : "failed",
      });
      try {
        await this.clearAttempt();
      } catch {
        this.update({ message: "storage" });
      }
    } finally {
      this.interactive = false;
      this.update({ busy: false });
    }
  }
  /**
   * Development only: signs in to a seeded account on a local Supabase stack
   * (MAR-404). The screen offers it only when `passwordSignIn` is true.
   */
  async signInWithPassword(email: string, password: string) {
    if (this.state.busy || this.state.status !== "signedOut") return;
    this.update({ busy: true, message: null });
    try {
      if (this.validating) await this.validating;
      if (this.state.status !== "signedOut") return;
      // Finish it first, or the next check would sign the new account out.
      if (this.leaving) await this.finishLeaving();
      await this.clearAttempt();
      await this.storage.removeItem(`${this.key}.signed-out`);
      const { data, error } = await this.client.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error || !data.session) throw error ?? new Error("Missing session");
      await this.validate();
    } catch (error) {
      const code =
        error && typeof error === "object" && "code" in error ? error.code : null;
      this.update({
        message:
          code === "invalid_credentials"
            ? "wrongPassword"
            : // auth-js's name for no answer, or a 502–504 from the gateway.
              error instanceof Error && error.name === "AuthRetryableFetchError"
              ? "localStackDown"
              : "failed",
      });
    } finally {
      this.update({ busy: false });
    }
  }
  signOut = async () => {
    if (this.state.busy) return;
    this.update({ busy: true, message: null });
    try {
      await this.clearLocal();
    } catch {
      this.update({
        status: "error",
        session: null,
        message: "storage",
      });
    } finally {
      this.update({ busy: false });
    }
  };
  /**
   * Signs out to enter with another account, and keeps the link this one can't
   * open: it opens after the next sign-in (MAR-663).
   */
  switchAccount = async (path: string) => {
    const destination = pendingPath(path);
    if (this.state.busy || !destination) return;
    this.update({ busy: true, message: null });
    try {
      // Signed out first: the old account must never see the link as pending.
      await this.clearLocal();
      await this.keepLink(destination);
    } catch {
      this.update({
        status: "error",
        session: null,
        message: "storage",
      });
    } finally {
      this.update({ busy: false });
    }
  };
  /**
   * Deletes the account through the web app's server, the same steps as
   * Settings on the web (MAR-421), then signs out here. `groupIds` are the
   * groups the person was told would be deleted.
   */
  deleteAccount = async (
    serverOrigin: string,
    groupIds: string[],
  ): Promise<"deleted" | "groupsChanged" | "failed"> => {
    if (this.state.busy) return "failed";
    this.update({ busy: true, message: null });
    try {
      let response: Response;
      try {
        const { data } = await this.client.auth.getSession();
        const token = data.session?.access_token;
        if (!token) return "failed";
        response = await fetch(`${serverOrigin}/api/native/v1/account`, {
          method: "DELETE",
          headers: {
            authorization: `Bearer ${token}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ groupIds }),
        });
      } catch {
        return "failed";
      }
      if (response.status === 409) return "groupsChanged";
      if (!response.ok) return "failed";
      try {
        await this.clearLocal();
        // Auth already ended every session, so a failed revocation means nothing.
        this.update({ message: null });
      } catch {
        this.update({ status: "error", session: null, message: "storage" });
      }
      return "deleted";
    } finally {
      this.update({ busy: false });
    }
  };
  /** Clears the pending link; with `expected`, only while that is still the pending one. */
  dismissPending = async (expected?: string) => {
    if (expected !== undefined && this.state.pending !== expected) return;
    const opening = this.pendingId ?? expected;
    // Cleared in memory first, so a failed delete can't open it again.
    this.pendingId = null;
    this.update({ pending: null });
    // Its save may still be running: delete after it, or the save would bring it back.
    await this.saving;
    // Never saved: the store still holds the link before it, with that link's mark. Keep both.
    if (opening && opening === this.unsaved) return;
    const key = `${this.key}.pending`;
    try {
      await this.storage.removeItem(key);
    } catch {
      // Overwriting it would delete first too, so mark it opened under its own
      // key instead: start then ignores it.
      try {
        if (opening) await this.storage.setItem(`${this.key}.consumed`, opening);
        else throw new Error("No link to mark");
      } catch {
        this.update({ message: "storage" });
        return;
      }
    }
    // A newer link arrived meanwhile: keep it.
    const newer = this.state.pending;
    if (newer)
      await this.storage
        .setItem(key, this.pendingId ? `${newer} ${this.pendingId}` : newer)
        .catch(() => this.update({ message: "storage" }));
  };
}
