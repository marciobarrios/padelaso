import { useState } from "react";
import { Image, StyleSheet, View } from "react-native";
import { Stack, router } from "expo-router";
import { CARD_FORMATS } from "@padelaso/data/cards";
import type { GroupSeason } from "@padelaso/domain/season-lifecycle";
import { seasonKeyOf } from "@padelaso/domain/seasons";
import { useLocale, useTranslations } from "use-intl";
import { useAuth } from "../auth/provider";
import { cardImageSource } from "../cards/card-image";
import { Action, Body, Screen } from "../components/ui";
import { serverOrigin } from "../config/settings";
import { theme } from "../theme";
import type { Locale } from "@padelaso/i18n";

const STORY = CARD_FORMATS.story;

/**
 * «Compartir imagen» beside «Compartir resumen» (MAR-480): opens the closed
 * season's recap card. Null when this build has no web app to render it.
 */
export function ShareSeasonImageButton({ groupId, season }: { groupId: string; season: GroupSeason }) {
  const t = useTranslations("awards.recapCard");
  if (!serverOrigin) return null;
  return (
    <Action
      outline
      label={t("share")}
      onPress={() => router.push({ pathname: "/groups/[id]/season-card", params: { id: groupId, temporada: seasonKeyOf(season) } })}
    />
  );
}

/**
 * The season recap card (9:16), drawn by the web app for the signed-in member
 * (their access token, never in the URL). Sending it to WhatsApp as a file
 * comes with the shared share flow (MAR-481).
 */
export function SeasonCardScreen({ id, season }: { id: string; season: string | null }) {
  const t = useTranslations("awards.recapCard");
  const locale = useLocale() as Locale;
  const token = useAuth().state.session?.access_token;
  const [status, setStatus] = useState<"loading" | "loaded" | "failed">("loading");
  // A new key reloads the image after a failure.
  const [attempt, setAttempt] = useState(0);
  if (!serverOrigin || !token || !season)
    return (
      <Screen>
        <Stack.Screen options={{ title: t("previewTitle") }} />
        <Body>{t("failed")}</Body>
      </Screen>
    );
  const source = cardImageSource(serverOrigin, token, locale, {
    card: "season-recap",
    groupId: id,
    format: "story",
    params: { season },
  });
  return (
    <Screen>
      <Stack.Screen options={{ title: t("previewTitle") }} />
      {status === "loading" && <Body muted>{t("preparing")}</Body>}
      {status === "failed" ? (
        <>
          <Body>{t("failed")}</Body>
          <Action
            label={t("retry")}
            onPress={() => {
              setStatus("loading");
              setAttempt((n) => n + 1);
            }}
          />
        </>
      ) : (
        <View style={styles.frame}>
          <Image
            key={attempt}
            source={source}
            accessibilityLabel={t("previewTitle")}
            style={styles.image}
            resizeMode="contain"
            onLoad={() => setStatus("loaded")}
            onError={() => setStatus("failed")}
          />
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  frame: {
    width: "100%",
    aspectRatio: STORY.width / STORY.height,
    borderRadius: theme.radius,
    overflow: "hidden",
    backgroundColor: theme.color.surface,
  },
  image: { width: "100%", height: "100%" },
});
