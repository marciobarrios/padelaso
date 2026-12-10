"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pause, Play, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Dithering } from "@paper-design/shaders-react";
import { WRAPPED_DITHER, type WrappedColor } from "@padelaso/domain/wrapped-palette";
import { cn } from "@/lib/utils";

/** How long a slide stays before the next, unless paused. */
export const SLIDE_MS = 7000;

/** A press longer than this pauses instead of moving on. */
const HOLD_MS = 250;

export interface StorySlide {
  key: string;
  color: WrappedColor;
  content: ReactNode;
  /** Under the content: the share button and links. Taps on it don't move the story. */
  footer?: ReactNode;
}

interface WrappedStoryProps {
  title: string;
  /** «De momento · Datos hasta el 10 de diciembre» or «Definitivo». */
  edition: string;
  slides: StorySlide[];
  /** Where «Cerrar» goes. */
  closeHref: string;
  /** Pauses the story while something on top of it (the share sheet) is open. */
  held?: boolean;
}

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(change: () => void) {
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
}

function usePrefersReducedMotion() {
  return useSyncExternalStore(subscribeReducedMotion, () => window.matchMedia(REDUCED_MOTION).matches, () => false);
}

/**
 * The Wrapped as a full-screen story (MAR-496): tap the right side for the
 * next slide and the left for the previous, hold to pause, progress bars on
 * top. Arrow keys move, Space pauses, Escape closes. With «reduce motion» the
 * story doesn't move on by itself and the bars don't animate.
 */
export function WrappedStory({ title, edition, slides, closeHref, held = false }: WrappedStoryProps) {
  const t = useTranslations("wrapped.story");
  const router = useRouter();
  const reducedMotion = usePrefersReducedMotion();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [holding, setHolding] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const pressedAt = useRef<number | null>(null);
  const last = slides.length - 1;
  const slide = slides[Math.min(index, last)];
  const running = !reducedMotion && !paused && !holding && !held && !hidden && index < last;

  const clock = useRef(0);
  const go = useCallback(
    (step: number) => {
      setIndex((current) => Math.max(0, Math.min(last, current + step)));
      clock.current = 0;
      setElapsed(0);
    },
    [last],
  );

  useEffect(() => {
    const visibility = () => setHidden(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", visibility);
    return () => document.removeEventListener("visibilitychange", visibility);
  }, []);

  // The current slide's clock: advances while running, moves on when full.
  useEffect(() => {
    if (!running) return;
    let frame = 0;
    let previous = performance.now();
    const tick = (now: number) => {
      clock.current += now - previous;
      previous = now;
      if (clock.current >= SLIDE_MS) {
        go(1);
        return;
      }
      setElapsed(clock.current);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [running, index, go]);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (held || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      // Keys typed into a control (a button's Space) keep their own meaning.
      const target = event.target as HTMLElement | null;
      const inControl = target?.closest("button, a, input, [role='radio']") && !target.closest("[data-story-zone]");
      if (event.key === "ArrowRight") go(1);
      else if (event.key === "ArrowLeft") go(-1);
      else if (event.key === "Escape") router.push(closeHref);
      else if (event.key === " " && !inControl) setPaused((value) => !value);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, [go, router, closeHref, held]);

  const press = (event: React.PointerEvent) => {
    pressedAt.current = event.timeStamp;
    setHolding(true);
  };
  const release = (event: React.PointerEvent, step: number) => {
    const at = pressedAt.current;
    pressedAt.current = null;
    setHolding(false);
    // A short tap moves; a long press was a pause and does nothing else.
    if (at !== null && event.timeStamp - at < HOLD_MS) go(step);
  };
  const cancel = () => {
    pressedAt.current = null;
    setHolding(false);
  };
  const zone = (step: number) => ({
    "data-story-zone": true,
    onPointerDown: press,
    onPointerUp: (event: React.PointerEvent) => release(event, step),
    onPointerLeave: cancel,
    onPointerCancel: cancel,
    onContextMenu: (event: React.MouseEvent) => event.preventDefault(),
    // Keyboard and screen readers: a click without a pointer press.
    onClick: (event: React.MouseEvent) => {
      if (event.detail === 0) go(step);
    },
  });

  const zoneClass =
    "h-full cursor-default focus-visible:outline-2 focus-visible:-outline-offset-8 focus-visible:outline-[var(--story-fg)]";
  // The last slide doesn't move on, so its bar would stay empty and look like another slide.
  const progress = reducedMotion || index === last ? 1 : Math.min(1, elapsed / SLIDE_MS);
  const style = { "--story-bg": slide.color.background, "--story-fg": slide.color.text } as React.CSSProperties;

  return (
    // Above the app's floating controls (the theme switcher is z-50).
    <div data-wrapped-story className="fixed inset-0 z-[60] flex justify-center bg-black font-story" style={style}>
      <div
        role="region"
        aria-roledescription={t("roleStory")}
        aria-label={title}
        className={cn(
          "relative flex h-dvh w-full max-w-[min(100vw,calc(100dvh*9/16))] flex-col overflow-hidden select-none",
          "bg-[var(--story-bg)] text-[var(--story-fg)] motion-safe:transition-colors motion-safe:duration-300",
          "sm:my-auto sm:h-[min(100dvh,56rem)] sm:rounded-3xl",
        )}
      >
        {/* The slide's colour fading into its second one through a dithered grain; the share image is a still of it. */}
        <Dithering
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 size-full"
          colorBack={slide.color.background}
          colorFront={slide.color.front}
          {...WRAPPED_DITHER}
          speed={reducedMotion ? 0 : WRAPPED_DITHER.speed}
        />

        <div className="relative z-20 px-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <div className="flex gap-1" aria-hidden="true">
            {slides.map((item, i) => (
              <div key={item.key} className="h-1 flex-1 overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--story-fg)_30%,transparent)]">
                <div
                  className="h-full rounded-full bg-[var(--story-fg)]"
                  style={{ width: `${i < index ? 100 : i === index ? progress * 100 : 0}%` }}
                />
              </div>
            ))}
          </div>
          <div className="mt-3 flex items-center gap-2">
            <p className="min-w-0 flex-1 text-sm font-bold leading-tight">
              <span aria-hidden="true">🎾 </span>Padelaso
              <span className="block font-medium">{edition}</span>
            </p>
            <button
              type="button"
              onClick={() => setPaused((value) => !value)}
              aria-pressed={paused}
              aria-label={paused ? t("play") : t("pause")}
              className="grid size-11 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--story-fg)]"
            >
              {paused ? <Play className="size-5" aria-hidden="true" /> : <Pause className="size-5" aria-hidden="true" />}
            </button>
            <Link
              href={closeHref}
              aria-label={t("close")}
              className="grid size-11 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--story-fg)]"
            >
              <X className="size-6" aria-hidden="true" />
            </Link>
          </div>
        </div>

        {/* Tap zones under the content: the left third goes back, the rest forward. */}
        <div className="absolute inset-0 z-0 flex">
          <button type="button" aria-label={t("previous")} disabled={index === 0} className={cn(zoneClass, "w-1/3")} {...zone(-1)} />
          <button type="button" aria-label={t("next")} disabled={index === last} className={cn(zoneClass, "flex-1")} {...zone(1)} />
        </div>

        {/* Stays mounted, so screen readers hear each new slide. Taps on it work
            like the zones; a tall slide scrolls (the browser cancels the tap). */}
        <section
          aria-roledescription={t("roleSlide")}
          aria-label={t("slideLabel", { current: index + 1, total: slides.length })}
          aria-live="polite"
          className="relative z-10 flex min-h-0 flex-1 flex-col overflow-y-auto px-6 py-4"
          onPointerDown={press}
          onPointerUp={(event) => {
            const { left, width } = event.currentTarget.getBoundingClientRect();
            release(event, event.clientX < left + width / 3 ? -1 : 1);
          }}
          onPointerLeave={cancel}
          onPointerCancel={cancel}
          onContextMenu={(event) => event.preventDefault()}
        >
          <div key={slide.key} className="my-auto motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-300">
            {slide.content}
          </div>
        </section>

        {slide.footer && (
          <div className="relative z-20 px-6 pb-[max(1.25rem,env(safe-area-inset-bottom))]">{slide.footer}</div>
        )}
      </div>
    </div>
  );
}
