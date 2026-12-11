"use client";

/**
 * Create an interview — a drawer, in three short sections, with a live
 * summary of exactly what will happen when you press the button. Replaces
 * the old modal: same fields, but the admin can see the whole shape of the
 * interview before committing, and lands in the plan drawer (not a new page)
 * when they choose to review first.
 */
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Alert, App, Button, DatePicker, Drawer, Input, InputNumber, Modal, Segmented, Select, Switch, Upload, notification } from "antd";
import { CheckCircleOutlined, EyeOutlined, InboxOutlined, SendOutlined } from "@ant-design/icons";
import dayjs, { type Dayjs } from "dayjs";
import { api, ApiError } from "@/lib/api";
import { resourcesApi } from "@/lib/resources";

interface JDRow { id: string; code: string; title: string; }
interface Existing {
  id: string; status: string; attempt_no: number; live: boolean; same_jd: boolean;
  created_at: string; invite_expires_at: string | null; created_by_name: string | null;
  jd_title: string | null; overall_score: number | null; recommendation: string | null;
}
const STATUS_WORD: Record<string, string> = {
  draft: "a draft", invited: "waiting for the candidate", in_progress: "live now", parked: "paused",
  completed: "done", inconclusive: "too short to score", expired: "expired unopened", abandoned: "not returned to", cancelled: "withdrawn",
};
/** Debounced copy of a value — the duplicate check must not fire per keystroke. */
function useDebounced<T>(value: T, ms = 500): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

// Module-scope, NOT inside the drawer: a component defined inside the render
// function is a new type on every render, so React remounts its subtree on
// each keystroke and the focused input loses focus after one character.
function Section({ n, title, hint, children }: { n: number; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section>
      <div className="flex items-baseline gap-2 mb-2.5">
        <span className="w-5 h-5 rounded-full bg-indigo-50 dark:bg-indigo-900/25 text-indigo-700 dark:text-indigo-400 text-[11px] font-bold grid place-items-center">{n}</span>
        <span className="text-[13.5px] font-semibold text-ink">{title}</span>
        {hint && <span className="text-[12px] text-ink-3">{hint}</span>}
      </div>
      <div className="pl-7 space-y-3">{children}</div>
    </section>
  );
}
function L({ children }: { children: React.ReactNode }) {
  return <div className="text-[12.5px] font-medium text-ink-2 mb-1.5">{children}</div>;
}
const HELP = "text-[12px] text-ink-3 mt-1.5 leading-snug";

export function NewInterviewDrawer({ open, onClose, onDone, onOpenExisting }: {
  open: boolean; onClose: () => void;
  /** A 409 names the screening that blocks this one — let the recruiter jump to it. */
  onOpenExisting?: (id: string) => void;
  onDone: (created: { id: string; review: boolean }) => void;
}) {
  const { message } = App.useApp();
  const [subjectKind, setSubjectKind] = useState<"internal" | "external">("external");
  const [resourceId, setResourceId] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [jdId, setJdId] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<{ subject: string; html: string; from_name: string | null; expires_in_days: number } | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [reinviting, setReinviting] = useState(false);
  const [when, setWhen] = useState<Dayjs | null>(null);
  // Length is the recruiter's call per interview: a 20-minute phone-screen
  // equivalent or a 60-minute deep dive. The question target (bank size)
  // follows from it — about one substantive question per 3 minutes.
  const [duration, setDuration] = useState<number>(30);
  const questions = Math.max(3, Math.min(30, Math.round(duration / 3)));
  const [coding, setCoding] = useState(false);
  // Interview language + voice. Hindi/Hinglish default to kiara (native hi-IN);
  // the question bank is authored in the language, the AI speaks it, and the
  // report grades "usable Hindi" instead of "usable English".
  const [language, setLanguage] = useState<"English" | "Hindi" | "Hinglish">("English");
  const [voice, setVoice] = useState<string>("auto");
  const [reviewFirst, setReviewFirst] = useState(true);
  const [busy, setBusy] = useState(false);

  const { data: jds } = useQuery({
    queryKey: ["jds-for-screener"],
    queryFn: () => api.post<JDRow[]>("/jds/search", { status: ["open"] }),
    enabled: open,
  });
  const { data: roster } = useQuery({
    queryKey: ["resources", false],
    queryFn: () => resourcesApi.roster(false),
    enabled: open && subjectKind === "internal",
    staleTime: 60_000,
  });
  const picked = (roster || []).find((r) => r.candidate_id === resourceId);
  // Early duplicate check: as soon as the email looks complete (or a resource
  // is picked), ask whether this candidate has already been screened — for
  // this JD when one is chosen, otherwise anywhere.
  const debouncedEmail = useDebounced(email.trim().toLowerCase(), 600);
  const emailLooksComplete = /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(debouncedEmail);
  const existingKey = subjectKind === "internal" ? (resourceId ? `candidate_id=${resourceId}` : "") : (emailLooksComplete ? `email=${encodeURIComponent(debouncedEmail)}` : "");
  const { data: existingRes } = useQuery({
    queryKey: ["screening-existing", existingKey, jdId],
    queryFn: () => api.get<{ session: Existing | null }>(`/screenings/existing?${existingKey}${jdId ? `&jd_id=${jdId}` : ""}`),
    enabled: open && !!existingKey,
    staleTime: 30_000,
    retry: false,
  });
  const existing = existingRes?.session ?? null;
  const hasSource = !!file || !!jdId || (subjectKind === "internal" && !!picked?.cv_count);
  const valid = subjectKind === "internal" ? !!resourceId && hasSource : email.includes("@") && hasSource;

  async function previewEmail() {
    setPreviewBusy(true);
    try {
      const jd = (jds || []).find((j) => j.id === jdId);
      const r = await api.post<{ subject: string; html: string; from_name: string | null; expires_in_days: number }>("/screenings/preview-invite", {
        full_name: name.trim() || (subjectKind === "internal" ? picked?.name : null) || null,
        jd_id: jd?.id ?? null, max_duration_min: duration,
        scheduled_at: when ? when.toDate().toISOString() : null,
      });
      setPreview(r);
    } catch (e) { message.error((e as Error).message); }
    finally { setPreviewBusy(false); }
  }
  /** Re-invite from the duplicate notice: same candidate + requirement, new attempt. */
  async function reinviteExisting(id: string) {
    setReinviting(true);
    try {
      const created = await api.post<{ id: string }>(`/screenings/${id}/reattempt`, { review: reviewFirst, scheduled_at: when ? when.toDate().toISOString() : null });
      message.success(reviewFirst ? "New attempt drafted — review it, then send" : "Re-invited — new attempt, fresh questions");
      reset();
      onDone({ id: created.id, review: reviewFirst });
    } catch (e) { message.error((e as Error).message); }
    finally { setReinviting(false); }
  }
  function reset() {
    setResourceId(null);
    setEmail(""); setName(""); setJdId(null); setFile(null); setWhen(null); setPreview(null);
    setResourceId(null); setDuration(30); setCoding(false); setReviewFirst(true);
  }

  async function submit() {
    if (!valid || busy) return;
    setBusy(true);
    try {
      const fd = new FormData();
      if (subjectKind === "internal") {
        fd.append("candidate_id", resourceId!);
        if (email.trim()) fd.append("email", email.trim());
      } else fd.append("email", email.trim());
      if (name.trim()) fd.append("full_name", name.trim());
      if (jdId) fd.append("jd_id", jdId);
      if (when) fd.append("scheduled_at", when.toDate().toISOString());
      fd.append("max_duration_min", String(duration));
      fd.append("max_questions", String(questions));
      if (reviewFirst) fd.append("review", "true");
      if (coding) fd.append("coding", "true");
      if (language !== "English") fd.append("language", language);
      if (voice !== "auto") fd.append("voice", voice);
      if (file) fd.append("resume", file);
      const created = await api.postForm<{ id: string }>("/screenings", fd);
      message.success(reviewFirst ? "Plan drafted — review it, then send" : "Invitation sent");
      reset();
      onDone({ id: created.id, review: reviewFirst });
    } catch (e) {
      // 409 = this candidate already has a live screening for this requirement.
      // The API names it (who, status, when, by whom) and sends its id — show
      // that and offer to open it, instead of an anonymous "already exists".
      const err = e as ApiError;
      const d = err instanceof ApiError && err.status === 409 && err.detail && typeof err.detail === "object"
        ? ((err.detail as { detail?: { message?: string; session_id?: string } }).detail ?? null) : null;
      if (d?.session_id) {
        const key = `dup-${d.session_id}`;
        notification.warning({
          key, message: "Already has a live screening", description: d.message, duration: 12,
          btn: onOpenExisting ? (
            <Button size="small" type="primary" onClick={() => { notification.destroy(key); onOpenExisting(d.session_id!); }}>
              Open that screening
            </Button>
          ) : undefined,
        });
      } else message.error(err.message);
    }
    finally { setBusy(false); }
  }

  return (
    <Drawer open={open} onClose={() => { reset(); onClose(); }} width="50%" styles={{ wrapper: { minWidth: 640 } }} destroyOnHidden title="New interview"
            footer={
              <div className="flex items-center gap-2">
                <Button type="link" icon={<EyeOutlined />} loading={previewBusy} onClick={previewEmail} className="!px-0"
                        disabled={!(name.trim() || email.trim() || jdId || picked)}>Preview email</Button>
                <span className="flex-1" />
                <Button onClick={() => { reset(); onClose(); }}>Cancel</Button>
                <Button type="primary" icon={<SendOutlined />} loading={busy} disabled={!valid} onClick={submit}>
                  {reviewFirst ? "Create draft" : "Send invite"}
                </Button>
              </div>
            }>
      <div className="space-y-5 [&>section+section]:border-t [&>section+section]:border-line [&>section+section]:pt-4">
        <Section n={1} title="Who">
          <Segmented block value={subjectKind}
                     onChange={(v) => { setSubjectKind(v as "internal" | "external"); setResourceId(null); setFile(null); }}
                     options={[{ label: "External candidate", value: "external" }, { label: "Internal resource (AI mock)", value: "internal" }]} />
          {subjectKind === "internal" ? (
            <div>
              <L>Resource</L>
              <Select showSearch optionFilterProp="label" className="!w-full" placeholder="Pick a resource"
                      value={resourceId} onChange={(v) => setResourceId(v)}
                      options={(roster || []).map((r) => ({ value: r.candidate_id, label: `${r.name}${r.tech_stack ? ` — ${r.tech_stack}` : ""}` }))} />
              {picked && (
                <div className={HELP}>
                  {picked.cv_count ? "Invite goes to their profile email; the CV on file is used unless you upload one."
                    : "No CV on file — upload one below, or pick a JD and the plan comes from it."}
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-4">
              <div><L>Email</L><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" /></div>
              <div><L>Full name <span className="font-normal text-ink-3">· optional</span></L><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Used in the invite" /></div>
            </div>
          )}
          {existing && (
            <Alert type={existing.live ? "warning" : "info"} showIcon className="!items-start !py-1.5 !px-3"
              message={existing.live
                ? `Already ${existing.same_jd || !jdId ? "invited" : "screened for another role"} · ${STATUS_WORD[existing.status] || existing.status}`
                : `Screened before · ${STATUS_WORD[existing.status] || existing.status}${existing.overall_score != null ? ` · scored ${existing.overall_score.toFixed(1)}/10` : ""}`}
              description={
                <div className="text-[12.5px]">
                  {existing.jd_title ? <>{existing.jd_title} · </> : null}attempt {existing.attempt_no} · {dayjs(existing.created_at).format("D MMM, HH:mm")}{existing.created_by_name ? <> by {existing.created_by_name}</> : null}
                  {existing.live && existing.invite_expires_at ? <> · link until {dayjs(existing.invite_expires_at).format("D MMM")}</> : null}
                  <div className="mt-1.5 flex gap-2">
                    {onOpenExisting && <Button size="small" onClick={() => { onClose(); onOpenExisting(existing.id); }}>Open</Button>}
                    {!existing.live && (existing.same_jd || !jdId) && (
                      <Button size="small" type="primary" loading={reinviting} onClick={() => reinviteExisting(existing.id)}>Re-invite instead</Button>
                    )}
                    {existing.live && <span className="text-ink-3 self-center">Sending again would be blocked — resend or open that one.</span>}
                  </div>
                </div>
              } />
          )}
        </Section>

        <Section n={2} title="Role & material" hint="a JD or a resume — ideally both">
          <div>
            <L>Job description</L>
            <Select allowClear showSearch optionFilterProp="label" placeholder="Search open requirements…" className="!w-full"
                    value={jdId} onChange={(v) => setJdId(v ?? null)}
                    options={(jds || []).map((j) => ({ value: j.id, label: `${j.code} — ${j.title}` }))} />
          </div>
          <div>
            <L>Resume <span className="font-normal text-ink-3">· optional{subjectKind === "internal" && picked?.cv_count ? " · CV on file" : ""}</span></L>
            <Upload.Dragger accept=".pdf,.docx" showUploadList={false} className="!p-0 [&_.ant-upload-drag]:!py-0 [&_.ant-upload-btn]:!py-1.5"
                            beforeUpload={(f) => { setFile(f as File); return false; }}>
              {file ? (
                <span className="text-emerald-600 dark:text-emerald-400 text-[13px] font-medium inline-flex items-center gap-1.5 leading-6"><CheckCircleOutlined className="!text-emerald-600 dark:!text-emerald-400" />{file.name}</span>
              ) : (
                <span className="text-[13px] text-ink-2 inline-block leading-6"><InboxOutlined className="mr-2" />Drop a resume — PDF or DOCX, up to 10 MB</span>
              )}
            </Upload.Dragger>
            <div className={HELP + " truncate"}>The JD drives the questions and the fit score; the resume steers what to probe.</div>
          </div>
        </Section>

        <Section n={3} title="Interview" hint="all of this stays editable until they join">
          <div className="grid grid-cols-[auto_110px_1fr] gap-3 items-end">
            <div>
              <L>Length</L>
              <Segmented value={[20, 30, 45, 60].includes(duration) ? duration : "custom"}
                         onChange={(v) => { if (v !== "custom") setDuration(v as number); }}
                         options={[{ label: "20", value: 20 }, { label: "30", value: 30 },
                                   { label: "45", value: 45 }, { label: "60", value: 60 }]} />
            </div>
            <InputNumber min={10} max={90} value={duration} onChange={(v) => setDuration(v || 30)} addonAfter="min" className="!w-full" />
            <div>
              <L>Schedule <span className="font-normal text-ink-3">· optional</span></L>
              <DatePicker showTime={{ format: "HH:mm" }} format="MMM D, YYYY HH:mm" value={when} onChange={setWhen}
                          disabledDate={(d) => d.isBefore(dayjs(), "day")} className="!w-full" placeholder="Any time within 7 days" />
            </div>
          </div>
          <div className={HELP + " truncate"}>
            Hard stop {duration} min · ≈{questions} questions · {when
              ? "slot in the invite and on your calendar · room opens 10 min early"
              : "any time · link works for 7 days"}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <L>Language</L>
              <Select value={language} onChange={(v) => { setLanguage(v); setVoice("auto"); }} className="!w-full"
                      options={[{ value: "English", label: "English" }, { value: "Hindi", label: "Hindi · हिन्दी" },
                                { value: "Hinglish", label: "Hinglish · Hindi with English terms" }]} />
            </div>
            <div>
              <L>Voice</L>
              <Select value={voice} onChange={setVoice} className="!w-full"
                      options={[
                        { value: "auto", label: language === "English" ? "Auto · Matthew" : "Auto · Kiara (Hindi)" },
                        { value: "kiara", label: "Kiara · Indian, feminine" }, { value: "arjun", label: "Arjun · Indian, masculine" },
                        { value: "matthew", label: "Matthew · US, masculine" }, { value: "tiffany", label: "Tiffany · US, feminine" },
                        { value: "amy", label: "Amy · UK, feminine" },
                      ]} />
            </div>
          </div>
          {language !== "English" && (
            <div className={HELP}>Questions are written in {language}, the interviewer speaks it, and the report grades communication in it. The coding round (if on) stays in English.</div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <label className="flex items-center justify-between gap-3 rounded-lg border border-line px-3 py-2 cursor-pointer">
              <span className="text-[13px] text-ink min-w-0">Coding round
                <span className="block text-[11.5px] text-ink-3 mt-0.5 truncate">3 sandboxed exercises · ~15–25 min</span></span>
              <Switch checked={coding} onChange={setCoding} />
            </label>
            <label className="flex items-center justify-between gap-3 rounded-lg border border-line px-3 py-2 cursor-pointer">
              <span className="text-[13px] text-ink min-w-0">Review the plan first
                <span className="block text-[11.5px] text-ink-3 mt-0.5 truncate">Nothing is emailed until you approve the draft</span></span>
              <Switch checked={reviewFirst} onChange={setReviewFirst} />
            </label>
          </div>
        </Section>
      </div>
      <Modal open={!!preview} onCancel={() => setPreview(null)} footer={null} width={720} destroyOnHidden
             title={<div className="leading-tight"><div className="text-[12px] text-ink-3 font-normal">What the candidate receives{preview?.from_name ? <> · from {preview.from_name}</> : null}</div><div>{preview?.subject}</div></div>}>
        {preview && (
          <div>
            <iframe title="Invite email preview" srcDoc={preview.html} sandbox="" className="w-full rounded-md border border-line bg-white" style={{ height: 560 }} />
            <div className="text-[12px] text-ink-3 mt-2">The link in the real email is personal and works for {preview.expires_in_days} days. This preview uses a placeholder.</div>
          </div>
        )}
      </Modal>
    </Drawer>
  );
}
