"use client";

/**
 * New practice call — Call Practice's own composer. Deliberately smaller than
 * the screener's: callers, a brief (a requirement whose description holds the
 * pitch facts and objections), language, voice, length. Posts to the same
 * create endpoint with mode=practice, once per caller; the engine does the rest.
 *
 * Callers come one at a time (+ Add) or from a CSV (name, email, phone). Each
 * caller gets their own session and their own invite — nothing is shared.
 */
import { useState } from "react";
import { App, Button, DatePicker, Drawer, Input, InputNumber, Segmented, Select, Switch, Tooltip, Upload } from "antd";
import { DeleteOutlined, PlusOutlined, SendOutlined, UploadOutlined } from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import dayjs, { type Dayjs } from "dayjs";
import { api, ApiError } from "@/lib/api";
import { blankRow, EMAIL_RE, parseCallersCsv, rowOk, type CallerRow } from "./callersCsv";

interface JDRow { id: string; code: string; title: string; description?: string | null;
                  interview_plan?: { kind?: string; duration_min?: number | null; topics?: unknown[] } | null }

function L({ children }: { children: React.ReactNode }) {
  return <div className="text-[12.5px] font-medium text-ink-2 mb-1.5">{children}</div>;
}
const HELP = "text-[12px] text-ink-3 mt-1.5 leading-snug";

export function NewPracticeDrawer({ open, onClose, onDone }: {
  open: boolean; onClose: () => void;
  onDone: (created: { id: string; review: boolean; count?: number }) => void;
}) {
  const { message } = App.useApp();
  const [callers, setCallers] = useState<CallerRow[]>([blankRow()]);
  const [jdId, setJdId] = useState<string | null>(null);
  const [language, setLanguage] = useState<"Hindi" | "Hinglish" | "English">("Hindi");
  const [voice, setVoice] = useState<string>("auto");
  const [duration, setDuration] = useState<number>(15);
  const [when, setWhen] = useState<Dayjs | null>(null);
  const [reviewFirst, setReviewFirst] = useState(true);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const { data: jds } = useQuery({
    queryKey: ["jds", "open-for-practice"],
    queryFn: () => api.post<JDRow[]>("/jds/search", { status: ["open"], limit: 200 }),
    enabled: open,
  });
  const brief = (jds || []).find((j) => j.id === jdId);
  const briefThin = !!brief && (brief.description || "").length < 300;
  const fixedPlan = brief?.interview_plan?.kind === "practice" && (brief.interview_plan.topics?.length || 0) > 0 ? brief.interview_plan : null;
  function pickJd(id: string | null) {
    setJdId(id);
    const j = (jds || []).find((x) => x.id === id);
    const d = j?.interview_plan?.kind === "practice" ? j.interview_plan.duration_min : null;
    if (d) setDuration(Math.max(5, Math.min(45, d)));
  }

  const bulk = callers.length > 1;
  // Many callers → many drafts to approve one by one, which nobody wants: bulk
  // sends straight away. One caller keeps the review toggle.
  const review = reviewFirst && !bulk;
  const emails = callers.map((c) => c.email.trim().toLowerCase());
  const dupes = new Set(emails.filter((e, i) => e && emails.indexOf(e) !== i));
  const rowsValid = callers.length > 0 && callers.every(rowOk) && dupes.size === 0;
  const valid = rowsValid && !!jdId;

  function setRow(key: number, patch: Partial<CallerRow>) {
    setCallers((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch, error: null } : r)));
  }
  function addRow() { setCallers((rows) => [...rows, blankRow()]); }
  function removeRow(key: number) { setCallers((rows) => (rows.length > 1 ? rows.filter((r) => r.key !== key) : [blankRow()])); }

  async function importCsv(file: File) {
    const rows = parseCallersCsv(await file.text());
    if (!rows.length) { message.warning("No callers found in that file"); return; }
    const kept = callers.filter((r) => r.name || r.email || r.phone);   // drop the untouched blank row
    const seen = new Set(kept.map((r) => r.email.trim().toLowerCase()).filter(Boolean));
    const fresh = rows.filter((r) => { const e = r.email.trim().toLowerCase(); if (e && seen.has(e)) return false; if (e) seen.add(e); return true; });
    setCallers([...kept, ...fresh]);
    message.success(`${fresh.length} caller${fresh.length === 1 ? "" : "s"} added from ${file.name}`
      + (rows.length - fresh.length ? ` · ${rows.length - fresh.length} already listed` : ""));
  }

  function reset() {
    setCallers([blankRow()]); setJdId(null); setLanguage("Hindi"); setVoice("auto"); setDuration(15); setWhen(null); setProgress(null);
  }

  async function submit() {
    if (!valid || busy) return;
    setBusy(true);
    const total = callers.length;
    const created: string[] = [];
    const failed: CallerRow[] = [];
    try {
      // One request per caller, in order: each is its own session + invite,
      // and a 409 (that person already has a live call on this brief) must
      // not stop the rest.
      for (let i = 0; i < callers.length; i++) {
        const c = callers[i];
        setProgress({ done: i, total });
        try {
          const fd = new FormData();
          fd.append("mode", "practice");
          fd.append("email", c.email.trim());
          fd.append("full_name", c.name.trim());
          if (c.phone.trim()) fd.append("phone", c.phone.trim());
          fd.append("jd_id", jdId!);
          fd.append("max_duration_min", String(duration));
          fd.append("max_questions", String(Math.max(3, Math.round(duration / 3))));
          fd.append("language", language);
          if (voice !== "auto") fd.append("voice", voice);
          if (when) fd.append("scheduled_at", when.toDate().toISOString());
          if (review) fd.append("review", "true");
          const s = await api.postForm<{ id: string }>("/screenings", fd);
          created.push(s.id);
        } catch (e) {
          const err = e as ApiError;
          const d = err instanceof ApiError && err.status === 409 && err.detail && typeof err.detail === "object"
            ? ((err.detail as { detail?: { message?: string } }).detail ?? null) : null;
          failed.push({ ...c, error: d?.message || err.message || "Failed" });
        }
      }
      setProgress({ done: total, total });
      if (created.length) {
        message.success(review ? "Scenes drafted — review them, then send"
          : `${created.length === 1 ? "Invite" : `${created.length} invites`} sent`);
      }
      if (failed.length) {
        message.error(`${failed.length} not sent — see the rows left in the list`);
        setCallers(failed);           // keep only the failures so they can be fixed and resent
        setProgress(null);
        if (created.length) onDone({ id: created[0], review, count: created.length });
        return;
      }
      reset();
      onDone({ id: created[0], review, count: created.length });
    } finally { setBusy(false); }
  }

  const sendLabel = review ? "Draft the scenes" : bulk ? `Send ${callers.length} invites` : "Send invite";

  return (
    <Drawer open={open} onClose={() => { reset(); onClose(); }} width={560} destroyOnHidden title="New practice call"
            footer={
              <div className="flex justify-between items-center gap-2">
                <span className="text-[12px] text-ink-3">
                  {progress && busy ? `Sending ${Math.min(progress.done + 1, progress.total)} of ${progress.total}…` : null}
                </span>
                <div className="flex gap-2">
                  <Button onClick={() => { reset(); onClose(); }}>Cancel</Button>
                  <Button type="primary" icon={<SendOutlined />} loading={busy} disabled={!valid} onClick={submit}>
                    {sendLabel}
                  </Button>
                </div>
              </div>
            }>
      <div className="space-y-5">
        <div className="rounded-lg border border-line bg-surface-2/60 px-3 py-2.5 text-[12.5px] text-ink-2 leading-snug">
          The AI plays the person being called — a prospect&apos;s decision-maker, a hiring manager, a trustee — raises the
          objections from the brief, and the caller practises the real conversation. The report is a coaching sheet, not a verdict.
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <div className="text-[12.5px] font-medium text-ink-2">Callers{bulk ? ` · ${callers.length}` : ""}</div>
            <div className="flex gap-1.5">
              <Upload accept=".csv,text/csv,text/plain" showUploadList={false} multiple={false}
                      beforeUpload={(f) => { void importCsv(f as File); return Upload.LIST_IGNORE; }}>
                <Button size="small" icon={<UploadOutlined />}>Upload CSV</Button>
              </Upload>
              <Button size="small" icon={<PlusOutlined />} onClick={addRow}>Add</Button>
            </div>
          </div>
          <div className="space-y-2">
            {callers.map((c) => {
              const e = c.email.trim().toLowerCase();
              const dup = !!e && dupes.has(e);
              const badEmail = !!c.email.trim() && !EMAIL_RE.test(c.email.trim());
              return (
                <div key={c.key}>
                  <div className="grid grid-cols-[1.1fr_1.3fr_0.9fr_auto] gap-2 items-center">
                    <Input value={c.name} onChange={(ev) => setRow(c.key, { name: ev.target.value })} placeholder="Full name"
                           status={c.error ? "error" : undefined} />
                    <Input type="email" value={c.email} onChange={(ev) => setRow(c.key, { email: ev.target.value })} placeholder="email@example.com"
                           status={dup || badEmail || c.error ? "error" : undefined} />
                    <Input value={c.phone} onChange={(ev) => setRow(c.key, { phone: ev.target.value })} placeholder="Phone · optional" />
                    <Tooltip title={callers.length > 1 ? "Remove" : "Clear"}>
                      <Button size="small" type="text" icon={<DeleteOutlined />} onClick={() => removeRow(c.key)} aria-label="Remove caller" />
                    </Tooltip>
                  </div>
                  {(dup || c.error) && (
                    <div className="text-[11.5px] text-red-600 dark:text-red-400 mt-1">
                      {c.error || "Listed twice — each caller gets one invite"}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className={HELP}>
            One invite per caller, each sent separately to their email. The phone number is kept on their record.
            CSV columns: <span className="font-mono">name, email, phone</span> — a header row is optional.
            The same person can be re-invited any number of times; each attempt is a fresh call.
          </div>
        </div>

        <div>
          <L>The brief</L>
          <Select showSearch optionFilterProp="label" className="!w-full" placeholder="Pick the requirement that holds the pitch"
                  value={jdId} onChange={pickJd}
                  options={(jds || []).map((j) => ({ value: j.id, label: `${j.title} · ${j.code}` }))} />
          <div className={HELP}>
            A requirement whose description says who they&apos;re calling, the facts to convey, the asks to make and the objections to handle.
            {briefThin && !fixedPlan && <span className="text-amber-600 dark:text-amber-400"> This one looks thin — the scenes will be only as good as the brief.</span>}
            {fixedPlan && <span className="text-teal-700 dark:text-teal-300"> Fixed plan: {fixedPlan.topics!.length} scenes in the pool{fixedPlan.duration_min ? `, a ${fixedPlan.duration_min}-minute round` : ""}.</span>}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <L>Language</L>
            <Select value={language} onChange={(v) => { setLanguage(v); setVoice("auto"); }} className="!w-full"
                    options={[{ value: "Hindi", label: "Hindi · हिन्दी" }, { value: "Hinglish", label: "Hinglish · Hindi with English terms" },
                              { value: "English", label: "English" }]} />
          </div>
          <div>
            <L>Voice of the person called</L>
            <Select value={voice} onChange={setVoice} className="!w-full"
                    options={[
                      { value: "auto", label: language === "English" ? "Auto · Matthew" : "Auto · Arjun (Hindi)" },
                      { value: "arjun", label: "Arjun · Indian, masculine" }, { value: "kiara", label: "Kiara · Indian, feminine" },
                      { value: "matthew", label: "Matthew · US, masculine" }, { value: "tiffany", label: "Tiffany · US, feminine" },
                    ]} />
          </div>
        </div>

        <div className="grid grid-cols-[auto_1fr] gap-3 items-end">
          <div>
            <L>Length</L>
            <Segmented value={[10, 15, 20].includes(duration) ? duration : "custom"}
                       onChange={(v) => { if (v !== "custom") setDuration(v as number); }}
                       options={[{ label: "10", value: 10 }, { label: "15", value: 15 }, { label: "20", value: 20 }]} />
          </div>
          <InputNumber min={5} max={45} value={duration} onChange={(v) => setDuration(v || 15)} addonAfter="min" className="!w-full" />
        </div>
        <div>
          <L>Schedule <span className="font-normal text-ink-3">· optional</span></L>
          <DatePicker showTime={{ format: "HH:mm" }} format="MMM D, YYYY HH:mm" value={when} onChange={setWhen}
                      disabledDate={(d) => d.isBefore(dayjs(), "day")} className="!w-full" placeholder="Any time within 7 days" />
        </div>

        <label className={`flex items-center justify-between gap-3 rounded-lg border border-line px-3 py-2 ${bulk ? "opacity-60" : "cursor-pointer"}`}>
          <span className="text-[13px] text-ink min-w-0">Review the scenes first
            <span className="block text-[11.5px] text-ink-3 mt-0.5">
              {bulk ? "With more than one caller the invites go straight out — to review scenes first, invite one caller."
                    : "Nothing is emailed until you approve the draft. You can edit what the persona says."}
            </span></span>
          <Switch checked={review} disabled={bulk} onChange={setReviewFirst} />
        </label>
      </div>
    </Drawer>
  );
}
