"use client";
/**
 * Candidate's offer page (public, magic-link token) — read the letter, accept or decline.
 *
 * The token only reaches this one offer. Responding needs a code emailed to the
 * address on file, so an acceptance carries a verified identity. Nothing here
 * is sent automatically: HR sends the link from the offer drawer.
 */
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";

const BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api";

interface View {
  candidate_name: string | null; candidate_email: string | null;
  entity: { legal_name: string; short_name: string; brand_color: string | null; hr_email: string | null; website: string | null };
  ref_no: string | null; designation: string; department: string | null;
  joining_date: string; validity_date: string; employment_type: string; fixed_term_end: string | null;
  work_location: { label: string; address: string | null; kind: string } | null; place_of_posting: string | null;
  fixed_ctc: string; variable_total: string | null; total_ctc: string; joining_bonus: string | null;
  status: string; can_respond: boolean; has_letter: boolean;
  response: { decision: string; typed_name: string | null; at: string } | null;
}

const fmt = (d: string | null) => d ? new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }) : "—";

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`${BASE}${path}`, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers || {}) } });
  if (!r.ok) {
    let msg = r.statusText;
    try { const j = await r.json(); msg = typeof j.detail === "string" ? j.detail : j.detail?.message || msg; } catch { /* keep statusText */ }
    throw new Error(msg);
  }
  return r.json();
}

export default function OfferPage() {
  return <Suspense fallback={<Shell><p className="text-ink-3">Loading…</p></Shell>}><OfferInner /></Suspense>;
}

function Shell({ children, accent }: { children: React.ReactNode; accent?: string | null }) {
  return (
    <main className="min-h-screen bg-surface-2 text-ink" style={{ ["--accent" as string]: accent || "#4f46e5" }}>
      <div className="mx-auto max-w-[680px] px-4 py-8 sm:py-14">{children}</div>
    </main>
  );
}

function OfferInner() {
  const token = useSearchParams().get("token") || "";
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"read" | "accept" | "decline">("read");
  const [typedName, setTypedName] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!token) { setError("This link is incomplete. Open it from the email you received."); return; }
    call<View>(`/offer/verify?token=${encodeURIComponent(token)}`).then(setView).catch((e) => setError(e.message));
  }, [token]);

  async function respond(decision: "accepted" | "declined") {
    setBusy(true); setErr(null);
    try {
      const v = await call<View>(`/offer/respond`, { method: "POST", body: JSON.stringify({ token, decision, typed_name: typedName.trim() || null, note: note.trim() || null }) });
      setView(v); setMode("read");
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  }

  if (error) return <Shell><Card><h1 className="text-[20px] font-semibold mb-2">This link doesn't work</h1><p className="text-ink-2">{error}</p><p className="text-ink-3 text-[13px] mt-3">If you received an offer, reply to that email and we will send a fresh link.</p></Card></Shell>;
  if (!view) return <Shell><p className="text-ink-3">Loading your offer…</p></Shell>;

  const accent = view.entity.brand_color;
  const first = (view.candidate_name || "").split(" ")[0] || "there";
  const closed = !view.can_respond;
  const where = view.work_location ? (view.work_location.kind === "remote" ? "Remote" : view.work_location.address || view.work_location.label) : view.place_of_posting;

  return (
    <Shell accent={accent}>
      <div className="mb-6 flex items-center gap-3">
        <div className="h-9 w-9 rounded-lg" style={{ background: accent || "#4f46e5" }} />
        <div><div className="text-[13px] text-ink-3 uppercase tracking-wider">Offer of employment</div><div className="font-semibold">{view.entity.legal_name}</div></div>
      </div>

      {view.response && (
        <Card tone={view.response.decision === "accepted" ? "good" : "muted"}>
          <h1 className="text-[20px] font-semibold mb-1">{view.response.decision === "accepted" ? `Welcome aboard, ${first}!` : "Thank you for letting us know"}</h1>
          <p className="text-ink-2">{view.response.decision === "accepted"
            ? <>Your acceptance was recorded on {new Date(view.response.at).toLocaleString("en-IN", { dateStyle: "long", timeStyle: "short" })}{view.response.typed_name ? <> as <b>{view.response.typed_name}</b></> : null}. We will be in touch about your joining on <b>{fmt(view.joining_date)}</b>.</>
            : <>Your response was recorded on {new Date(view.response.at).toLocaleString("en-IN", { dateStyle: "long", timeStyle: "short" })}. We wish you the very best.</>}</p>
        </Card>
      )}
      {!view.response && closed && (
        <Card tone="muted"><h1 className="text-[20px] font-semibold mb-1">This offer is no longer open</h1>
          <p className="text-ink-2">{view.status === "generated" ? `The response window closed on ${fmt(view.validity_date)}.` : `Status: ${view.status}.`} {view.entity.hr_email ? <>Write to <a className="underline" href={`mailto:${view.entity.hr_email}`}>{view.entity.hr_email}</a> if you'd like to talk.</> : null}</p></Card>
      )}

      <Card>
        <h1 className="text-[22px] font-semibold leading-tight mb-1">Hi {first}, here is your offer</h1>
        <p className="text-ink-2 mb-5">{view.entity.short_name} is pleased to offer you the position of <b>{view.designation}</b>{view.department ? ` in ${view.department}` : ""}.</p>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-[14px]">
          <Row k="Position" v={view.designation} />
          <Row k="Date of joining" v={fmt(view.joining_date)} />
          {view.employment_type === "fixed_term" && <Row k="Engagement" v={`Fixed term until ${fmt(view.fixed_term_end)}`} />}
          {where && <Row k="Place of work" v={where} />}
          <Row k="Total CTC (annual)" v={<b>{view.total_ctc}</b>} />
          {view.variable_total && <Row k="Of which variable, up to" v={view.variable_total} />}
          {view.joining_bonus && <Row k="Joining bonus" v={view.joining_bonus} />}
          <Row k="Please respond by" v={<span className={closed ? "text-ink-3" : "text-amber-700 dark:text-amber-400"}>{fmt(view.validity_date)}</span>} />
          {view.ref_no && <Row k="Reference" v={<span className="font-mono text-[13px]">{view.ref_no}</span>} />}
        </dl>
        {view.has_letter && (
          <a className="mt-5 inline-flex items-center gap-2 rounded-lg border border-line bg-surface px-4 py-2 text-[14px] font-medium hover:border-ink-3"
            href={`${BASE}/offer/letter.pdf?token=${encodeURIComponent(token)}`} target="_blank" rel="noopener">Read the full letter (PDF)</a>
        )}
      </Card>

      {view.can_respond && !view.response && (
        <Card>
          {mode === "read" && (
            <div className="flex flex-col sm:flex-row gap-3">
              <button className="flex-1 rounded-lg px-4 py-3 text-white font-semibold" style={{ background: accent || "#4f46e5" }} onClick={() => { setMode("accept"); setErr(null); }}>Accept this offer</button>
              <button className="flex-1 rounded-lg border border-line bg-surface px-4 py-3 font-medium text-ink-2 hover:text-ink" onClick={() => { setMode("decline"); setErr(null); }}>Decline</button>
            </div>
          )}
          {mode !== "read" && (
            <div className="space-y-4">
              <h2 className="text-[17px] font-semibold">{mode === "accept" ? "Accept the offer" : "Decline the offer"}</h2>
              {mode === "accept" && (
                <label className="block text-[14px]"><span className="text-ink-2">Type your full name as your signature</span>
                  <input className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2" value={typedName} onChange={(e) => setTypedName(e.target.value)} placeholder={view.candidate_name || "Full name"} autoComplete="name" /></label>
              )}
              {mode === "decline" && (
                <label className="block text-[14px]"><span className="text-ink-2">Anything you'd like to tell us? (optional)</span>
                  <textarea className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></label>
              )}
              <div className="flex flex-col sm:flex-row gap-3">
                <button className="rounded-lg px-4 py-2 text-white font-semibold disabled:opacity-50" style={{ background: mode === "accept" ? (accent || "#4f46e5") : "#6b7280" }} disabled={busy || (mode === "accept" && typedName.trim().length < 2)} onClick={() => respond(mode === "accept" ? "accepted" : "declined")}>
                  {busy ? "Recording…" : mode === "accept" ? "Confirm acceptance" : "Confirm decline"}</button>
              </div>
              {err && <div className="text-[13.5px] text-rose-600 dark:text-rose-400">{err}</div>}
              <button className="text-[13px] text-ink-3 underline" onClick={() => { setMode("read"); setErr(null); }}>Back</button>
              {mode === "accept" && <p className="text-[12.5px] text-ink-3">By confirming, you accept the offer and its annexures as set out in the letter. Your name, the email this link was sent to, your IP address and the time are recorded with your acceptance.</p>}
            </div>
          )}
        </Card>
      )}

      <p className="mt-8 text-center text-[12px] text-ink-3">{view.entity.legal_name}{view.entity.hr_email ? <> · <a className="underline" href={`mailto:${view.entity.hr_email}`}>{view.entity.hr_email}</a></> : null}{view.entity.website ? <> · {view.entity.website}</> : null}</p>
    </Shell>
  );
}

function Card({ children, tone }: { children: React.ReactNode; tone?: "good" | "muted" }) {
  const ring = tone === "good" ? "border-emerald-300 dark:border-emerald-700" : "border-line";
  return <section className={`mb-4 rounded-2xl border ${ring} bg-surface p-5 sm:p-7 shadow-sm`}>{children}</section>;
}
function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return <div><dt className="text-[12px] uppercase tracking-wider text-ink-3">{k}</dt><dd className="mt-0.5 text-ink">{v}</dd></div>;
}
