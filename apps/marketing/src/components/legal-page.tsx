import type { ReactNode } from "react";
import { GuideTopBar } from "@/app/[locale]/assistants/guide-parts";

const headings = {
  2: "font-pixel text-2xl leading-tight tracking-tight",
  3: "font-pixel text-xl leading-tight tracking-tight",
};

/** Page shell of the legal texts: back link, title, last-updated date and intro. */
export function LegalPage({
  title,
  updated,
  intro,
  children,
}: {
  title: string;
  updated: string;
  intro: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto max-w-3xl px-5 py-10 text-ink sm:px-8 sm:py-16">
      <GuideTopBar />
      <article className="mt-8 space-y-10 text-base leading-relaxed">
        <header className="space-y-4">
          <h1 className="font-pixel text-4xl leading-tight tracking-tight sm:text-5xl">{title}</h1>
          <p className="text-sm text-ink-soft">{updated}</p>
          <p>{intro}</p>
        </header>
        {children}
      </article>
    </main>
  );
}

/** A titled section, labelled by its heading so it shows up as a landmark. */
export function LegalSection({
  id,
  heading,
  level = 2,
  children,
}: {
  id: string;
  heading: string;
  level?: 2 | 3;
  children: ReactNode;
}) {
  const Heading = level === 2 ? "h2" : "h3";
  return (
    <section aria-labelledby={id} className="space-y-4">
      <Heading id={id} className={headings[level]}>{heading}</Heading>
      {children}
    </section>
  );
}

export function LegalList({ children }: { children: ReactNode }) {
  return <ul className="list-disc space-y-3 pl-6">{children}</ul>;
}
