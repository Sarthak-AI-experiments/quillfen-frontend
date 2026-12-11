/**
 * Centralized date/time formatting. Always shows the local timezone abbreviation
 * so users know what TZ the value is rendered in.
 */

function tzAbbr(): string {
  try {
    const parts = new Intl.DateTimeFormat(undefined, { timeZoneName: "short" })
      .formatToParts(new Date());
    return parts.find((p) => p.type === "timeZoneName")?.value || "";
  } catch {
    return "";
  }
}

const _tz = typeof window !== "undefined" ? tzAbbr() : "";

export function formatDateTime(value: string | number | Date | null | undefined): string {
  if (!value) return "";
  const d = new Date(value);
  if (isNaN(d.getTime())) return "";
  return `${d.toLocaleString()} ${_tz}`.trim();
}

export function formatDate(value: string | number | Date | null | undefined): string {
  if (!value) return "";
  const d = new Date(value);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString();
}

export function formatTime(value: string | number | Date | null | undefined): string {
  if (!value) return "";
  const d = new Date(value);
  if (isNaN(d.getTime())) return "";
  return `${d.toLocaleTimeString()} ${_tz}`.trim();
}

/** Compact relative-time: "just now", "5m ago", "3h ago", "2d ago", else date. */
export function timeAgo(value: string | number | Date | null | undefined): string {
  if (!value) return "";
  const d = new Date(value);
  if (isNaN(d.getTime())) return "";
  const ms = Date.now() - d.getTime();
  if (ms < 60_000) return "just now";
  if (ms < 3_600_000) return `${Math.round(ms / 60_000)}m ago`;
  if (ms < 86_400_000) return `${Math.round(ms / 3_600_000)}h ago`;
  if (ms < 7 * 86_400_000) return `${Math.round(ms / 86_400_000)}d ago`;
  return d.toLocaleDateString();
}

/** "Mon, Mar 5 · 3:00 PM IST" — useful for meeting cards. */
export function formatMeetingTime(start: string | Date, end?: string | Date | null): string {
  const s = new Date(start);
  if (isNaN(s.getTime())) return "";
  const datePart = s.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  const timePart = s.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  let out = `${datePart} · ${timePart}`;
  if (end) {
    const e = new Date(end);
    if (!isNaN(e.getTime())) {
      const sameDay = s.toDateString() === e.toDateString();
      const eTime = e.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
      out += sameDay ? `–${eTime}` : ` → ${e.toLocaleString()}`;
    }
  }
  return _tz ? `${out} ${_tz}` : out;
}

/** Short timezone label, e.g. "IST", "PST". */
export function localTimezone(): string {
  return _tz;
}

/**
 * Current wall-clock time in an IANA timezone, e.g. "3:05 PM" for a contact in
 * "America/New_York". Used on outreach-facing displays so a rep can see a
 * contact's local time before reaching out. Returns "" for a missing/invalid tz.
 */
export function localTimeNow(
  timezone: string | null | undefined,
  at: Date = new Date(),
): string {
  if (!timezone) return "";
  try {
    return new Intl.DateTimeFormat(undefined, {
      timeZone: timezone,
      hour: "numeric",
      minute: "2-digit",
    }).format(at);
  } catch {
    return "";
  }
}

/**
 * "3:05 PM EST" — local time plus the short tz abbreviation for the given IANA
 * timezone. Returns "" when the timezone is missing or invalid.
 */
export function localTimeNowWithZone(
  timezone: string | null | undefined,
  at: Date = new Date(),
): string {
  if (!timezone) return "";
  const t = localTimeNow(timezone, at);
  if (!t) return "";
  try {
    const parts = new Intl.DateTimeFormat(undefined, {
      timeZone: timezone,
      timeZoneName: "short",
    }).formatToParts(at);
    const abbr = parts.find((p) => p.type === "timeZoneName")?.value;
    return abbr ? `${t} ${abbr}` : t;
  } catch {
    return t;
  }
}
