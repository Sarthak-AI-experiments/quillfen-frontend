"use client";

/**
 * Vendor self-registration — the vendor's own page, outside the admin shell,
 * behind the token in the invite email. Every field autosaves against the
 * link; documents upload straight away; Submit hands it to Acme for review.
 */
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Alert, Button, Checkbox, Input, Select, Tag } from "antd";

const BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api";

type Payload = Record<string, Record<string, unknown>>;
interface View {
  state: string; expires_at: string | null; expires_label?: string; invited_by_name?: string;
  contact_name?: string | null; contact_email?: string; company_hint?: string | null; invite_note?: string | null;
  review_note?: string | null; payload?: Payload; documents?: Doc[]; missing?: string[]; submitted_at?: string | null;
}
interface Doc { id: string; name: string; doc_type: string | null; size_bytes: number | null }

const SKILLS = ["Java", "Python", "AI / ML", "Data Engineering", "QA Automation", "Mobile", "DevOps / Cloud", "SAP", "Salesforce", ".NET", "Frontend", "Business Analysis"];
const CITIES = ["NCR", "Bengaluru", "Pune", "Hyderabad", "Chennai", "Mumbai", "Kolkata", "Remote"];
const FREE_MAIL = ["gmail.com", "googlemail.com", "yahoo.com", "yahoo.in", "yahoo.co.in", "outlook.com", "hotmail.com", "live.com", "rediffmail.com", "rediff.com", "protonmail.com", "proton.me", "icloud.com", "me.com", "aol.com", "zoho.com", "ymail.com"];
const isFree = (e: string) => { const d = e.trim().toLowerCase().split("@")[1]; return !!d && FREE_MAIL.includes(d); };
const DOCS: { type: string; label: string; required?: boolean }[] = [
  { type: "gst", label: "GST certificate", required: true }, { type: "pan", label: "PAN", required: true },
  { type: "company_profile", label: "Company profile" }, { type: "msme", label: "MSME / Udyam" }, { type: "cancelled_cheque", label: "Cancelled cheque" },
];

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <div className="mx-auto max-w-3xl px-5 py-8">
        <div className="flex items-center justify-between mb-5">
          {/* The company logo as the website shows it (CDN, public); the app lockup is the fallback. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand-lockup.png" alt="Acme Software" className="h-7 w-auto"
            onError={(e) => { const el = e.currentTarget; el.onerror = null; el.src = "/brand-lockup.png"; }} />
          <span className="text-xs text-slate-500">Vendor registration</span>
        </div>
        {children}
      </div>
    </div>
  );
}

function Field({ label, required, children, hint }: { label: string; required?: boolean; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="block text-xs text-slate-600 mb-1">{label}{required && <span className="text-red-600"> *</span>}</span>
      {children}
      {hint && <span className="block text-[11px] text-slate-400 mt-0.5">{hint}</span>}
    </label>
  );
}

export default function VendorRegisterPage() {
  return <Suspense fallback={<Shell><p className="text-slate-500">Loading…</p></Shell>}><Inner /></Suspense>;
}

function Inner() {
  const t = useSearchParams().get("t") || "";
  const [view, setView] = useState<View | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [p, setP] = useState<Payload>({});
  const [docs, setDocs] = useState<Doc[]>([]);
  const [missing, setMissing] = useState<string[]>([]);
  const [saved, setSaved] = useState<"idle" | "saving" | "saved">("idle");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [newLinkAsked, setNewLinkAsked] = useState(false);
  const timer = useRef<number | null>(null);
  const pending = useRef<Payload>({});

  useEffect(() => {
    if (!t) { setErr("This link is not valid."); return; }
    fetch(`${BASE}/vendor-register?t=${encodeURIComponent(t)}`).then(async (r) => {
      if (!r.ok) { setErr("This link is not valid."); return; }
      const v: View = await r.json();
      setView(v); setP(v.payload || {}); setDocs(v.documents || []); setMissing(v.missing || []);
      if (v.state === "submitted") setDone(true);
      // Country defaults to India — and the default is saved, so it never shows as missing.
      if (v.state !== "submitted" && !(v.payload?.company as Record<string, unknown> | undefined)?.country) {
        setP((prev) => ({ ...prev, company: { ...(prev.company || {}), country: "India" } }));
        pending.current = { ...pending.current, company: { ...(pending.current.company || {}), country: "India" } };
        if (timer.current) window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => void flush(), 700);
      }
    }).catch(() => setErr("Could not reach Acme. Please try again in a minute."));
  }, [t]);

  const flush = useCallback(async () => {
    const body = pending.current; pending.current = {};
    if (!Object.keys(body).length) return;
    setSaved("saving");
    const r = await fetch(`${BASE}/vendor-register?t=${encodeURIComponent(t)}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ payload: body }) });
    if (r.ok) { const j = await r.json(); setMissing(j.missing || []); setSaved("saved"); } else setSaved("idle");
  }, [t]);

  function set(sec: string, key: string, value: unknown) {
    setP((prev) => ({ ...prev, [sec]: { ...(prev[sec] || {}), [key]: value } }));
    pending.current = { ...pending.current, [sec]: { ...(pending.current[sec] || {}), [key]: value } };
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), 700);
  }
  const g = (sec: string, key: string) => (p[sec]?.[key] as string | undefined) ?? "";
  const ga = (sec: string, key: string) => (p[sec]?.[key] as string[] | undefined) ?? [];

  async function upload(type: string, file: File) {
    const form = new FormData(); form.append("file", file); form.append("doc_type", type);
    const r = await fetch(`${BASE}/vendor-register/documents?t=${encodeURIComponent(t)}`, { method: "POST", body: form });
    if (!r.ok) { alert("Upload failed — keep files under 15 MB."); return; }
    const j = await r.json();
    setDocs((d) => [...d.filter((x) => !(x.doc_type === type && (type === "gst" || type === "pan"))), { id: j.id, name: j.name, doc_type: j.doc_type, size_bytes: j.size_bytes }]);
    setMissing(j.missing || []);
  }
  async function removeDoc(id: string) {
    const r = await fetch(`${BASE}/vendor-register/documents/${id}?t=${encodeURIComponent(t)}`, { method: "DELETE" });
    if (r.ok) { const j = await r.json(); setDocs((d) => d.filter((x) => x.id !== id)); setMissing(j.missing || []); }
  }
  async function submit() {
    await flush();
    setSubmitting(true);
    const r = await fetch(`${BASE}/vendor-register/submit?t=${encodeURIComponent(t)}`, { method: "POST" });
    setSubmitting(false);
    if (r.ok) setDone(true);
    else { const j = await r.json().catch(() => ({})); setMissing(j?.detail?.missing || missing); window.scrollTo({ top: 0, behavior: "smooth" }); }
  }
  async function askNewLink() {
    await fetch(`${BASE}/vendor-register/new-link?t=${encodeURIComponent(t)}`, { method: "POST" });
    setNewLinkAsked(true);
  }

  if (err) return <Shell><Alert type="error" showIcon message={err} description="If you received this link from Acme, reply to that email and we'll send a fresh one." /></Shell>;
  if (!view) return <Shell><p className="text-slate-500">Loading…</p></Shell>;
  if (view.state === "expired") return (
    <Shell>
      <Alert type="warning" showIcon message="This link has expired" description={<div className="space-y-2"><div>Registration links are valid for 14 days{view.expires_at ? ` — this one ended ${new Date(view.expires_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}` : ""}. Your saved answers are kept.</div>{newLinkAsked ? <div className="text-green-700">Asked. Your Acme contact will send a new link.</div> : <Button onClick={askNewLink}>Send me a new link</Button>}</div>} />
    </Shell>
  );
  if (["approved", "declined", "withdrawn", "closed"].includes(view.state)) return (
    <Shell><Alert type="info" showIcon message="This registration is closed" description={view.state === "approved" ? "Your profile was approved — check your inbox for the welcome email and agreement." : "Thank you for your interest. Reply to the invite email if you have a question."} /></Shell>
  );
  if (done) return (
    <Shell>
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
        <div className="text-3xl mb-2">✅</div>
        <h2 className="text-lg font-semibold m-0">Submitted — thank you{view.contact_name ? `, ${view.contact_name.split(" ")[0]}` : ""}</h2>
        <p className="text-slate-600 text-sm mt-2">{view.invited_by_name || "Acme"} will review it, usually within two working days. You&rsquo;ll hear back at <b>{view.contact_email}</b>.</p>
      </div>
    </Shell>
  );

  const missingFields = missing.filter((m) => !m.includes("certificate") && m !== "Declaration");
  const missingDocs = missing.filter((m) => m.includes("certificate"));
  const canSubmit = missing.length === 0;

  return (
    <Shell>
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-6 pt-5 pb-4 border-b border-slate-200">
          <h1 className="text-xl font-semibold m-0">Complete your vendor profile</h1>
          <p className="text-slate-600 text-sm mt-1 max-w-xl">
            {view.contact_name ? `${view.contact_name.split(" ")[0]}, ` : ""}{view.invited_by_name || "Acme Software"} invited {view.company_hint ? view.company_hint : "you"} to register as a vendor. Ten minutes; you can save and come back with the same link until <b>{view.expires_label || "the date in your email"}</b>.
          </p>
          {view.invite_note && <div className="mt-3 text-sm text-slate-700 border-l-2 border-blue-300 pl-3">“{view.invite_note}” <span className="text-slate-400">— {view.invited_by_name}</span></div>}
          {view.review_note && <Alert className="!mt-3" type="warning" showIcon message="Changes requested" description={view.review_note} />}
        </div>

        {/* Company */}
        <section className="px-6 py-5 border-b border-slate-200">
          <h2 className="text-sm font-semibold m-0">Company</h2><p className="text-xs text-slate-500 mt-0.5 mb-3">The legal entity we&rsquo;ll contract with.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Legal name" required><Input value={g("company", "legal_name")} onChange={(e) => set("company", "legal_name", e.target.value)} placeholder="Your Company Pvt. Ltd." /></Field>
            <Field label="Brand / trading name"><Input value={g("company", "brand")} onChange={(e) => set("company", "brand", e.target.value)} /></Field>
            <Field label="Website"><Input value={g("company", "website")} onChange={(e) => set("company", "website", e.target.value)} placeholder="company.com" /></Field>
            <Field label="LinkedIn page"><Input value={g("company", "linkedin")} onChange={(e) => set("company", "linkedin", e.target.value)} placeholder="linkedin.com/company/…" /></Field>
            <Field label="Registered address" required><Input value={g("company", "address")} onChange={(e) => set("company", "address", e.target.value)} /></Field>
            <div className="grid grid-cols-3 gap-2">
              <Field label="City" required><Input value={g("company", "city")} onChange={(e) => set("company", "city", e.target.value)} /></Field>
              <Field label="State"><Input value={g("company", "state")} onChange={(e) => set("company", "state", e.target.value)} /></Field>
              <Field label="Country" required><Input value={g("company", "country")} onChange={(e) => set("company", "country", e.target.value)} /></Field>
            </div>
            <Field label="Year founded"><Input value={g("company", "founded_year")} onChange={(e) => set("company", "founded_year", e.target.value)} placeholder="2017" /></Field>
            <Field label="Team size"><Select className="w-full" value={g("company", "team_size") || undefined} onChange={(v) => set("company", "team_size", v)} options={["1–10", "11–50", "51–200", "201–500", "500+"].map((x) => ({ value: x, label: x }))} placeholder="Pick one" /></Field>
          </div>
        </section>

        {/* Contacts */}
        <section className="px-6 py-5 border-b border-slate-200 bg-slate-50/60">
          <h2 className="text-sm font-semibold m-0">Contacts</h2><p className="text-xs text-slate-500 mt-0.5 mb-3">Who we talk to for requirements, and who signs.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Primary contact (SPOC)" required><Input value={g("contacts", "spoc_name")} onChange={(e) => set("contacts", "spoc_name", e.target.value)} /></Field>
            <Field label="Designation"><Input value={g("contacts", "spoc_designation")} onChange={(e) => set("contacts", "spoc_designation", e.target.value)} placeholder="Head of Delivery" /></Field>
            <Field label="Email" required hint={isFree(g("contacts", "spoc_email") || view.contact_email || "") ? "Please use a company email address — personal mailboxes aren't accepted." : "The address this invite came to."}><Input status={isFree(g("contacts", "spoc_email") || view.contact_email || "") ? "error" : undefined} value={g("contacts", "spoc_email") || view.contact_email || ""} onChange={(e) => set("contacts", "spoc_email", e.target.value)} /></Field>
            <Field label="Mobile" required><Input value={g("contacts", "spoc_phone")} onChange={(e) => set("contacts", "spoc_phone", e.target.value)} placeholder="+91 …" /></Field>
            <Field label="Authorised signatory (for the agreement)" required><Input value={g("contacts", "signatory_name")} onChange={(e) => set("contacts", "signatory_name", e.target.value)} /></Field>
            <Field label="Signatory designation"><Input value={g("contacts", "signatory_designation")} onChange={(e) => set("contacts", "signatory_designation", e.target.value)} placeholder="Director" /></Field>
            <Field label="Signatory email" required hint={isFree(g("contacts", "signatory_email")) ? "Please use a company email address." : undefined}><Input status={isFree(g("contacts", "signatory_email")) ? "error" : undefined} value={g("contacts", "signatory_email")} onChange={(e) => set("contacts", "signatory_email", e.target.value)} /></Field>
            <Field label="Accounts / invoicing contact" hint="Name and email, if different from the SPOC."><Input value={g("contacts", "accounts_email")} onChange={(e) => set("contacts", "accounts_email", e.target.value)} placeholder="accounts@company.com" /></Field>
          </div>
        </section>

        {/* Capabilities */}
        <section className="px-6 py-5 border-b border-slate-200">
          <h2 className="text-sm font-semibold m-0">Capabilities</h2><p className="text-xs text-slate-500 mt-0.5 mb-3">What we should send you — this drives which requirements you see.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Vendor type" required>
              <div className="flex gap-2 flex-wrap">{[["staffing", "Staffing (bench)"], ["recruitment", "Recruitment"]].map(([v, l]) => (
                <Tag.CheckableTag key={v} checked={ga("capabilities", "vendor_type").includes(v)} onChange={(on) => set("capabilities", "vendor_type", on ? [...ga("capabilities", "vendor_type"), v] : ga("capabilities", "vendor_type").filter((x) => x !== v))} className="!px-3 !py-1 border border-slate-300">{l}</Tag.CheckableTag>))}</div>
            </Field>
            <Field label="Bench size today"><Select className="w-full" value={g("capabilities", "bench_size") || undefined} onChange={(v) => set("capabilities", "bench_size", v)} options={["none yet", "1–10", "11–25", "25–50", "50+"].map((x) => ({ value: x, label: x }))} placeholder="Pick one" /></Field>
            <div className="sm:col-span-2"><Field label="Skills you place" required>
              <Select mode="tags" className="w-full" value={ga("capabilities", "skills")} onChange={(v) => set("capabilities", "skills", v)} options={SKILLS.map((s) => ({ value: s, label: s }))} placeholder="Pick or type" />
            </Field></div>
            <div className="sm:col-span-2"><Field label="Locations you can staff">
              <Select mode="tags" className="w-full" value={ga("capabilities", "locations")} onChange={(v) => set("capabilities", "locations", v)} options={CITIES.map((s) => ({ value: s, label: s }))} placeholder="Pick or type" />
            </Field></div>
          </div>
        </section>

        {/* Commercials */}
        <section className="px-6 py-5 border-b border-slate-200 bg-slate-50/60">
          <h2 className="text-sm font-semibold m-0">Commercials</h2><p className="text-xs text-slate-500 mt-0.5 mb-3">Our standard terms up front, so nothing surprises at agreement time. Bank details come with the signed agreement, not here.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Payment terms"><Input value="45 days from invoice" disabled /></Field>
            <Field label="Your markup expectation"><Input value={g("commercials", "markup")} onChange={(e) => set("commercials", "markup", e.target.value)} placeholder="e.g. 15% on the resource rate" /></Field>
            <Field label="GSTIN" required><Input value={g("commercials", "gstin")} onChange={(e) => set("commercials", "gstin", e.target.value.toUpperCase())} placeholder="15 characters — 22AAAAA0000A1Z5" maxLength={15} /></Field>
            <Field label="PAN" required><Input value={g("commercials", "pan")} onChange={(e) => set("commercials", "pan", e.target.value.toUpperCase())} placeholder="10 characters — AAAAA0000A" maxLength={10} /></Field>
            <Field label="MSME / Udyam number"><Input value={g("commercials", "msme")} onChange={(e) => set("commercials", "msme", e.target.value)} placeholder="optional" /></Field>
          </div>
        </section>

        {/* Documents */}
        <section className="px-6 py-5 border-b border-slate-200">
          <h2 className="text-sm font-semibold m-0">Documents</h2><p className="text-xs text-slate-500 mt-0.5 mb-3">PDF or images, up to 15 MB each. GST and PAN are required.</p>
          <div className="space-y-2">
            {DOCS.map((d) => {
              const have = docs.filter((x) => x.doc_type === d.type);
              return (
                <div key={d.type} className="flex items-center gap-3 py-2 border-b border-slate-100 text-sm">
                  <div className="w-40 shrink-0">{d.label}{d.required && <span className="text-red-600"> *</span>}</div>
                  <div className="flex-1 min-w-0 text-slate-600 truncate">{have.length ? have.map((h) => <span key={h.id} className="inline-flex items-center gap-1 mr-2">{h.name} <button className="text-slate-400 hover:text-red-600" onClick={() => void removeDoc(h.id)} aria-label="remove">✕</button></span>) : <span className="text-slate-400">not uploaded</span>}</div>
                  <label className="cursor-pointer text-blue-700 text-sm shrink-0">{have.length ? "Replace" : "Upload"}<input type="file" className="hidden" accept=".pdf,.png,.jpg,.jpeg" onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(d.type, f); e.currentTarget.value = ""; }} /></label>
                </div>
              );
            })}
          </div>
        </section>

        {/* Review & submit */}
        <section className="px-6 py-5">
          <h2 className="text-sm font-semibold m-0">Review &amp; submit</h2>
          <p className="text-xs text-slate-500 mt-0.5 mb-3">Once submitted, Acme reviews it. You&rsquo;ll hear back by email, usually within two working days.</p>
          {(missingFields.length > 0 || missingDocs.length > 0) && (saved !== "idle" || docs.length > 0) && (
            <Alert className="!mb-3" type="warning" showIcon message={`Still needed: ${[...missingFields, ...missingDocs].join(", ")}`} />
          )}
          <Checkbox checked={!!p.declaration?.accepted} onChange={(e) => set("declaration", "accepted", e.target.checked)}>
            <span className="text-sm text-slate-700">I confirm the details are accurate and I&rsquo;m authorised to share them on behalf of {g("company", "legal_name") || "my company"}.</span>
          </Checkbox>
          <div className="flex items-center justify-between gap-3 mt-5 flex-wrap">
            <span className="text-xs text-slate-500">{saved === "saving" ? "Saving…" : saved === "saved" ? "Saved" : "Autosaves as you type"} · this link works until {view.expires_label}</span>
            <Button type="primary" size="large" disabled={!canSubmit} loading={submitting} onClick={() => void submit()}>Submit for review</Button>
          </div>
        </section>
      </div>
    </Shell>
  );
}
