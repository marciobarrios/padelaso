import { useState } from "react";
import { Alert } from "react-native";
import { useTranslations } from "use-intl";
import { listGroupsOnlyMine, type GroupSummary } from "@padelaso/data/queries";
import { Action, Body, Card, ErrorText } from "../components/ui";
import { supabase } from "./client";
import { useAuth } from "./provider";

/**
 * «Eliminar cuenta» (MAR-421), as in Settings on the web: says what goes and
 * what stays, lists the groups that go with the account, then deletes it
 * through the web app's server and signs out here.
 */
export function DeleteAccount({ serverOrigin }: { serverOrigin: string }) {
  const { state, controller } = useAuth();
  const t = useTranslations("settings.deleteAccount");
  const common = useTranslations("common");
  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [problem, setProblem] = useState<"failed" | "groupsChanged" | null>(null);
  const userId = state.session?.user.id;

  const remove = async (groups: GroupSummary[]) => {
    if (!controller) return;
    setDeleting(true);
    const result = await controller.deleteAccount(
      serverOrigin,
      groups.map((group) => group.id),
    );
    // Deleted: the account's screens unmount and the sign-in screen opens.
    if (result !== "deleted") {
      setProblem(result);
      setDeleting(false);
    }
  };

  const confirm = async () => {
    if (!supabase || !userId) return;
    setProblem(null);
    setLoading(true);
    let groups: GroupSummary[];
    try {
      groups = await listGroupsOnlyMine(supabase, userId);
    } catch {
      setProblem("failed");
      return;
    } finally {
      setLoading(false);
    }
    const paragraphs = [t("removed"), t("kept"), t("handover")];
    if (groups.length > 0)
      paragraphs.push(
        t("groupsDeleted", { count: groups.length }),
        groups.map((group) => `• ${group.emoji} ${group.name}`).join("\n"),
      );
    paragraphs.push(t("irreversible"));
    Alert.alert(t("confirmTitle"), paragraphs.join("\n\n"), [
      { text: common("cancel"), style: "cancel" },
      { text: t("confirm"), style: "destructive", onPress: () => void remove(groups) },
    ]);
  };

  const working = loading || deleting || state.busy;
  return (
    <Card>
      <Body>{t("title")}</Body>
      <Body muted>{t("intro")}</Body>
      {problem && <ErrorText>{t(problem)}</ErrorText>}
      <Action
        destructive
        label={deleting ? t("deleting") : t("open")}
        disabled={working || !controller}
        onPress={() => void confirm()}
      />
    </Card>
  );
}
