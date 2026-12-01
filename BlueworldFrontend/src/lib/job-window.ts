import { useEffect, useState } from "react";

/**
 * Job open/close window. Values are either "YYYY-MM-DD" or "YYYY-MM-DDTHH:MM", read as Lagos time (UTC+1, no DST).
 * A date alone opens at 00:00 and closes at the END of that day, so "closes 5 Dec" still accepts applications on 5 Dec.
 */
const LAGOS = "+01:00";

function toMs(value: string | null | undefined, endOfDay: boolean): number | null {
  const v = (value ?? "").trim();
  if (!v) return null;
  const full = v.length <= 10 ? `${v}T${endOfDay ? "23:59:59" : "00:00:00"}` : v.length === 16 ? `${v}:00` : v;
  const ms = Date.parse(`${full}${LAGOS}`);
  return Number.isNaN(ms) ? null : ms;
}

export type JobState = "scheduled" | "open" | "closed";

export function jobState(job: { postedAt?: string | null; closesAt?: string | null }, now: number = Date.now()): JobState {
  const opens = toMs(job.postedAt, false);
  const closes = toMs(job.closesAt, true);
  if (opens !== null && now < opens) return "scheduled";
  if (closes !== null && now > closes) return "closed";
  return "open";
}

/** Ticks so a role disappears on time even if the page stays open (and cached data is not refetched). */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function formatWindow(value: string): string {
  return value.length > 10 ? value.replace("T", " ") : value;
}

const DAY_MS = 86_400_000;

export interface ClosingInfo {
  /** Short badge text, e.g. "5 days left", "Closes in 3 hours". Empty until the page has loaded in the browser (the time-dependent part). */
  left: string;
  /** Fixed text that never depends on the clock, e.g. "Open for 14 days · closes Sat, 5 Dec 2026". */
  detail: string;
  /** True in the last 3 days, so the badge can stand out. */
  urgent: boolean;
}

function lagosDate(ms: number, withTime: boolean): string {
  const opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" };
  if (withTime) Object.assign(opts, { hour: "numeric", minute: "2-digit" });
  return new Intl.DateTimeFormat("en-GB", opts).format(new Date(ms));
}

/**
 * What an applicant should read about how long a role stays open.
 * Pass `now = null` while rendering on the server / before mount: the "time left" part is then left empty,
 * so server and browser render exactly the same thing (no hydration mismatch).
 */
export function closingInfo(job: { postedAt?: string | null; closesAt?: string | null }, now: number | null): ClosingInfo {
  const closes = toMs(job.closesAt, true);
  if (closes === null) return { left: "", detail: "Open until the role is filled", urgent: false };
  const opens = toMs(job.postedAt, false);
  const hasTime = (job.closesAt ?? "").trim().length > 10;
  const total = opens !== null && closes > opens ? Math.max(1, Math.round((closes - opens) / DAY_MS)) : null;
  const detail = `${total ? `Open for ${total} day${total === 1 ? "" : "s"} · ` : ""}closes ${lagosDate(closes, hasTime)}`;
  if (now === null) return { left: "", detail, urgent: false };
  const remaining = closes - now;
  if (remaining <= 0) return { left: "Closed", detail, urgent: true };
  const minutes = Math.ceil(remaining / 60_000);
  if (minutes < 60) return { left: `Closes in ${minutes} min`, detail, urgent: true };
  const hours = Math.ceil(remaining / 3_600_000);
  if (hours < 24) return { left: `Closes in ${hours} hour${hours === 1 ? "" : "s"}`, detail, urgent: true };
  const days = Math.ceil(remaining / DAY_MS);
  return { left: `${days} day${days === 1 ? "" : "s"} left`, detail, urgent: days <= 3 };
}
