"use client";

import { Info } from "lucide-react";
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
  return (
    <Drawer>
      <DrawerTrigger asChild>
        <Button variant="ghost" size="icon" className="size-11 shrink-0" aria-label="¿Cómo funciona el nivel Elo?">
          <Info className="size-4" aria-hidden="true" />
        </Button>
      </DrawerTrigger>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>¿Cómo funciona?</DrawerTitle>
          <DrawerDescription className="sr-only">
            Qué mide el nivel Elo y en qué se diferencia de los puntos de temporada.
          </DrawerDescription>
        </DrawerHeader>
        <div className="space-y-5 overflow-y-auto px-4 pb-6 text-sm leading-relaxed">
          <section className="space-y-2">
            <h3 className="font-medium">Nivel Elo</h3>
            <p className="text-muted-foreground">{ELO_COPY.explainer}</p>
            <p className="text-muted-foreground">{ELO_COPY.calibration}</p>
            <p className="text-muted-foreground">{ELO_COPY.factorHelp}</p>
            <p className="text-muted-foreground">{ELO_COPY.expected}</p>
          </section>
          {seasonsEnabled && (
            <section className="space-y-2">
              <h3 className="font-medium">Puntos de temporada</h3>
              <p className="text-muted-foreground">{ELO_COPY.pointsExplainer}</p>
              <p className="text-muted-foreground">
                Los momentos destacados y los votos MVP no suman puntos.
              </p>
            </section>
          )}
          <section className="space-y-2">
            <h3 className="font-medium">¿Qué número miro?</h3>
            <p className="text-muted-foreground">{ELO_COPY.compare}</p>
          </section>
        </div>
      </DrawerContent>
    </Drawer>
  );
}
