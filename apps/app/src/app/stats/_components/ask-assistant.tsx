"use client";

import { useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

// Both prefill links are undocumented and may stop working; the copy button
// below keeps the entry point useful if they do. The app can't tell which
// assistant is connected, so each link sits next to its own connection guide.
const ASSISTANTS = [
  { name: "ChatGPT", prefill: "https://chatgpt.com/?q=", guide: "https://padelaso.com/asistentes/chatgpt" },
  { name: "Claude", prefill: "https://claude.ai/new?q=", guide: "https://padelaso.com/asistentes/claude" },
];

export function AskAssistant() {
  const t = useTranslations("stats.askAssistant");
  // Fixed on purpose (only its language varies): the assistant receives this
  // URL as soon as the user taps, so it carries no group, player or score
  // data. The connected Padelaso tools resolve the group in the chat
  // (plans/mcp-richer-experiences.md, item 3).
  const prompt = t("prompt");
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  }

  return (
    <Card>
      <CardContent className="p-4 space-y-4">
        <div className="space-y-1">
          <h2 className="font-heading font-bold">{t("title")}</h2>
          <p className="text-sm text-muted-foreground">
            {t("intro")}
          </p>
        </div>

        <ul className="grid gap-3 sm:grid-cols-2">
          {ASSISTANTS.map((assistant) => (
            <li key={assistant.name} className="space-y-2">
              <a
                href={`${assistant.prefill}${encodeURIComponent(prompt)}`}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(buttonVariants({ variant: "secondary" }), "min-h-11 w-full touch-manipulation")}
              >
                {t("analyzeWith", { assistant: assistant.name })}
                <ExternalLink aria-hidden="true" />
                <span className="sr-only"> {t("newTab")}</span>
              </a>
              <a
                href={assistant.guide}
                target="_blank"
                rel="noopener noreferrer"
                className="block text-center text-sm underline underline-offset-4"
              >
                {t("howToConnect", { assistant: assistant.name })}
              </a>
            </li>
          ))}
        </ul>

        <div className="space-y-2 border-t border-border pt-4">
          <p className="text-xs text-muted-foreground">
            {t("copyHint")}
          </p>
          <p className="rounded-md bg-muted p-3 text-sm select-all">{prompt}</p>
          <Button
            type="button"
            variant="outline"
            onClick={() => void copy()}
            className="min-h-11 w-full touch-manipulation"
          >
            {status === "copied" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            {status === "copied" ? t("copied") : t("copy")}
          </Button>
          <p role="status" className="min-h-4 text-xs text-muted-foreground">
            {status === "copied" && t("copiedStatus")}
            {status === "failed" && t("copyFailed")}
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
