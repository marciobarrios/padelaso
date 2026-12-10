import type { ReactNode } from "react";
import { GeistSans } from "geist/font/sans";

/** The Wrapped story uses Geist Sans in bold, as its share images (MAR-496, MAR-497). */
export default function WrappedLayout({ children }: { children: ReactNode }) {
  return <div className={GeistSans.variable}>{children}</div>;
}
