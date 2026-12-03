import { useEffect, useRef, useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { Action, Body, Heading, Screen } from "../../components/ui";
import { supabase } from "../../auth/client";
import { useAuth } from "../../auth/provider";
import { pendingPath } from "../../auth/links";
import { useTranslations } from "use-intl";

type Outcome = { kind: "joined"; group: string } | { kind: "acceptFailed" } | { kind: "confirmFailed" };

export default function InviteScreen() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const { state, controller } = useAuth();
  const t = useTranslations("native");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const valid = !!pendingPath(`/join/${code}`) && !!state.session;
  async function accept() {
    if (!supabase || !valid || busy) return;
    setBusy(true);
    try {
      // Explicit user action; this existing RPC validates the invitation and
      // grants member (never admin) access. Merely opening a URL cannot join.
      const { data, error } = await supabase.rpc("join_group_by_code", {
        code,
      });
      if (!alive.current) return;
      if (error || !data) {
        setOutcome({ kind: "acceptFailed" });
        return;
      }
      await controller?.dismissPending();
      if (alive.current) setOutcome({ kind: "joined", group: data.name });
    } catch {
      if (alive.current) setOutcome({ kind: "confirmFailed" });
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  return (
    <Screen>
      <Heading>{t("invite.title")}</Heading>
      <Body>
        {valid
          ? t("invite.acceptAs", { account: state.session?.user.email ?? t("invite.currentAccount") })
          : t("invite.invalid")}
      </Body>
      {valid && (
        <Action
          label={t("invite.accept")}
          disabled={busy || outcome?.kind === "joined"}
          onPress={() => {
            void accept();
          }}
        />
      )}
      {outcome && (
        <Body>
          {outcome.kind === "joined" ? t("invite.joined", { group: outcome.group }) : t(`invite.${outcome.kind}`)}
        </Body>
      )}
      <Action
        label={t("app.backToAccount")}
        disabled={busy}
        onPress={() => {
          void controller?.dismissPending().then(() => router.replace("/"));
        }}
      />
    </Screen>
  );
}
