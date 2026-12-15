import { Ball } from "./ball";
import { useTranslations } from "next-intl";

export function LoadingFallback() {
  return (
    <div className="min-h-dvh grid place-items-center">
      <LoadingStatus />
    </div>
  );
}

export function LoadingStatus({ label }: { label?: string }) {
  const t = useTranslations("common");
  return (
    <div role="status" className="loading-delay flex flex-col items-center gap-3 py-12">
      <Ball size={32} />
      <p className="text-muted-foreground">{label ?? t("loading")}</p>
    </div>
  );
}
