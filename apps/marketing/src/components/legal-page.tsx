import type { ReactNode } from "react";
import { DocPage } from "@/app/[locale]/_landing/doc-page";

/** Page shell of the legal texts: title, last-updated date and intro, then the sections. */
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
    <DocPage title={title} lead={intro} updated={updated}>
      {children}
    </DocPage>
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
    <section aria-labelledby={id}>
      <Heading id={id}>{heading}</Heading>
      {children}
    </section>
  );
}

export function LegalList({ children }: { children: ReactNode }) {
  return <ul>{children}</ul>;
}
