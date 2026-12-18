import { Ball } from "../../components/ball";
import { useState } from "react";
import { router } from "expo-router";
import { useTranslations } from "use-intl";
import { joinGroupByCode } from "@padelaso/data/queries";
import { inviteCodeFailure } from "@padelaso/domain/invites";
import { Action, ErrorText, Field, Screen } from "../../components/ui";
import { supabase } from "../../auth/client";
import { useMounted } from "../../groups/use-mounted";

export { RouteError as ErrorBoundary } from "../../components/route-error";

/** Joining with a typed code; an invite link opens join/[code] instead. */
export default function JoinGroupScreen() {
  const t = useTranslations("groups");
  const native = useTranslations("native");
  const invites = useTranslations("invites");
  const mounted = useMounted();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<"unknown" | "tooManyAttempts" | "failed" | null>(null);
  const typed = code.trim().length > 0;

  async function join() {
    if (!supabase || busy || !typed) return;
    setBusy(true);
    setError(null);
    try {
      // A malformed code reads as unknown without a request. The server checks the
      // rest and adds the caller as a member, never an admin.
      const group = await joinGroupByCode(supabase, code);
      if (!mounted.current) return;
      if (group) {
        // «¿Quién eres?» goes on to the group, right away for a member who already has a player.
        router.replace(`/groups/${group.id}/who-are-you`);
        return;
      }
      setError("unknown");
    } catch (e) {
      if (mounted.current) setError(inviteCodeFailure(e) === "too-many-attempts" ? "tooManyAttempts" : "failed");
    }
    if (mounted.current) setBusy(false);
  }

  return (
    <Screen>
      <Ball size={56} />
      <Field
        label={t("enterCode")}
        placeholder={t("codePlaceholder")}
        value={code}
        onChangeText={(value) => {
          setCode(value.toUpperCase());
          setError(null);
        }}
        onSubmitEditing={() => void join()}
        maxLength={16}
        autoCapitalize="characters"
        autoCorrect={false}
        autoFocus
        editable={!busy}
        returnKeyType="go"
      />
      {error && (
        <ErrorText>
          {error === "unknown"
            ? t("joinError")
            : error === "tooManyAttempts"
              ? invites("tooManyAttempts")
              : native("groupForm.joinFailed")}
        </ErrorText>
      )}
      <Action
        label={busy ? t("joining") : t("join")}
        disabled={busy || !typed}
        onPress={() => void join()}
      />
    </Screen>
  );
}
