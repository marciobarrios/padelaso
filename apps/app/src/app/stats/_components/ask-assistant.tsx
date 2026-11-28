"use client";

import { useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

// Fixed on purpose: the assistant receives this URL as soon as the user taps,
// so it carries no group, player or score data. The connected Padelaso tools
// resolve the group in the chat (plans/mcp-richer-experiences.md, item 3).
export const ASSISTANT_PROMPT =
  "Usa Padelaso para analizar mi grupo de pádel. Si tengo más de un grupo, pregúntame cuál.";

const query = encodeURIComponent(ASSISTANT_PROMPT);

// Both prefill links are undocumented and may stop working; the copy button
// below keeps the entry point useful if they do. The app can't tell which
// assistant is connected, so each link sits next to its own connection guide.
const ASSISTANTS = [
  { name: "ChatGPT", href: `https://chatgpt.com/?q=${query}`, guide: "https://padelaso.com/asistentes/chatgpt" },
  { name: "Claude", href: `https://claude.ai/new?q=${query}`, guide: "https://padelaso.com/asistentes/claude" },
];

export function AskAssistant() {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(ASSISTANT_PROMPT);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  }

  return (
    <Card>
      <CardContent className="p-4 space-y-4">
        <div className="space-y-1">
          <h2 className="font-heading font-bold">Pregúntale a tu asistente</h2>
          <p className="text-sm text-muted-foreground">
            Si conectaste Padelaso a ChatGPT o Claude, pídele que analice tu grupo:
            rachas, parejas, rivales y más.
          </p>
        </div>

        <ul className="grid gap-3 sm:grid-cols-2">
          {ASSISTANTS.map((assistant) => (
            <li key={assistant.name} className="space-y-2">
              <a
                href={assistant.href}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(buttonVariants({ variant: "secondary" }), "min-h-11 w-full touch-manipulation")}
              >
                Analizar con {assistant.name}
                <ExternalLink aria-hidden="true" />
                <span className="sr-only"> (se abre en otra pestaña)</span>
              </a>
              <a
                href={assistant.guide}
                target="_blank"
                rel="noopener noreferrer"
                className="block text-center text-sm underline underline-offset-4"
              >
                Cómo conectar {assistant.name}
              </a>
            </li>
          ))}
        </ul>

        <div className="space-y-2 border-t border-border pt-4">
          <p className="text-xs text-muted-foreground">
            Si no se rellena sola, copia la pregunta y pégala en el chat:
          </p>
          <p className="rounded-md bg-muted p-3 text-sm select-all">{ASSISTANT_PROMPT}</p>
          <Button
            type="button"
            variant="outline"
            onClick={() => void copy()}
            className="min-h-11 w-full touch-manipulation"
          >
            {status === "copied" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            {status === "copied" ? "Copiada" : "Copiar pregunta"}
          </Button>
          <p role="status" className="min-h-4 text-xs text-muted-foreground">
            {status === "copied" && "Pregunta copiada. Pégala en tu asistente."}
            {status === "failed" && "No se pudo copiar. Selecciona la pregunta y cópiala a mano."}
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
