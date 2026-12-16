"use client";

import type { ReactNode } from "react";
import { Info } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";

type HowItWorksSection = "points" | "elo";

/** «¿Cómo funciona?» (MAR-236 §7), opened from every ⓘ and scrolled to `section`. */
export function HowItWorksSheet({
  section,
  label,
  children,
}: {
  section: HowItWorksSection;
  label: string;
  /** Text trigger; an ⓘ icon button when omitted. */
  children?: ReactNode;
}) {
  const t = useTranslations("stats.howItWorks");
  const seasons = useTranslations("seasons");
  const elo = useTranslations("elo");
  return (
    <Drawer
      onAnimationEnd={(open) => {
        if (!open) return;
        // Scroll only the text: scrollIntoView would also scroll the sheet and leave a gap below it.
        const target = document.getElementById(`how-it-works-${section}`);
        const list = target?.closest<HTMLElement>("[data-how-it-works-list]");
        if (target && list) list.scrollTop += target.getBoundingClientRect().top - list.getBoundingClientRect().top;
      }}
    >
      <DrawerTrigger asChild>
        {children ? (
          <button
            type="button"
            aria-label={label}
            className="inline-flex min-h-11 items-center gap-1 rounded-full px-2 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {children}
            <Info className="size-3" aria-hidden="true" />
          </button>
        ) : (
          <button
            type="button"
            aria-label={label}
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <Info className="size-4" aria-hidden="true" />
          </button>
        )}
      </DrawerTrigger>
      <DrawerContent className="overflow-y-hidden">
        <DrawerHeader>
          <DrawerTitle>{t("title")}</DrawerTitle>
        </DrawerHeader>
        <div data-how-it-works-list className="min-h-0 flex-1 space-y-6 overflow-y-auto px-4 pb-6 text-sm leading-relaxed">
          <section id="how-it-works-points" aria-labelledby="how-it-works-points-title" className="space-y-2">
            <h3 id="how-it-works-points-title" className="font-heading font-semibold">{t("points")}</h3>
            <p>{elo("pointsExplainer")}</p>
            <p>{seasons("tiebreakExplainer")}</p>
            <p className="text-muted-foreground">{seasons("highlightsDontCount")}</p>
          </section>
          <section id="how-it-works-elo" aria-labelledby="how-it-works-elo-title" className="space-y-2">
            <h3 id="how-it-works-elo-title" className="font-heading font-semibold">{t("elo")}</h3>
            <p>{elo("explainer")}</p>
            <p>{elo("calibration")}</p>
            <p className="text-muted-foreground">{elo("factorHelp")}</p>
          </section>
          <section aria-labelledby="how-it-works-compare-title" className="space-y-2">
            <h3 id="how-it-works-compare-title" className="font-heading font-semibold">{t("compare")}</h3>
            <p>{elo("compare")}</p>
            <table className="w-full text-left text-xs">
              <thead className="text-muted-foreground">
                <tr>
                  <th scope="col" className="py-1 pr-2 font-medium"><span className="sr-only">{t("number")}</span></th>
                  <th scope="col" className="py-1 pr-2 font-medium">{t("measures")}</th>
                  <th scope="col" className="py-1 font-medium">{t("resets")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                <tr>
                  <th scope="row" className="py-1.5 pr-2 font-medium">{t("points")}</th>
                  <td className="py-1.5 pr-2">{t("pointsMeasures")}</td>
                  <td className="py-1.5">{t("pointsResets")}</td>
                </tr>
                <tr>
                  <th scope="row" className="py-1.5 pr-2 font-medium">{t("elo")}</th>
                  <td className="py-1.5 pr-2">{t("eloMeasures")}</td>
                  <td className="py-1.5">{t("eloResets")}</td>
                </tr>
                <tr>
                  <th scope="row" className="py-1.5 pr-2 font-medium">{t("winRate")}</th>
                  <td className="py-1.5 pr-2">{t("winRateMeasures")}</td>
                  <td className="py-1.5">{t("winRateResets")}</td>
                </tr>
              </tbody>
            </table>
          </section>
        </div>
      </DrawerContent>
    </Drawer>
  );
}
