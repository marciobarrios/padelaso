import { useTranslations } from "next-intl";

export function LoadingFallback() {
  const t = useTranslations("common");
  return (
    <div className="min-h-dvh flex items-center justify-center">
      <p className="text-muted-foreground">{t("loading")}</p>
    </div>
  );
}
