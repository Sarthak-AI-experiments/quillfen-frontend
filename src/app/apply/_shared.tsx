"use client";

/**
 * Careers page — shared shell, types and helpers for /apply and /apply/job.
 * Public, no login. Talks only to /api/careers/*, which projects a requirement
 * down to what a candidate should see (never the client, rate or the team).
 */
import Link from "next/link";
import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";

dayjs.extend(relativeTime);

export const BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api";

export interface PublicJob {
  id: string;
  ref: string;
  title: string;
  location?: string | null;
  department?: string | null;
  seniority?: string | null;
  employment_type?: string | null;
  years_min?: number | null;
  years_max?: number | null;
  required_skills: string[];
  nice_to_have_skills: string[];
  positions: number;
  posted_at?: string | null;
  applicants: number;
  description?: string;
}

export async function fetchJobs(): Promise<PublicJob[]> {
  const r = await fetch(`${BASE}/careers/jobs`, { cache: "no-store" });
  if (!r.ok) throw new Error("Could not load roles");
  const j = await r.json();
  return j.jobs as PublicJob[];
}

export async function fetchJob(id: string): Promise<PublicJob | null> {
  const r = await fetch(`${BASE}/careers/jobs/${encodeURIComponent(id)}`, { cache: "no-store" });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error("Could not load this role");
  return (await r.json()) as PublicJob;
}

export const TYPE_LABEL: Record<string, string> = {
  full_time: "Full-time", contract: "Contract", c2h: "Contract-to-hire", part_time: "Part-time",
};
export const SENIORITY_LABEL: Record<string, string> = {
  junior: "Junior", mid: "Mid-level", senior: "Senior", lead: "Lead", principal: "Principal",
};
export const NOTICE_OPTIONS = [
  { value: "immediate", label: "Immediately available" },
  { value: "15_days", label: "Up to 15 days" },
  { value: "30_days", label: "30 days" },
  { value: "60_days", label: "60 days" },
  { value: "90_days", label: "90 days" },
  { value: "more", label: "More than 90 days" },
];

export function yoeLabel(j: Pick<PublicJob, "years_min" | "years_max">): string | null {
  const lo = j.years_min, hi = j.years_max;
  if (lo == null && hi == null) return null;
  if (lo != null && hi != null) return lo === hi ? `${lo} yrs` : `${lo}–${hi} yrs`;
  if (lo != null) return `${lo}+ yrs`;
  return `up to ${hi} yrs`;
}

export function postedLabel(iso?: string | null): string {
  if (!iso) return "";
  const d = dayjs(iso);
  const days = dayjs().diff(d, "day");
  if (days <= 0) return "Posted today";
  if (days === 1) return "Posted yesterday";
  if (days < 30) return `Posted ${days} days ago`;
  return `Posted ${d.format("D MMM")}`;
}

/** Title-case a canonical location key ("bengaluru" → "Bengaluru"). Free-text
 *  locations pass through untouched. */
export function prettyLocation(s?: string | null): string {
  if (!s) return "";
  if (s === s.toLowerCase() && !s.includes(" ")) return s.charAt(0).toUpperCase() + s.slice(1);
  return s;
}

function Logo() {
  // The company logo as the website shows it (CDN, public); the app lockup is the fallback.
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/brand-lockup.png" alt="Acme Software"
      className="h-7 w-auto"
      onError={(e) => { const el = e.currentTarget; el.onerror = null; el.src = "/brand-lockup.png"; }}
    />
  );
}

export function Shell({ children, wide }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="min-h-screen bg-[rgb(var(--color-bg))] text-ink">
      <header className="sticky top-0 z-20 border-b border-line/70 bg-[rgb(var(--color-bg))]/80 backdrop-blur supports-[backdrop-filter]:bg-[rgb(var(--color-bg))]/60">
        <div className={`mx-auto ${wide ? "max-w-6xl" : "max-w-5xl"} px-4 sm:px-6 h-14 flex items-center justify-between gap-4`}>
          <Link href="/apply" className="flex items-center gap-3 min-w-0" aria-label="Acme Software careers">
            <Logo />
            <span className="hidden sm:inline-block h-4 w-px bg-line" />
            <span className="hidden sm:inline text-[13px] font-medium tracking-wide text-ink-2">Careers</span>
          </Link>
          <nav className="flex items-center gap-1 text-[13px]">
            <Link href="/apply" className="px-3 py-1.5 rounded-lg text-ink-2 hover:text-ink hover:bg-surface-2 transition-colors">Open roles</Link>
            <a href="https://example.com" target="_blank" rel="noreferrer"
               className="px-3 py-1.5 rounded-lg text-ink-2 hover:text-ink hover:bg-surface-2 transition-colors">
              About Acme ↗
            </a>
          </nav>
        </div>
      </header>
      <main className={`mx-auto ${wide ? "max-w-6xl" : "max-w-5xl"} px-4 sm:px-6 pb-20`}>{children}</main>
      <footer className="border-t border-line/70">
        <div className={`mx-auto ${wide ? "max-w-6xl" : "max-w-5xl"} px-4 sm:px-6 py-8 flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between text-[12px] text-ink-3`}>
          <div>© {new Date().getFullYear()} Acme Software. Every application is read by a person.</div>
          <div className="flex gap-4">
            <a href="https://example.com" target="_blank" rel="noreferrer" className="hover:text-ink-2">example.com</a>
            <a href="mailto:careers@example.com" className="hover:text-ink-2">careers@example.com</a>
          </div>
        </div>
      </footer>
    </div>
  );
}

/** Small uppercase label, the same voice the admin uses for facts. */
export function Eyebrow({ children }: { children: React.ReactNode }) {
  return <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-3">{children}</div>;
}

export function MetaPill({ children, tone = "neutral" }: { children: React.ReactNode; tone?: "neutral" | "accent" }) {
  const cls = tone === "accent"
    ? "border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-900/30 dark:text-indigo-300"
    : "border-line bg-surface text-ink-2";
  return <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[12px] font-medium ${cls}`}>{children}</span>;
}
