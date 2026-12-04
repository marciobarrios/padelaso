"use client";

import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

// A link styled as a button. buttonVariants comes from a client module, so a
// server component can't call it; Button with render={<Link />} would make
// Base UI treat the link as a button.
export function HomeLink({ children }: { children: React.ReactNode }) {
  return (
    <Link className={buttonVariants({ size: "lg" })} href="/">
      {children}
    </Link>
  );
}
