"use client";

import { useEffect, useState } from "react";

type Entry = { id: string; label: string };

const sectionHeadings = ".l-prose > section > h2[id]";

/**
 * The rail beside a reading page: its sections, read from the article once
 * the page loads, with the one being read marked. Hidden on narrow screens.
 */
export function DocContents({ label }: { label: string }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [active, setActive] = useState<string>();

  useEffect(() => {
    const article = document.querySelector(".l-prose");
    const headings = [...document.querySelectorAll<HTMLElement>(sectionHeadings)];
    // The list comes from the DOM, which only exists here.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEntries(headings.map((heading) => ({ id: heading.id, label: heading.textContent ?? "" })));

    let frame = 0;
    function update() {
      frame = 0;
      // The last section whose heading has passed the top third of the screen.
      // Once the text's end is on screen, the last section, which may be too
      // short to ever reach that line.
      const line = window.innerHeight / 3;
      const ended = (article?.getBoundingClientRect().bottom ?? Infinity) < window.innerHeight;
      const current = ended
        ? headings.at(-1)
        : headings.filter((heading) => heading.getBoundingClientRect().top < line).at(-1);
      setActive(current?.id);
    }
    function onScroll() {
      if (!frame) frame = window.requestAnimationFrame(update);
    }
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <nav className="l-contents" aria-label={label}>
      <p className="l-kicker">{label}</p>
      <ol>
        {entries.map((entry) => (
          <li key={entry.id}>
            <a href={`#${entry.id}`} aria-current={entry.id === active ? "location" : undefined}>
              {entry.label}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
