import { useState } from "react";
import { router } from "expo-router";
import { useTranslations } from "use-intl";
import { joinGroupByCode } from "@padelaso/data/queries";
import { normalizeInviteCode } from "@padelaso/domain/invites";
import { Action, ErrorText, Field, Screen } from "../../components/ui";
import { supabase } from "../../auth/client";
import { useMounted } from "../../groups/use-mounted";

export { RouteError as ErrorBoundary } from "../../components/route-error";

/** Joining with a typed code; an invite link opens join/[code] instead. */
export default function JoinGroupScreen() {
  const t = useTranslations("groups");
  const native = useTranslations("native");
  const mounted = useMounted();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<"unknown" | "failed" | null>(null);
  const valid = normalizeInviteCode(code) !== null;

  async function join() {
    if (!supabase || busy || !valid) return;
    setBusy(true);
    setError(null);
    try {
      // The server checks the code and adds the caller as a member, never an admin.
      const group = await joinGroupByCode(supabase, code);
      if (!mounted.current) return;
      if (group) {
        router.replace(`/groups/${group.id}`);
        return;
      }
      setError("unknown");
    } catch {
      if (mounted.current) setError("failed");
    }
    if (mounted.current) setBusy(false);
  }

  return (
    <Screen>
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
      {error && <ErrorText>{error === "unknown" ? t("joinError") : native("groupForm.joinFailed")}</ErrorText>}
      <Action
        label={busy ? t("joining") : t("join")}
        disabled={busy || !valid}
        onPress={() => void join()}
      />
    </Screen>
  );
}
