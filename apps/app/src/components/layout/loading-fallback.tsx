import { Ball } from "./ball";
import { useTranslations } from "next-intl";

export function LoadingFallback() {
  const t = useTranslations("common");
  return (
    <div className="min-h-dvh flex flex-col gap-5 items-center justify-center">
      <Ball />
      <p className="text-muted-foreground">{t("loading")}</p>
    </div>
  );
}
