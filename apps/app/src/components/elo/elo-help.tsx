"use client";

import { Info } from "lucide-react";
import { useTranslations } from "next-intl";
import { ELO_COPY } from "@padelaso/domain/elo-display";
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
  return (
    <Drawer>
      <DrawerTrigger asChild>
        <Button variant="ghost" size="icon" className="size-11 shrink-0" aria-label={t("open")}>
          <Info className="size-4" aria-hidden="true" />
        </Button>
      </DrawerTrigger>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>{ELO_COPY.helpTitle}</DrawerTitle>
          <DrawerDescription className="sr-only">
            {t("description")}
          </DrawerDescription>
        </DrawerHeader>
        <div className="space-y-5 overflow-y-auto px-4 pb-6 text-sm leading-relaxed">
          <section className="space-y-2">
            <h3 className="font-medium">{t("eloHeading")}</h3>
            <p className="text-muted-foreground">{ELO_COPY.explainer}</p>
            <p className="text-muted-foreground">{ELO_COPY.calibration}</p>
            <p className="text-muted-foreground">{ELO_COPY.factorHelp}</p>
            <p className="text-muted-foreground">{ELO_COPY.expected}</p>
          </section>
          {seasonsEnabled && (
            <section className="space-y-2">
              <h3 className="font-medium">{t("pointsHeading")}</h3>
              <p className="text-muted-foreground">{ELO_COPY.pointsExplainer}</p>
              <p className="text-muted-foreground">{ELO_COPY.noPointsForMoments}</p>
            </section>
          )}
          <section className="space-y-2">
            <h3 className="font-medium">{t("whichNumberHeading")}</h3>
            <p className="text-muted-foreground">{ELO_COPY.compare}</p>
          </section>
        </div>
      </DrawerContent>
    </Drawer>
  );
}
