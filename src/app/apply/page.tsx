"use client";

/**
 * /apply — the public list of open roles. Everything a recruiter switched on
 * (Requirements → "Accept applications") shows here the moment they do.
 * Search + filters are client-side over the loaded list (it is small).
 */
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Input, Select, Skeleton } from "antd";
import { ArrowRightOutlined, EnvironmentOutlined, SearchOutlined, TeamOutlined } from "@ant-design/icons";
import {
  Eyebrow, MetaPill, SENIORITY_LABEL, Shell, TYPE_LABEL, fetchJobs, postedLabel, prettyLocation, yoeLabel, type PublicJob,
} from "./_shared";

const ALL = "__all";

export default function CareersPage() {
  const [jobs, setJobs] = useState<PublicJob[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [dept, setDept] = useState<string>(ALL);
  const [loc, setLoc] = useState<string>(ALL);
  const [type, setType] = useState<string>(ALL);
  const [level, setLevel] = useState<string>(ALL);

  useEffect(() => {
    fetchJobs().then(setJobs).catch((e) => setErr((e as Error).message));
  }, []);

  const facets = useMemo(() => {
    const pick = (f: (j: PublicJob) => string | null | undefined) =>
      Array.from(new Set((jobs || []).map(f).filter(Boolean) as string[])).sort();
    return { depts: pick((j) => j.department), locs: pick((j) => j.location), types: pick((j) => j.employment_type), levels: pick((j) => j.seniority) };
  }, [jobs]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (jobs || []).filter((j) => {
      if (dept !== ALL && j.department !== dept) return false;
      if (loc !== ALL && j.location !== loc) return false;
      if (type !== ALL && j.employment_type !== type) return false;
      if (level !== ALL && j.seniority !== level) return false;
      if (!needle) return true;
      const hay = [j.title, j.location, j.department, ...j.required_skills, ...j.nice_to_have_skills].filter(Boolean).join(" ").toLowerCase();
      return hay.includes(needle);
    });
  }, [jobs, q, dept, loc, type, level]);

  const filtering = q.trim() || dept !== ALL || loc !== ALL || type !== ALL || level !== ALL;

  return (
    <Shell>
      {/* Hero */}
      <section className="relative pt-14 pb-10 sm:pt-20 sm:pb-14">
        <div aria-hidden className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 h-[420px] w-[720px] rounded-full bg-[radial-gradient(closest-side,rgba(99,102,241,0.18),transparent)] dark:bg-[radial-gradient(closest-side,rgba(99,102,241,0.22),transparent)]" />
        <div className="relative max-w-3xl">
          <Eyebrow>Careers at Acme Software</Eyebrow>
          <h1 className="mt-3 text-[34px] sm:text-[44px] leading-[1.08] font-semibold tracking-tight text-ink">
            Do the work you want to be known for.
          </h1>
          <p className="mt-4 max-w-2xl text-[16px] sm:text-[17px] leading-relaxed text-ink-2">
            Open roles across AI, data, cloud and engineering, with the clients who ship. Apply in two minutes.
            A recruiter reads every resume, not a filter.
          </p>
        </div>

        {/* Search + filters */}
        <div className="relative mt-8 rounded-2xl border border-line bg-surface p-3 sm:p-3.5 shadow-[0_1px_2px_rgba(16,24,40,0.04),0_8px_24px_-12px_rgba(16,24,40,0.12)]">
          <div className="grid grid-cols-1 md:grid-cols-[1.6fr_1fr_1fr_1fr_1fr] gap-2">
            <Input
              size="large" allowClear value={q} onChange={(e) => setQ(e.target.value)}
              prefix={<SearchOutlined className="text-ink-3" />} placeholder="Search by title, skill or city"
              className="!rounded-xl"
            />
            <Select size="large" value={dept} onChange={setDept} className="[&_.ant-select-selector]:!rounded-xl"
                    options={[{ value: ALL, label: "All teams" }, ...facets.depts.map((d) => ({ value: d, label: d }))]} />
            <Select size="large" value={loc} onChange={setLoc} className="[&_.ant-select-selector]:!rounded-xl"
                    options={[{ value: ALL, label: "Any location" }, ...facets.locs.map((d) => ({ value: d, label: prettyLocation(d) }))]} />
            <Select size="large" value={type} onChange={setType} className="[&_.ant-select-selector]:!rounded-xl"
                    options={[{ value: ALL, label: "Any type" }, ...facets.types.map((d) => ({ value: d, label: TYPE_LABEL[d] || d }))]} />
            <Select size="large" value={level} onChange={setLevel} className="[&_.ant-select-selector]:!rounded-xl"
                    options={[{ value: ALL, label: "Any level" }, ...facets.levels.map((d) => ({ value: d, label: SENIORITY_LABEL[d] || d }))]} />
          </div>
        </div>
      </section>

      {/* Count line */}
      <div className="flex items-baseline justify-between mb-4">
        <div className="text-[13px] text-ink-2">
          {jobs == null && !err ? "Loading roles…" : err ? "" :
            filtering ? `${shown.length} of ${jobs!.length} open role${jobs!.length === 1 ? "" : "s"}` :
            `${jobs!.length} open role${jobs!.length === 1 ? "" : "s"}`}
        </div>
        {filtering && (
          <button className="text-[13px] text-indigo-600 dark:text-indigo-400 hover:underline"
                  onClick={() => { setQ(""); setDept(ALL); setLoc(ALL); setType(ALL); setLevel(ALL); }}>
            Clear filters
          </button>
        )}
      </div>

      {/* Roles */}
      {err ? (
        <div className="rounded-2xl border border-line bg-surface p-10 text-center">
          <div className="text-[15px] font-medium text-ink">We couldn't load the roles right now.</div>
          <div className="mt-1 text-[13px] text-ink-2">Please refresh in a moment, or write to careers@example.com.</div>
        </div>
      ) : jobs == null ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="rounded-2xl border border-line bg-surface p-5"><Skeleton active paragraph={{ rows: 3 }} /></div>
          ))}
        </div>
      ) : shown.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-surface p-12 text-center">
          <div className="text-[16px] font-medium text-ink">{filtering ? "No roles match those filters." : "No open roles right now."}</div>
          <div className="mt-1.5 text-[13px] text-ink-2 max-w-md mx-auto">
            {filtering ? "Try a broader search — skills and cities are both searchable." :
              "New requirements go live here the day they open. Check back soon, or send your resume to careers@example.com."}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {shown.map((j) => <JobCard key={j.id} job={j} />)}
        </div>
      )}

      {/* Why Acme */}
      <section className="mt-16 grid grid-cols-1 sm:grid-cols-3 gap-4">
        {[
          ["Real projects, day one", "You join a client team that is already shipping — no bench, no waiting."],
          ["People, not pipelines", "A recruiter reads your resume and tells you where you stand. Usually within two weeks."],
          ["Grow with the work", "AI, data, cloud, product engineering — move across them as you build a track record."],
        ].map(([h, p]) => (
          <div key={h} className="rounded-2xl border border-line bg-surface p-5">
            <div className="text-[14px] font-semibold text-ink">{h}</div>
            <div className="mt-1.5 text-[13px] leading-relaxed text-ink-2">{p}</div>
          </div>
        ))}
      </section>
    </Shell>
  );
}

function JobCard({ job: j }: { job: PublicJob }) {
  const yoe = yoeLabel(j);
  const skills = j.required_skills.slice(0, 4);
  const more = j.required_skills.length - skills.length;
  return (
    <Link
      href={`/apply/job?id=${encodeURIComponent(j.id)}`}
      className="group block rounded-2xl border border-line bg-surface p-5 transition-all hover:-translate-y-0.5 hover:border-indigo-300 dark:hover:border-indigo-700 hover:shadow-[0_12px_32px_-16px_rgba(79,70,229,0.35)] focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[17px] font-semibold leading-snug text-ink group-hover:text-indigo-700 dark:group-hover:text-indigo-300 transition-colors">
            {j.title}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-ink-2">
            {j.location && <span className="inline-flex items-center gap-1"><EnvironmentOutlined className="!text-[12px] text-ink-3" />{prettyLocation(j.location)}</span>}
            {j.employment_type && <><span className="text-ink-3">·</span><span>{TYPE_LABEL[j.employment_type] || j.employment_type}</span></>}
            {j.seniority && <><span className="text-ink-3">·</span><span>{SENIORITY_LABEL[j.seniority] || j.seniority}</span></>}
            {yoe && <><span className="text-ink-3">·</span><span>{yoe}</span></>}
          </div>
        </div>
        <span className="flex-none mt-1 inline-flex h-8 w-8 items-center justify-center rounded-full border border-line bg-surface-2 text-ink-3 transition-all group-hover:bg-indigo-600 group-hover:border-indigo-600 group-hover:text-white">
          <ArrowRightOutlined className="!text-[12px]" />
        </span>
      </div>
      {skills.length > 0 && (
        <div className="mt-3.5 flex flex-wrap gap-1.5">
          {skills.map((s) => <MetaPill key={s}>{s}</MetaPill>)}
          {more > 0 && <MetaPill>+{more} more</MetaPill>}
        </div>
      )}
      <div className="mt-4 flex items-center justify-between text-[12px] text-ink-3">
        <span>{postedLabel(j.posted_at)}</span>
        <span className="inline-flex items-center gap-3">
          {j.positions > 1 && <span className="inline-flex items-center gap-1"><TeamOutlined className="!text-[11px]" />{j.positions} openings</span>}
          {j.department && <span>{j.department}</span>}
        </span>
      </div>
    </Link>
  );
}
