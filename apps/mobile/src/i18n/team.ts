import { useTranslations } from "use-intl";

/** «Ana y Marcio»: a team's player names joined as the app's language does. */
export function useTeamName() {
  const t = useTranslations("native.match");
  return (names: readonly string[]) =>
    names.length === 0 ? "" : names.reduce((first, second) => t("pair", { first, second }));
}
