"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import * as Sentry from "@sentry/nextjs";
import { useTranslations } from "next-intl";
import { DEFAULT_SPOTS, MAX_COURT_NUMBER, MAX_PLACE_LENGTH, MAX_SPOTS } from "@padelaso/domain/scheduled-matches";
import type { GroupId, ScheduledMatch } from "@padelaso/domain/types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { invalidate, keys } from "@/lib/supabase-hooks";
import { saveScheduledMatch } from "@/lib/supabase-mutations";

interface ScheduleMatchDialogProps {
  groupId: GroupId;
  /** The match being edited; none to propose one. */
  match?: ScheduledMatch;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Editing: asks to cancel the match. */
  onCancelMatch?: () => void;
  /** Shown under the form, and not saved with it. */
  children?: ReactNode;
}

/** Proposes a match, or edits one. Day and time are the device's own. */
export function ScheduleMatchDialog(props: ScheduleMatchDialogProps) {
  const t = useTranslations("matches.upcoming");
  // Closing mid-save would let a reopened form start a second save.
  const [saving, setSaving] = useState(false);
  return (
    <Dialog open={props.open} onOpenChange={(next) => !saving && props.onOpenChange(next)}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{props.match ? t("edit") : t("propose")}</DialogTitle>
        </DialogHeader>
        <ScheduleMatchForm {...props} saving={saving} setSaving={setSaving} />
        {props.children && (
          <fieldset disabled={saving} className="min-w-0">
            {props.children}
          </fieldset>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ScheduleMatchForm({
  groupId,
  match,
  onOpenChange,
  onCancelMatch,
  saving,
  setSaving,
}: ScheduleMatchDialogProps & { saving: boolean; setSaving: (saving: boolean) => void }) {
  const t = useTranslations("matches.upcoming.form");
  const matches = useTranslations("matches");
  const common = useTranslations("common");
  const [initial] = useState(() => localFields(match ? new Date(match.startsAt) : tomorrowEvening()));
  const [spots, setSpots] = useState(String(match?.spots ?? DEFAULT_SPOTS));
  const [problem, setProblem] = useState<"past" | "saveFailed" | null>(null);

  // The browser checks the required fields and their limits before this runs.
  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim();
    // A match that already started keeps its time while its place or court is corrected.
    const sameTime = match && text("day") === initial.day && text("time") === initial.time;
    // Without an offset, the date is read in the device's time zone.
    const startsAt = new Date(sameTime ? match.startsAt : `${text("day")}T${text("time")}`);
    if (!sameTime && !(startsAt.getTime() > Date.now())) {
      setProblem("past");
      return;
    }
    setSaving(true);
    setProblem(null);
    try {
      await saveScheduledMatch({
        groupId,
        id: match?.id,
        details: {
          startsAt: startsAt.toISOString(),
          place: text("place") || null,
          courtNumber: text("court") ? Number(text("court")) : null,
          spots: Number(text("spots")),
        },
      });
      onOpenChange(false);
    } catch (error) {
      Sentry.captureException(error, { tags: { operation: "save-scheduled-match" } });
      setProblem("saveFailed");
    } finally {
      setSaving(false);
      // Also after a failure: someone may have cancelled it meanwhile.
      void invalidate(keys.upcomingMatches(groupId));
    }
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit} onChange={() => setProblem(null)}>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t("day")}>
          <Input type="date" name="day" required defaultValue={initial.day} />
        </Field>
        <Field label={t("time")}>
          <Input type="time" name="time" required defaultValue={initial.time} />
        </Field>
      </div>
      <Field label={t("place")}>
        <Input name="place" maxLength={MAX_PLACE_LENGTH} defaultValue={match?.place ?? ""} autoComplete="off" />
      </Field>
      <div className="grid grid-cols-2 items-end gap-3">
        <Field label={t("court")}>
          <Input type="number" inputMode="numeric" name="court" min={1} max={MAX_COURT_NUMBER} defaultValue={match?.courtNumber ?? ""} />
        </Field>
        <Field label={t("spots")}>
          <Input
            type="number"
            inputMode="numeric"
            name="spots"
            required
            min={1}
            max={MAX_SPOTS}
            value={spots}
            onChange={(e) => setSpots(e.target.value)}
          />
        </Field>
      </div>
      <p aria-live="polite" className="text-sm text-muted-foreground empty:hidden">
        {match && spots !== "" && Number(spots) < match.players.length && t("fewerSpots")}
      </p>
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem === "past" ? t("past") : common("saveFailed")}
        </p>
      )}
      <Button type="submit" disabled={saving} className="w-full">
        {match ? matches("saveChanges") : t("submit")}
      </Button>
      {match && (
        <Button type="button" variant="outline" disabled={saving} className="w-full text-destructive" onClick={onCancelMatch}>
          {matches("upcoming.cancel.title")}
        </Button>
      )}
    </form>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block min-w-0 space-y-1.5 text-sm font-medium">
      <span className="block">{label}</span>
      {children}
    </label>
  );
}

function tomorrowEvening() {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  date.setHours(20, 0, 0, 0);
  return date;
}

/** The date in the device's time zone, as date and time inputs take it. */
function localFields(date: Date) {
  const two = (value: number) => String(value).padStart(2, "0");
  return {
    day: `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`,
    time: `${two(date.getHours())}:${two(date.getMinutes())}`,
  };
}
