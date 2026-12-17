"use client";

import { Info } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { Button } from "@/components/ui/button";

/** ⓘ that opens «¿Cómo funciona?»: Nivel Elo, season points and which number to read. */
export function EloHelp({ seasonsEnabled = true }: { seasonsEnabled?: boolean }) {
  const t = useTranslations("elo.help");
  const elo = useTranslations("elo");
  return (
    <Drawer>
      <DrawerTrigger asChild>
        <Button variant="ghost" size="icon" className="size-11 shrink-0" aria-label={t("open")}>
          <Info className="size-4" aria-hidden="true" />
        </Button>
      </DrawerTrigger>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>{elo("helpTitle")}</DrawerTitle>
          <DrawerDescription className="sr-only">
            {t("description")}
          </DrawerDescription>
        </DrawerHeader>
        <div className="space-y-5 overflow-y-auto px-4 pb-6 text-sm leading-relaxed">
          <section className="space-y-2">
            <h3 className="font-heading text-lg font-bold">{t("eloHeading")}</h3>
            <p className="text-muted-foreground">{elo("explainer")}</p>
            <p className="text-muted-foreground">{elo("calibration")}</p>
            <p className="text-muted-foreground">{elo("factorHelp")}</p>
            <p className="text-muted-foreground">{elo("expected")}</p>
          </section>
          {seasonsEnabled && (
            <section className="space-y-2">
              <h3 className="font-heading text-lg font-bold">{t("pointsHeading")}</h3>
              <p className="text-muted-foreground">{elo("pointsExplainer")}</p>
              <p className="text-muted-foreground">{elo("noPointsForMoments")}</p>
            </section>
          )}
          <section className="space-y-2">
            <h3 className="font-heading text-lg font-bold">{t("whichNumberHeading")}</h3>
            <p className="text-muted-foreground">{elo("compare")}</p>
          </section>
        </div>
      </DrawerContent>
    </Drawer>
  );
}
