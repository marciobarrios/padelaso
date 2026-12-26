"use client";

import { useEffect, useState, type ReactNode } from "react";
import { SWRConfig } from "swr";
import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { onWriteFailure, waitForWrites, type FailureNotice } from "@/lib/optimistic";

/** Reads wait for optimistic writes in flight, and a failed write says so (lib/optimistic). */
export function OptimisticProvider({ children }: { children: ReactNode }) {
  return (
    <SWRConfig value={{ use: [waitForWrites] }}>
      {children}
      <WriteFailureNotice />
    </SWRConfig>
  );
}

function WriteFailureNotice() {
  const t = useTranslations("common");
  const upcoming = useTranslations("matches.upcoming");
  const [shown, setShown] = useState(0);
  const [notice, setNotice] = useState<FailureNotice>("saveFailed");
  useEffect(() => onWriteFailure((reason) => {
    setNotice(reason);
    setShown(Date.now());
  }), []);
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => setShown(0), 6000);
    return () => clearTimeout(timer);
  }, [shown]);
  return (
    <div role="alert" className="pointer-events-none fixed inset-x-3 bottom-[calc(6.5rem+env(safe-area-inset-bottom))] z-50 mx-auto max-w-md">
      {shown > 0 && (
        <div className="pointer-events-auto flex items-center gap-2 rounded-[14px] border-[3px] border-line bg-[#ffd0e6] py-1 pr-1 pl-4 text-sm font-semibold text-ink shadow-print">
          <p className="min-w-0 flex-1">{notice === "alreadyRecorded" ? upcoming("alreadyRecorded") : t("saveFailed")}</p>
          <button
            type="button"
            onClick={() => setShown(0)}
            aria-label={t("close")}
            className="grid size-11 shrink-0 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-ring"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>
      )}
    </div>
  );
}
