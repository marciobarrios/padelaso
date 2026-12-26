/** The database refuses a match played more than a year ago; a day less keeps clear of that edge. */
export const MAX_DAYS_AGO = 364;

const DAY = 86_400_000;

/** `date`'s day on this phone's calendar, as midnight UTC: days there are always 24 hours apart. */
const calendarDay = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());

/** Calendar days from `date`'s day to today, on this phone's calendar; negative when it's still to come. */
export function daysFromToday(date: Date, today = new Date()) {
  return Math.round((calendarDay(today) - calendarDay(date)) / DAY);
}

/** Days since a match was played: never negative. */
export function daysSince(date: Date, today = new Date()) {
  return Math.max(0, daysFromToday(date, today));
}

/** A day `daysAgo` before now, at the current time, so ordering among today's matches stays the recording order. */
export function dayAgo(daysAgo: number) {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  return date;
}

/** How many months before this one the day `daysAgo` days ago falls in; negative after it. */
export function monthsSince(daysAgo: number, today = new Date()) {
  const day = new Date(calendarDay(today) - daysAgo * DAY);
  return (today.getFullYear() - day.getUTCFullYear()) * 12 + today.getMonth() - day.getUTCMonth();
}

/** A day in the calendar: `date` is midnight UTC, so format it in UTC; `daysAgo` is negative in the future. */
export type CalendarDay = { date: Date; daysAgo: number };

/**
 * The month `monthsAgo` months before this one, in weeks of seven, with null
 * for the cells outside it. Weeks start on `firstWeekday` (0 is Sunday).
 */
export function monthWeeks(monthsAgo: number, firstWeekday: number, today = new Date()) {
  const year = today.getFullYear();
  const month = today.getMonth() - monthsAgo;
  const blanks = (new Date(Date.UTC(year, month, 1)).getUTCDay() - firstWeekday + 7) % 7;
  const length = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const weeks: (CalendarDay | null)[][] = [];
  for (let cell = 0; cell < Math.ceil((blanks + length) / 7) * 7; cell++) {
    if (cell % 7 === 0) weeks.push([]);
    const day = cell - blanks + 1;
    const date = new Date(Date.UTC(year, month, day));
    weeks[weeks.length - 1].push(
      day < 1 || day > length ? null : { date, daysAgo: (calendarDay(today) - date.getTime()) / DAY },
    );
  }
  return weeks;
}
