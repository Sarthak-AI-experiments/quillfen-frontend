"use client";

/**
 * /apply/job?id=… — one role and its application form. Static export, so the
 * id rides on the query string (same as /admin/screener/view).
 *
 * The form posts multipart to /api/careers/jobs/{id}/apply. A 422 names the
 * field; "already_applied" is a calm state, not an error; 404 means the role
 * closed between the list and the click.
 */
import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Button, Checkbox, Form, Input, InputNumber, Select, Skeleton, Upload, App as AntApp } from "antd";
import type { UploadFile } from "antd";
import {
  ArrowLeftOutlined, CheckCircleFilled, CloudUploadOutlined, EnvironmentOutlined, FileTextOutlined, TeamOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import { mdLite } from "@/lib/mdLite";
import {
  BASE, Eyebrow, MetaPill, NOTICE_OPTIONS, SENIORITY_LABEL, Shell, TYPE_LABEL, fetchJob, postedLabel, prettyLocation, yoeLabel,
  type PublicJob,
} from "../_shared";

export default function JobPage() {
  return (
    <Suspense fallback={<Shell wide><div className="py-16"><Skeleton active paragraph={{ rows: 6 }} /></div></Shell>}>
      <Inner />
    </Suspense>
  );
}

type Outcome = { kind: "received"; at?: string } | { kind: "already"; at?: string } | { kind: "closed" };

function Inner() {
  const id = useSearchParams().get("id") || "";
  const [job, setJob] = useState<PublicJob | null | undefined>(undefined); // undefined = loading, null = gone
  const [err, setErr] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const formRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!id) { setJob(null); return; }
    fetchJob(id).then(setJob).catch((e) => setErr((e as Error).message));
  }, [id]);

  if (err) {
    return (
      <Shell wide>
        <div className="py-24 text-center">
          <div className="text-[16px] font-medium text-ink">We couldn't load this role right now.</div>
          <div className="mt-1 text-[13px] text-ink-2">Please refresh in a moment.</div>
        </div>
      </Shell>
    );
  }
  if (job === undefined) {
    return <Shell wide><div className="py-16 max-w-3xl"><Skeleton active paragraph={{ rows: 8 }} /></div></Shell>;
  }
  if (job === null || outcome?.kind === "closed") {
    return (
      <Shell wide>
        <div className="py-24 max-w-lg mx-auto text-center">
          <Eyebrow>Role closed</Eyebrow>
          <h1 className="mt-2 text-[26px] font-semibold tracking-tight text-ink">This role is no longer open for applications.</h1>
          <p className="mt-3 text-[14px] text-ink-2">Requirements close as soon as they're filled. There may be a similar one open right now.</p>
          <Link href="/apply" className="mt-6 inline-block"><Button type="primary" size="large" className="!rounded-xl">See open roles</Button></Link>
        </div>
      </Shell>
    );
  }

  const yoe = yoeLabel(job);
  const scrollToForm = () => formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });

  return (
    <Shell wide>
      <div className="pt-8 sm:pt-10">
        <Link href="/apply" className="inline-flex items-center gap-1.5 text-[13px] text-ink-2 hover:text-ink transition-colors">
          <ArrowLeftOutlined className="!text-[11px]" /> All open roles
        </Link>
      </div>

      {/* Title block */}
      <header className="mt-5 pb-8 border-b border-line/70">
        <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-5">
          <div className="min-w-0 max-w-3xl">
            <Eyebrow>{job.department || "Acme Software"}{job.ref ? ` · Ref ${job.ref}` : ""}</Eyebrow>
            <h1 className="mt-2 text-[30px] sm:text-[38px] leading-[1.1] font-semibold tracking-tight text-ink">{job.title}</h1>
            <div className="mt-4 flex flex-wrap gap-2">
              {job.location && <MetaPill><EnvironmentOutlined className="!text-[12px]" />{prettyLocation(job.location)}</MetaPill>}
              {job.employment_type && <MetaPill>{TYPE_LABEL[job.employment_type] || job.employment_type}</MetaPill>}
              {job.seniority && <MetaPill>{SENIORITY_LABEL[job.seniority] || job.seniority}</MetaPill>}
              {yoe && <MetaPill>{yoe} experience</MetaPill>}
              {job.positions > 1 && <MetaPill><TeamOutlined className="!text-[12px]" />{job.positions} openings</MetaPill>}
            </div>
            <div className="mt-3 text-[12px] text-ink-3">{postedLabel(job.posted_at)}</div>
          </div>
          {!outcome && (
            <div className="lg:hidden">
              <Button type="primary" size="large" className="!rounded-xl w-full sm:w-auto" onClick={scrollToForm}>Apply for this role</Button>
            </div>
          )}
        </div>
      </header>

      <div className="mt-8 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_420px] gap-10 items-start">
        {/* Left: the role */}
        <article className="min-w-0 space-y-9">
          {job.description ? (
            <section>
              <h2 className="text-[13px] font-semibold uppercase tracking-[0.12em] text-ink-3">About the role</h2>
              <div
                className="mt-3 text-[15px] leading-[1.7] text-ink whitespace-pre-wrap [&_strong]:font-semibold"
                dangerouslySetInnerHTML={{ __html: mdLite(job.description) }}
              />
            </section>
          ) : null}

          {(job.required_skills.length > 0 || job.nice_to_have_skills.length > 0) && (
            <section className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              {job.required_skills.length > 0 && (
                <div className="rounded-2xl border border-line bg-surface p-5">
                  <h3 className="text-[13px] font-semibold uppercase tracking-[0.12em] text-ink-3">Must have</h3>
                  <div className="mt-3 flex flex-wrap gap-1.5">{job.required_skills.map((s) => <MetaPill key={s} tone="accent">{s}</MetaPill>)}</div>
                </div>
              )}
              {job.nice_to_have_skills.length > 0 && (
                <div className="rounded-2xl border border-line bg-surface p-5">
                  <h3 className="text-[13px] font-semibold uppercase tracking-[0.12em] text-ink-3">Good to have</h3>
                  <div className="mt-3 flex flex-wrap gap-1.5">{job.nice_to_have_skills.map((s) => <MetaPill key={s}>{s}</MetaPill>)}</div>
                </div>
              )}
            </section>
          )}

          <section className="rounded-2xl border border-line bg-surface-2/60 p-5">
            <h3 className="text-[13px] font-semibold uppercase tracking-[0.12em] text-ink-3">How hiring works here</h3>
            <ol className="mt-3 space-y-2.5 text-[14px] text-ink-2">
              {[
                ["Apply", "Two minutes, one resume. No account to create."],
                ["A recruiter reads it", "A person, not a keyword filter. Usually within two weeks."],
                ["A short conversation", "A call, sometimes a brief AI-assisted screen that a human reviews."],
                ["Meet the team", "Technical rounds with the people you'd work with."],
              ].map(([h, p], i) => (
                <li key={h} className="flex gap-3">
                  <span className="flex-none mt-0.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-white text-[11px] font-semibold">{i + 1}</span>
                  <span><span className="font-medium text-ink">{h}.</span> {p}</span>
                </li>
              ))}
            </ol>
          </section>
        </article>

        {/* Right: apply */}
        <aside ref={formRef} className="lg:sticky lg:top-20 scroll-mt-20">
          {outcome ? <OutcomePanel outcome={outcome} job={job} /> : <ApplyForm job={job} onDone={setOutcome} />}
        </aside>
      </div>
    </Shell>
  );
}

function OutcomePanel({ outcome, job }: { outcome: Outcome; job: PublicJob }) {
  const received = outcome.kind === "received";
  const at = "at" in outcome ? outcome.at : undefined;
  return (
    <div className="rounded-2xl border border-line bg-surface p-6 shadow-[0_1px_2px_rgba(16,24,40,0.04),0_12px_32px_-16px_rgba(16,24,40,0.16)]">
      <CheckCircleFilled className="!text-[36px] text-emerald-500" />
      <h2 className="mt-4 text-[22px] font-semibold tracking-tight text-ink">
        {received ? "We've got your application." : "You're already in the queue."}
      </h2>
      <p className="mt-2 text-[14px] leading-relaxed text-ink-2">
        {received
          ? <>Thanks for applying for <span className="font-medium text-ink">{job.title}</span>. A recruiter will read your resume and get in touch if there's a fit. We've emailed you a copy of this.</>
          : <>You applied for <span className="font-medium text-ink">{job.title}</span>{at ? ` on ${dayjs(at).format("D MMM")}` : ""} and it's with a recruiter. There's nothing more you need to do.</>}
      </p>
      <div className="mt-5 rounded-xl border border-line bg-surface-2/70 p-4 text-[13px] text-ink-2">
        <div className="font-medium text-ink">What happens next</div>
        <div className="mt-1">Most applications hear back within two weeks. If the role closes before then, we keep your profile for similar openings unless you ask us not to.</div>
      </div>
      <Link href="/apply" className="mt-5 inline-block"><Button size="large" className="!rounded-xl">Browse other roles</Button></Link>
    </div>
  );
}

interface FormValues {
  full_name: string; email: string; phone?: string; location?: string; current_title?: string; current_company?: string;
  years_of_experience?: number; notice_period?: string; expected_ctc?: string; current_ctc?: string;
  linkedin_url?: string; portfolio_url?: string; cover_note?: string; consent?: boolean; resume?: UploadFile[];
}

function ApplyForm({ job, onDone }: { job: PublicJob; onDone: (o: Outcome) => void }) {
  const [form] = Form.useForm<FormValues>();
  const { message } = AntApp.useApp();
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  const honeypot = useRef<HTMLInputElement>(null);

  async function submit(v: FormValues) {
    const file = v.resume?.[0]?.originFileObj as File | undefined;
    if (!file) { form.setFields([{ name: "resume", errors: ["Please attach your resume"] }]); return; }
    setBusy(true);
    try {
      const fd = new FormData();
      const put = (k: string, val: unknown) => { if (val !== undefined && val !== null && val !== "") fd.append(k, String(val)); };
      put("full_name", v.full_name); put("email", v.email); put("phone", v.phone); put("location", v.location);
      put("current_title", v.current_title); put("current_company", v.current_company);
      put("years_of_experience", v.years_of_experience); put("notice_period", v.notice_period);
      put("expected_ctc", v.expected_ctc); put("current_ctc", v.current_ctc);
      put("linkedin_url", v.linkedin_url); put("portfolio_url", v.portfolio_url); put("cover_note", v.cover_note);
      fd.append("consent", v.consent ? "true" : "false");
      fd.append("website", honeypot.current?.value || "");
      fd.append("resume", file, file.name);
      const r = await fetch(`${BASE}/careers/jobs/${encodeURIComponent(job.id)}/apply`, { method: "POST", body: fd });
      if (r.status === 201 || r.status === 200) {
        const j = await r.json();
        onDone(j.status === "already_applied" ? { kind: "already", at: j.applied_at } : { kind: "received", at: j.applied_at });
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      if (r.status === 404) { onDone({ kind: "closed" }); return; }
      if (r.status === 422) {
        const j = await r.json().catch(() => ({}));
        const d = j?.detail;
        if (d && typeof d === "object" && d.field) {
          form.setFields([{ name: d.field === "website" ? "full_name" : d.field, errors: [d.message] }]);
          form.scrollToField(d.field === "website" ? "full_name" : d.field, { behavior: "smooth", block: "center" });
        } else message.error("Please check the form and try again.");
        return;
      }
      if (r.status === 429) { message.error("Too many applications from this connection. Please try again in an hour."); return; }
      message.error("Something went wrong on our side. Please try again in a moment.");
    } catch {
      message.error("We couldn't reach the server. Check your connection and try again.");
    } finally { setBusy(false); }
  }

  return (
    <div className="rounded-2xl border border-line bg-surface p-5 sm:p-6 shadow-[0_1px_2px_rgba(16,24,40,0.04),0_12px_32px_-16px_rgba(16,24,40,0.16)]">
      <h2 className="text-[19px] font-semibold tracking-tight text-ink">Apply for this role</h2>
      <p className="mt-1 text-[13px] text-ink-2">Two minutes. Your resume does most of the talking.</p>

      <Form<FormValues>
        form={form} layout="vertical" requiredMark={false} className="mt-6 [&_.ant-form-item]:mb-3.5 [&_.ant-form-item-label]:pb-1 [&_.ant-form-item-label>label]:text-[12.5px] [&_.ant-form-item-label>label]:text-ink-2"
        onFinish={submit} scrollToFirstError
      >
        {/* Honeypot: humans never see it; bots fill it. Not an antd field so it never validates. */}
        <div aria-hidden className="absolute -left-[9999px] top-0 h-0 w-0 overflow-hidden">
          <label>Website<input ref={honeypot} type="text" name="website" tabIndex={-1} autoComplete="off" /></label>
        </div>

        <Form.Item name="full_name" label="Full name" rules={[{ required: true, message: "Please tell us your name" }]}>
          <Input size="large" placeholder="As on your resume" autoComplete="name" className="!rounded-xl" />
        </Form.Item>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3">
          <Form.Item name="email" label="Email" rules={[{ required: true, type: "email", message: "A valid email, please" }]}>
            <Input size="large" placeholder="you@example.com" autoComplete="email" inputMode="email" className="!rounded-xl" />
          </Form.Item>
          <Form.Item name="phone" label="Phone">
            <Input size="large" placeholder="+91 …" autoComplete="tel" inputMode="tel" className="!rounded-xl" />
          </Form.Item>
        </div>

        <Form.Item
          name="resume" label="Resume" valuePropName="fileList"
          getValueFromEvent={(e) => (Array.isArray(e) ? e : e?.fileList)}
          rules={[{ required: true, message: "Please attach your resume" }]}
        >
          <Upload.Dragger
            accept=".pdf,.doc,.docx" maxCount={1} multiple={false}
            beforeUpload={(f) => {
              if (f.size > 10 * 1024 * 1024) { message.error("The resume must be under 10 MB"); return Upload.LIST_IGNORE; }
              return false; // keep in the form; we send it ourselves
            }}
            className="[&_.ant-upload-drag]:!rounded-xl [&_.ant-upload-drag]:!border-line [&_.ant-upload-drag]:!bg-surface-2/60 [&_.ant-upload-drag:hover]:!border-indigo-400"
          >
            <div className="py-2">
              <CloudUploadOutlined className="!text-[22px] text-indigo-600 dark:text-indigo-400" />
              <div className="mt-1.5 text-[13.5px] font-medium text-ink">Drop your resume here, or click to choose</div>
              <div className="mt-0.5 text-[12px] text-ink-3">PDF or Word · up to 10 MB</div>
            </div>
          </Upload.Dragger>
        </Form.Item>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3">
          <Form.Item name="years_of_experience" label="Years of experience">
            <InputNumber size="large" min={0} max={60} placeholder="e.g. 4" className="!w-full !rounded-xl" />
          </Form.Item>
          <Form.Item name="notice_period" label="Notice period">
            <Select size="large" allowClear placeholder="Select" options={NOTICE_OPTIONS} className="[&_.ant-select-selector]:!rounded-xl" />
          </Form.Item>
        </div>
        <Form.Item name="location" label="Current location">
          <Input size="large" placeholder="City" autoComplete="address-level2" className="!rounded-xl" />
        </Form.Item>

        <button type="button" onClick={() => setMore((m) => !m)}
                className="mb-3 text-[13px] text-indigo-600 dark:text-indigo-400 hover:underline">
          {more ? "Hide optional details" : "Add optional details (current role, CTC, links)"}
        </button>
        {more && (
          <div className="rounded-xl border border-line bg-surface-2/50 p-3.5 mb-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3">
              <Form.Item name="current_title" label="Current title"><Input size="large" placeholder="e.g. Data Scientist" className="!rounded-xl" /></Form.Item>
              <Form.Item name="current_company" label="Current company"><Input size="large" placeholder="Company" className="!rounded-xl" /></Form.Item>
              <Form.Item name="current_ctc" label="Current CTC"><Input size="large" placeholder="e.g. 14 LPA" className="!rounded-xl" /></Form.Item>
              <Form.Item name="expected_ctc" label="Expected CTC"><Input size="large" placeholder="e.g. 18 LPA" className="!rounded-xl" /></Form.Item>
            </div>
            <Form.Item name="linkedin_url" label="LinkedIn"><Input size="large" placeholder="linkedin.com/in/…" className="!rounded-xl" /></Form.Item>
            <Form.Item name="portfolio_url" label="Portfolio or GitHub"><Input size="large" placeholder="github.com/…" className="!rounded-xl" /></Form.Item>
            <Form.Item name="cover_note" label="Anything you'd like us to know" className="!mb-0">
              <Input.TextArea rows={3} maxLength={3000} showCount placeholder="Optional. A few lines is plenty." className="!rounded-xl" />
            </Form.Item>
          </div>
        )}

        <Form.Item
          name="consent" valuePropName="checked" className="!mb-4"
          rules={[{ validator: (_, v) => (v ? Promise.resolve() : Promise.reject(new Error("Please agree so we can keep your application"))) }]}
        >
          <Checkbox className="text-[12.5px] text-ink-2">
            I agree to Acme Software storing my application and contacting me about this and similar roles.
          </Checkbox>
        </Form.Item>

        <Button type="primary" size="large" htmlType="submit" loading={busy} block className="!rounded-xl !h-11 !text-[15px] !font-medium">
          Submit application
        </Button>
        <div className="mt-3 flex items-center gap-1.5 text-[12px] text-ink-3">
          <FileTextOutlined className="!text-[11px]" /> A recruiter reads every application. No account needed.
        </div>
      </Form>
    </div>
  );
}
