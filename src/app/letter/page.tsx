"use client";
/**
 * Employee's letter page (public, magic-link token) — read an appointment or increment letter and
 * accept / acknowledge it with a typed name and an emailed code. HR sends the link from the letter drawer.
 */
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";

const BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api";

interface View {
  kind: "appointment" | "increment"; word: string; ref_no: string | null; subject_name: string; subject_email: string | null;
  entity: { legal_name: string; short_name: string; brand_color: string | null; hr_email: string | null; website: string | null };
  designation: string | null; effective_date: string | null; total_ctc: string | null; old_ctc: string | null;
  status: string; can_respond: boolean; has_letter: boolean; response: { typed_name: string | null; at: string } | null;
}
const fmt = (d: string | null) => d ? new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }) : "—";
async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`${BASE}${path}`, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers || {}) } });
  if (!r.ok) { let msg = r.statusText; try { const j = await r.json(); msg = typeof j.detail === "string" ? j.detail : j.detail?.message || msg; } catch { /* keep */ } throw new Error(msg); }
  return r.json();
}
export default function LetterPage() { return <Suspense fallback={<Shell><p className="text-ink-3">Loading…</p></Shell>}><Inner /></Suspense>; }
function Shell({ children, accent }: { children: React.ReactNode; accent?: string | null }) {
  return <main className="min-h-screen bg-surface-2 text-ink" style={{ ["--accent" as string]: accent || "#4f46e5" }}><div className="mx-auto max-w-[680px] px-4 py-8 sm:py-14">{children}</div></main>;
}
function Card({ children, tone }: { children: React.ReactNode; tone?: "good" | "muted" }) {
  return <section className={`mb-4 rounded-2xl border ${tone === "good" ? "border-emerald-300 dark:border-emerald-700" : "border-line"} bg-surface p-5 sm:p-7 shadow-sm`}>{children}</section>;
}
function Row({ k, v }: { k: string; v: React.ReactNode }) { return <div><dt className="text-[12px] uppercase tracking-wider text-ink-3">{k}</dt><dd className="mt-0.5 text-ink">{v}</dd></div>; }

function Inner() {
  const token = useSearchParams().get("token") || "";
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"read" | "sign">("read");
  const [typedName, setTypedName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!token) { setError("This link is incomplete. Open it from the email you received."); return; }
    call<View>(`/letter/verify?token=${encodeURIComponent(token)}`).then(setView).catch((e) => setError(e.message));
  }, [token]);
  async function confirm() { setBusy(true); setErr(null); try { const v = await call<View>(`/letter/acknowledge`, { method: "POST", body: JSON.stringify({ token, typed_name: typedName.trim() }) }); setView(v); setMode("read"); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } }

  if (error) return <Shell><Card><h1 className="text-[20px] font-semibold mb-2">This link doesn't work</h1><p className="text-ink-2">{error}</p><p className="text-ink-3 text-[13px] mt-3">Reply to the email you received and HR will send a fresh link.</p></Card></Shell>;
  if (!view) return <Shell><p className="text-ink-3">Loading your letter…</p></Shell>;
  const accent = view.entity.brand_color; const first = view.subject_name.split(" ")[0] || "there";
  const verb = view.kind === "appointment" ? "Accept" : "Acknowledge";
  return (
    <Shell accent={accent}>
      <div className="mb-6 flex items-center gap-3"><div className="h-9 w-9 rounded-lg" style={{ background: accent || "#4f46e5" }} /><div><div className="text-[13px] text-ink-3 uppercase tracking-wider">{view.word}</div><div className="font-semibold">{view.entity.legal_name}</div></div></div>
      {view.response && <Card tone="good"><h1 className="text-[20px] font-semibold mb-1">{view.kind === "appointment" ? `Welcome aboard, ${first}!` : "Thank you"}</h1>
        <p className="text-ink-2">Your {view.kind === "appointment" ? "acceptance" : "acknowledgement"} was recorded on {new Date(view.response.at).toLocaleString("en-IN", { dateStyle: "long", timeStyle: "short" })}{view.response.typed_name ? <> as <b>{view.response.typed_name}</b></> : null}. A copy stays with HR.</p></Card>}
      {!view.response && !view.can_respond && <Card tone="muted"><h1 className="text-[20px] font-semibold mb-1">This letter is no longer open</h1><p className="text-ink-2">{view.entity.hr_email ? <>Write to <a className="underline" href={`mailto:${view.entity.hr_email}`}>{view.entity.hr_email}</a> if you have a question.</> : null}</p></Card>}
      <Card>
        <h1 className="text-[22px] font-semibold leading-tight mb-1">Hi {first}, here is your {view.word}</h1>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-[14px] mt-4">
          {view.designation && <Row k="Designation" v={view.designation} />}
          <Row k={view.kind === "appointment" ? "Date of joining" : "Effective from"} v={fmt(view.effective_date)} />
          {view.old_ctc && <Row k="Current CTC" v={view.old_ctc} />}
          {view.total_ctc && <Row k={view.kind === "increment" ? "Revised CTC" : "Total CTC"} v={<b>{view.total_ctc}</b>} />}
          {view.ref_no && <Row k="Reference" v={<span className="font-mono text-[13px]">{view.ref_no}</span>} />}
        </dl>
        {view.has_letter && <a className="mt-5 inline-flex items-center gap-2 rounded-lg border border-line bg-surface px-4 py-2 text-[14px] font-medium hover:border-ink-3" href={`${BASE}/letter/letter.pdf?token=${encodeURIComponent(token)}`} target="_blank" rel="noopener">Read the full letter (PDF)</a>}
      </Card>
      {view.can_respond && !view.response && (
        <Card>
          {mode === "read" ? <button className="w-full rounded-lg px-4 py-3 text-white font-semibold" style={{ background: accent || "#4f46e5" }} onClick={() => setMode("sign")}>{verb} this letter</button> : (
            <div className="space-y-4">
              <h2 className="text-[17px] font-semibold">{verb} the letter</h2>
              <label className="block text-[14px]"><span className="text-ink-2">Type your full name as your signature</span><input className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2" value={typedName} onChange={(e) => setTypedName(e.target.value)} placeholder={view.subject_name} autoComplete="name" /></label>
              <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                <button className="rounded-lg px-4 py-2 text-white font-semibold disabled:opacity-50" style={{ background: accent || "#4f46e5" }} disabled={busy || typedName.trim().length < 2} onClick={confirm}>{busy ? "Recording…" : `Confirm ${verb.toLowerCase()}`}</button>
                <span className="text-[13px] text-ink-3">This link was sent only to your email address, so no code is needed.</span>
              </div>
              {err && <div className="text-[13.5px] text-rose-600 dark:text-rose-400">{err}</div>}
              <button className="text-[13px] text-ink-3 underline" onClick={() => { setMode("read"); setErr(null); }}>Back</button>
              <p className="text-[12.5px] text-ink-3">By confirming you {view.kind === "appointment" ? "accept the appointment and its terms" : "acknowledge the revised compensation"} as set out in the letter. Your name, the email this link was sent to, your IP address and the time are recorded.</p>
            </div>)}
        </Card>)}
      <p className="mt-8 text-center text-[12px] text-ink-3">{view.entity.legal_name}{view.entity.hr_email ? <> · <a className="underline" href={`mailto:${view.entity.hr_email}`}>{view.entity.hr_email}</a></> : null}</p>
    </Shell>
  );
}
