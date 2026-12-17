"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Copy, Check, Download, Info } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { richText } from "@/i18n/rich-text";
import { cn } from "@/lib/utils";

function CopyValue({
  value,
  label,
  copyLabel,
}: {
  value: string;
  label: string;
  copyLabel: string;
}) {
  const t = useTranslations("scorekeeper.shortcut");
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    []
  );

  async function copy() {
    if (timerRef.current) clearTimeout(timerRef.current);
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setFailed(false);
      timerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
      setFailed(true);
    }
  }

  return (
    <div role="group" aria-label={label} className="space-y-2">
      <code className="block select-all break-all rounded-xl bg-muted p-3 font-mono text-[13px] tracking-[0.02em]">
        {value}
      </code>
      <Button
        type="button"
        variant="outline"
        onClick={copy}
        className="min-h-11 w-full touch-manipulation"
      >
        {copied ? (
          <>
            <Check aria-hidden="true" /> {t("copied")}
          </>
        ) : (
          <>
            <Copy aria-hidden="true" /> {copyLabel}
          </>
        )}
      </Button>
      <p role="status" className="min-h-4 text-xs text-foreground/80">
        {failed ? t("copyFailed") : copied ? t("readyToPaste") : null}
      </p>
    </div>
  );
}

function UrlBlock({ url, label }: { url: string; label: string }) {
  const t = useTranslations("scorekeeper.shortcut");
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium text-foreground/80">{label}</p>
      <CopyValue key={url} value={url} label={label} copyLabel={t("copyUrl")} />
    </div>
  );
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <h3 className="flex items-center gap-2 pt-1 text-[17px] font-extrabold">
      <span aria-hidden="true" className="grid size-[26px] shrink-0 place-items-center rounded-full bg-foreground text-[13px] text-background">
        {n}
      </span>
      {children}
    </h3>
  );
}

// Everyone downloads the same signed, token-free template. The personal token
// stays on this screen and is entered in Shortcuts during setup.
export function ShortcutSetupInstructions({
  token,
  scoreUrl,
  eventsUrl,
  optionsUrl,
}: {
  token: string;
  scoreUrl: string;
  eventsUrl: string;
  optionsUrl: string;
}) {
  const t = useTranslations("scorekeeper.shortcut");
  return (
    <div className="space-y-5">
      <section className="space-y-2">
        <Step n={1}>{t("step1")}</Step>
        <p className="text-muted-foreground">
          {t("tokenHint")}
        </p>
        <CopyValue
          key={token}
          value={token}
          label={t("tokenLabel")}
          copyLabel={t("copyToken")}
        />
      </section>

      <section className="space-y-3">
        <Step n={2}>{t("step2")}</Step>
        <a
          href="/shortcuts/Padelaso.shortcut"
          download="Padelaso.shortcut"
          className={cn(buttonVariants(), "min-h-11 w-full touch-manipulation")}
        >
          <Download aria-hidden="true" /> {t("add")}
        </a>
        <p className="text-muted-foreground">
          {t("addHint")}
        </p>
      </section>

      <p className="flex gap-2.5 rounded-[14px] bg-[#eef1ff] px-3 py-2.5 text-[13px] leading-relaxed text-muted-foreground dark:bg-muted">
        <Info className="mt-0.5 size-[18px] shrink-0" strokeWidth={2.4} aria-hidden="true" />
        {t("once")}
      </p>

      <details className="border-t-2 border-border">
        <summary className="disclosure">
          {t("help")}
        </summary>
        <div className="space-y-5 pt-2">
          <section className="space-y-1.5">
            <h4 className="font-medium">{t("updateTitle")}</h4>
            <p className="text-foreground/80">
              {t("updateHint")}
            </p>
          </section>
          <section className="space-y-1.5">
            <h4 className="font-medium">{t("watchTitle")}</h4>
            <p className="text-foreground/80">
              {t.rich("watchHint", richText)}
            </p>
          </section>
          <ManualShortcutInstructions
            scoreUrl={scoreUrl}
            eventsUrl={eventsUrl}
            optionsUrl={optionsUrl}
          />
        </div>
      </details>
    </div>
  );
}

function ManualShortcutInstructions({
  scoreUrl,
  eventsUrl,
  optionsUrl,
}: {
  scoreUrl: string;
  eventsUrl: string;
  optionsUrl: string;
}) {
  // The action and field names in these steps are the ones Shortcuts shows on
  // the iPhone; the messages keep them exactly as the app spells them.
  const t = useTranslations("scorekeeper.shortcut.manual");
  const heading = "text-xs font-medium uppercase tracking-wider text-foreground/80";
  return (
    <>
      <section className="space-y-2">
        <p className={heading}>{t("title")}</p>
        <ol className="list-decimal list-outside pl-5 space-y-1.5 text-foreground/80 marker:text-foreground/60">
          <li>{t.rich("create", richText)}</li>
          <li>{t.rich("menu", richText)}</li>
          <li>{t.rich("branches", richText)}</li>
        </ol>
      </section>

      <section className="space-y-2">
        <p className={heading}>{t("blueTitle")}</p>
        <ol className="list-decimal list-outside pl-5 space-y-2 text-foreground/80 marker:text-foreground/60">
          <li>
            {t.rich("blueRequest", richText)}
            <ul className="list-disc list-outside pl-5 mt-1 space-y-0.5">
              <li>{t.rich("blueMethod", richText)}</li>
              <li>{t.rich("blueHeaders", richText)}</li>
              <li>{t.rich("blueBody", richText)}</li>
            </ul>
          </li>
          <li>{t.rich("blueValue", richText)}</li>
          <li>{t.rich("blueShow", richText)}</li>
        </ol>
        <UrlBlock url={scoreUrl} label={t("scoreUrl")} />
      </section>

      <section className="space-y-1.5">
        <p className={heading}>{t("redTitle")}</p>
        <p className="text-foreground/80">{t.rich("redHint", richText)}</p>
      </section>

      <section className="space-y-2">
        <p className={heading}>{t("eventTitle")}</p>
        <p className="text-foreground/80">{t("eventHint")}</p>
        <ol className="list-decimal list-outside pl-5 space-y-2 text-foreground/80 marker:text-foreground/60">
          <li>{t.rich("eventOptions", richText)}</li>
          <li>{t.rich("eventOptionsCheck", richText)}</li>
          <li>{t.rich("eventPick", richText)}</li>
          <li>{t.rich("eventVariable", richText)}</li>
          <li>{t.rich("playerPick", richText)}</li>
          <li>{t.rich("playerVariable", richText)}</li>
          <li>{t.rich("eventRequest", richText)}</li>
          <li>{t.rich("eventResult", richText)}</li>
        </ol>
        <UrlBlock url={optionsUrl} label={t("optionsUrl")} />
        <UrlBlock url={eventsUrl} label={t("eventsUrl")} />
      </section>

      <section className="space-y-2">
        <p className={heading}>{t("watchTitle")}</p>
        <ol className="list-decimal list-outside pl-5 space-y-1.5 text-foreground/80 marker:text-foreground/60">
          <li>{t.rich("watchShow", richText)}</li>
          <li>{t.rich("watchComplication", richText)}</li>
          <li>{t.rich("watchFinish", richText)}</li>
        </ol>
      </section>

      <p className="text-xs text-foreground/80 border-t border-border pt-3">
        {t.rich("extras", richText)}
      </p>
    </>
  );
}
