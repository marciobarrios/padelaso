"use client";

import { Check, Copy } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

export function CopyUrl({ url }: { url: string }) {
  const t = useTranslations("common.copyUrl");
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  }

  return (
    <div className="l-copyurl">
      <div className="l-copyurl-box">
        <code>{url}</code>
        <button type="button" onClick={() => void copy()}>
          {status === "copied" ? <Check aria-hidden="true" size={18} strokeWidth={2.75} /> : <Copy aria-hidden="true" size={18} strokeWidth={2.5} />}
          {status === "copied" ? t("copied") : t("copy")}
        </button>
      </div>
      <p role="status" className="l-note">
        {status === "copied" && t("copiedStatus")}
        {status === "failed" && t("failed")}
      </p>
    </div>
  );
}
