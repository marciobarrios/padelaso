"use client";

import { isLocale, type Locale } from "@padelaso/i18n";
import { X } from "lucide-react";
import { useSyncExternalStore } from "react";
import { Link } from "@/i18n/navigation";

const storageKey = "padelaso-language-suggestion";
const listeners = new Set<() => void>();
let hiddenForThisView = false;

/** The first language in the browser's list that the site supports, if any. */
function browserLocale(): Locale | undefined {
  for (const tag of navigator.languages ?? [navigator.language]) {
    const language = tag.split(/[-_]/)[0]?.toLowerCase();
    if (isLocale(language)) return language;
  }
  return undefined;
}

function isDismissed() {
  try {
    return window.localStorage.getItem(storageKey) === "dismissed";
  } catch {
    return false;
  }
}

function dismiss() {
  try {
    window.localStorage.setItem(storageKey, "dismissed");
  } catch {
    // Without storage it only hides for this page view.
  }
  hiddenForThisView = true;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const handleStorage = (event: StorageEvent) => {
    if (event.key === storageKey) listener();
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

/**
 * A dismissible note, written in the suggested language, for visitors whose
 * browser prefers another supported language than the page's. It never
 * redirects, so shared links and search results keep their language.
 */
export function LanguageSuggestion({
  pageLocale,
  suggestions,
}: {
  pageLocale: Locale;
  /** The note in each language other than the page's. */
  suggestions: Partial<Record<Locale, { text: string; action: string; dismiss: string }>>;
}) {
  const target = useSyncExternalStore(
    subscribe,
    () => {
      if (hiddenForThisView || isDismissed()) return undefined;
      const language = browserLocale();
      return language !== pageLocale ? language : undefined;
    },
    () => undefined,
  );

  const suggestion = target && suggestions[target];
  if (!target || !suggestion) return null;
  const { text, action, dismiss: dismissLabel } = suggestion;

  return (
    <aside
      lang={target}
      aria-label={text}
      className="fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-md items-center gap-3 rounded-sm border-2 border-button-border bg-card py-2 pr-2 pl-4 text-sm text-ink shadow-[5px_5px_0_var(--color-orange)]"
    >
      <p className="m-0 flex-1">
        {text}{" "}
        <Link
          href="/"
          locale={target}
          hrefLang={target}
          onClick={dismiss}
          className="font-[750] underline underline-offset-4 focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-focus"
        >
          {action}
        </Link>
      </p>
      <button
        type="button"
        onClick={dismiss}
        aria-label={dismissLabel}
        title={dismissLabel}
        className="grid size-11 flex-none cursor-pointer place-items-center rounded-full text-ink-soft hover:bg-line hover:text-ink focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        <X aria-hidden="true" size={18} strokeWidth={2.4} />
      </button>
    </aside>
  );
}
