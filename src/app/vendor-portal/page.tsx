"use client";

/** Vendor portal — public, no login (Phase 2).
 *
 *  A vendor opens this from the requirement email and sends profiles back with
 *  their quoted rate. It talks to /vendor-portal directly with the share token;
 *  there is no session, so it deliberately does NOT use the authenticated api
 *  client or any of the admin shell.
 *
 *  It shows the snapshot the vendor was sent, never the live requirement. */
import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";

const BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api";

interface PortalView {
  vendor_name: string | null;
  contact_name: string | null;
  title: string;
  description: string | null;
  monthly_rate: number | null;
  rate_currency: string | null;
  status: string;
  profiles_submitted: number;
  expires_at: string | null;
}

interface ExpiredInfo {
  code: string;
  message: string;
  requirement?: string | null;
  contact_name?: string | null;
  contact_email?: string | null;
  can_request_new?: boolean;
}

interface ProfileDraft {
  key: number;
  full_name: string;
  email: string;
  phone: string;
  quoted_monthly_rate: string;
  notes: string;
  cv_s3_key?: string;
  cv_filename?: string;
  uploading?: boolean;
  uploadError?: string;
}

/** "28 Aug 2026" — unambiguous in every locale, unlike toLocaleDateString. */
function dateLabel(iso: string): string {
  const d = new Date(iso);
  const m = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][d.getMonth()];
  return `${d.getDate()} ${m} ${d.getFullYear()}`;
}

function money(n: number | null, cur: string | null): string {
  if (n == null) return "";
  const sym = ({ INR: "₹", USD: "$", GBP: "£", EUR: "€" } as Record<string, string>)[(cur || "INR").toUpperCase()] || "";
  return `${sym}${n.toLocaleString()}`;
}

let nextKey = 1;
const blankProfile = (): ProfileDraft => ({
  key: nextKey++, full_name: "", email: "", phone: "", quoted_monthly_rate: "", notes: "",
});

export default function VendorPortalPage() {
  return (
    <Suspense fallback={<Shell><p className="text-slate-500">Loading…</p></Shell>}>
      <Portal />
    </Suspense>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <div className="mx-auto max-w-3xl px-5 py-10">
        <div className="mb-6 flex items-center gap-2">
          <span className="text-lg font-semibold tracking-tight">acme</span>
          <span className="text-lg text-indigo-600">one</span>
        </div>
        {children}
      </div>
    </div>
  );
}

function Portal() {
  const params = useSearchParams();
  const token = params.get("t") || "";

  const [view, setView] = useState<PortalView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState<ExpiredInfo | null>(null);
  const [requesting, setRequesting] = useState<"idle" | "sending" | "sent">("idle");
  const [requestError, setRequestError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [profiles, setProfiles] = useState<ProfileDraft[]>([blankProfile()]);
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  const load = useCallback(async () => {
    if (!token) { setError("This link is missing its code. Please use the link from the email."); setLoading(false); return; }
    try {
      const r = await fetch(`${BASE}/vendor-portal?t=${encodeURIComponent(token)}`);
      const body = await r.json().catch(() => ({}));
      if (!r.ok) {
        const d = body?.detail;
        if (r.status === 410 && d && typeof d === "object") setExpired(d as ExpiredInfo);
        else setError(typeof d === "string" ? d : "This link is not valid.");
        return;
      }
      setView(body as PortalView);
    } catch {
      setError("We couldn't reach Acme. Please check your connection and try again.");
    } finally { setLoading(false); }
  }, [token]);

  useEffect(() => { void load(); }, [load]);

  function patch(key: number, field: keyof ProfileDraft, value: string) {
    setProfiles((ps) => ps.map((p) => (p.key === key ? { ...p, [field]: value } : p)));
  }

  async function upload(key: number, file: File) {
    setProfiles((ps) => ps.map((p) => (p.key === key ? { ...p, uploading: true, uploadError: undefined } : p)));
    try {
      const q = new URLSearchParams({ t: token, filename: file.name, content_type: file.type });
      const pres = await fetch(`${BASE}/vendor-portal/upload-url?${q}`, { method: "POST" });
      const signed = await pres.json();
      if (!pres.ok) throw new Error(signed?.detail || "Upload failed");
      const put = await fetch(signed.upload_url, {
        method: "PUT", body: file, headers: signed.headers || {},
      });
      if (!put.ok) throw new Error("Upload failed");
      setProfiles((ps) => ps.map((p) => (p.key === key
        ? { ...p, uploading: false, cv_s3_key: signed.s3_key, cv_filename: file.name }
        : p)));
    } catch (e) {
      setProfiles((ps) => ps.map((p) => (p.key === key
        ? { ...p, uploading: false, uploadError: (e as Error).message || "Upload failed" }
        : p)));
    }
  }

  async function requestLink() {
    setRequesting("sending");
    setRequestError(null);
    try {
      const r = await fetch(
        `${BASE}/vendor-portal/request-link?t=${encodeURIComponent(token)}`,
        { method: "POST" },
      );
      // fetch() does NOT throw on 4xx/5xx. Without this check a rate-limited
      // or failed request still showed "We've let them know" — telling an
      // outsider their message was delivered when it never was.
      if (!r.ok) {
        setRequestError(
          r.status === 429
            ? "You've already asked recently. Please give them a little time."
            : "We couldn't pass that on. Please reply to the original email instead.",
        );
        setRequesting("idle");
        return;
      }
      setRequesting("sent");
    } catch {
      setRequestError("We couldn't reach the server. Please reply to the original email instead.");
      setRequesting("idle");
    }
  }

  async function submit() {
    // A CV only gets its s3 key when the PUT finishes. Submitting mid-upload
    // would send cv_s3_key: undefined and create the profile with NO resume,
    // silently — the vendor believes they sent one.
    if (profiles.some((p) => p.uploading)) {
      setError("A CV is still uploading — one moment.");
      return;
    }
    const brokenUpload = profiles.find((p) => p.uploadError && p.full_name.trim());
    if (brokenUpload) {
      setError("A CV didn't upload. Try again, or remove the file before sending.");
      return;
    }
    const filled = profiles.filter((p) => p.full_name.trim());
    if (!filled.length && !message.trim()) {
      setError("Add at least one profile, or write a message.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const r = await fetch(`${BASE}/vendor-portal/submit?t=${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: message.trim() || undefined,
          profiles: filled.map((p) => ({
            full_name: p.full_name.trim(),
            email: p.email.trim() || undefined,
            phone: p.phone.trim() || undefined,
            quoted_monthly_rate: p.quoted_monthly_rate ? Number(p.quoted_monthly_rate.replace(/,/g, "")) : undefined,
            notes: p.notes.trim() || undefined,
            cv_s3_key: p.cv_s3_key,
            cv_filename: p.cv_filename,
          })),
        }),
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) { setError(body?.detail || "We couldn't submit those profiles."); return; }
      setView(body as PortalView);
      setDone(true);
    } catch {
      setError("We couldn't reach Acme. Please try again.");
    } finally { setSubmitting(false); }
  }

  const uploadingCount = profiles.filter((p) => p.uploading).length;

  if (loading) return <Shell><p className="text-slate-500">Loading…</p></Shell>;

  if (expired) {
    return (
      <Shell>
        <div className="rounded-2xl border border-amber-200 bg-white p-8">
          <h1 className="text-lg font-semibold mb-1">This link has expired</h1>
          <p className="text-sm text-slate-600 mb-4">
            Links stay open for 21 days. {expired.requirement
              ? <>The requirement — <span className="font-medium text-slate-800">{expired.requirement}</span> — may still be open.</>
              : "The requirement may still be open."}
          </p>

          {requesting === "sent" ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              We&apos;ve let {expired.contact_name || "the recruiter"} know. They&apos;ll email you a fresh link shortly.
            </div>
          ) : (
            <>
              <button
                onClick={requestLink}
                disabled={requesting === "sending"}
                className="w-full rounded-xl bg-indigo-600 px-4 py-2.5 font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                {requesting === "sending" ? "Asking…" : "Ask for a new link"}
              </button>
              {requestError && (
                <p role="alert" className="mt-2 text-center text-sm text-rose-600">
                  {requestError}
                </p>
              )}
              {expired.contact_name && (
                <p className="mt-3 text-center text-sm text-slate-500">
                  or contact {expired.contact_name}
                  {expired.contact_email && (
                    <> at <a className="text-indigo-600 hover:underline"
                      href={`mailto:${expired.contact_email}?subject=${encodeURIComponent(`New link — ${expired.requirement || "requirement"}`)}`}>
                      {expired.contact_email}</a></>
                  )}
                </p>
              )}
            </>
          )}
        </div>
      </Shell>
    );
  }

  if (error && !view) {
    return (
      <Shell>
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
          <h1 className="text-lg font-semibold mb-2">This link can&apos;t be opened</h1>
          <p className="text-slate-600 text-sm">{error}</p>
        </div>
      </Shell>
    );
  }

  if (done && view) {
    return (
      <Shell>
        <div className="rounded-2xl border border-emerald-200 bg-white p-8 text-center">
          <div className="text-3xl mb-2">✓</div>
          <h1 className="text-lg font-semibold mb-1">Thank you — we have your profiles</h1>
          <p className="text-slate-600 text-sm">
            {view.profiles_submitted} profile{view.profiles_submitted === 1 ? "" : "s"} received for{" "}
            <span className="font-medium">{view.title}</span>. The recruiter will be in touch.
          </p>
          <button
            onClick={() => { setDone(false); setProfiles([blankProfile()]); setMessage(""); }}
            className="mt-5 text-sm text-indigo-600 hover:underline"
          >
            Send more profiles
          </button>
        </div>
      </Shell>
    );
  }

  if (!view) return <Shell><p className="text-slate-500">Loading…</p></Shell>;

  const expiresSoon = view.expires_at
    ? (new Date(view.expires_at).getTime() - Date.now()) / 86400000 < 4
    : false;

  return (
    <Shell>
      {/* The requirement, exactly as it was sent to this vendor. */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 mb-4">
        {view.contact_name && (
          <p className="text-sm text-slate-500 mb-1">Hello {view.contact_name},</p>
        )}
        <h1 className="text-xl font-semibold tracking-tight mb-1">{view.title}</h1>
        {view.monthly_rate != null && (
          <p className="text-sm text-slate-600 mb-3">
            Rate offered: <span className="font-medium text-slate-900">
              {money(view.monthly_rate, view.rate_currency)}/month
            </span>
          </p>
        )}
        {view.description && (
          <div className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed border-t border-slate-100 pt-3 mt-3">
            {view.description}
          </div>
        )}
        {expiresSoon && view.expires_at && (
          <p className="mt-3 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            This link expires on {dateLabel(view.expires_at)} — ask your contact
            for a fresh one if you need longer.
          </p>
        )}
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <h2 className="font-semibold mb-1">Share matching profiles</h2>
        <p className="text-sm text-slate-500 mb-4">
          Add one row per candidate. A CV and your monthly rate help us move faster.
        </p>

        <div className="space-y-3">
          {profiles.map((p, i) => (
            <div key={p.key} className="rounded-xl border border-slate-200 p-4">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-semibold text-slate-500">Candidate {i + 1}</span>
                {profiles.length > 1 && (
                  <button
                    onClick={() => setProfiles((ps) => ps.filter((x) => x.key !== p.key))}
                    className="text-xs text-slate-400 hover:text-red-600"
                  >
                    Remove
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Full name" required>
                  <input
                    className={inputCls} value={p.full_name}
                    onChange={(e) => patch(p.key, "full_name", e.target.value)}
                    placeholder="Priya Sharma"
                  />
                </Field>
                <Field label={`Monthly rate ${view.rate_currency || "INR"}`}>
                  <input
                    className={inputCls} value={p.quoted_monthly_rate} inputMode="numeric"
                    onChange={(e) => patch(p.key, "quoted_monthly_rate", e.target.value)}
                    placeholder="120000"
                  />
                </Field>
                <Field label="Email">
                  <input
                    className={inputCls} type="email" value={p.email}
                    onChange={(e) => patch(p.key, "email", e.target.value)}
                    placeholder="priya@example.com"
                  />
                </Field>
                <Field label="Phone">
                  <input
                    className={inputCls} value={p.phone}
                    onChange={(e) => patch(p.key, "phone", e.target.value)}
                    placeholder="+91 …"
                  />
                </Field>
              </div>

              <div className="mt-3">
                <label className="block text-xs font-medium text-slate-600 mb-1">CV (PDF or Word)</label>
                {p.cv_filename ? (
                  <div className="flex items-center gap-2 text-sm">
                    <span className="text-emerald-700">✓ {p.cv_filename}</span>
                    {/* Actually replaces: picking a new file overwrites the
                        old key. The previous version discarded the upload
                        first and left a bare file input, so a stray click
                        lost a finished upload with no way back. */}
                    <label className="text-xs text-slate-400 hover:text-slate-700 cursor-pointer underline">
                      replace
                      <input
                        type="file" accept=".pdf,.doc,.docx" className="hidden"
                        disabled={p.uploading}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void upload(p.key, f);
                          e.target.value = "";
                        }}
                      />
                    </label>
                  </div>
                ) : (
                  <input
                    type="file" accept=".pdf,.doc,.docx"
                    disabled={p.uploading}
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(p.key, f); }}
                    className="text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-sm hover:file:bg-slate-200"
                  />
                )}
                {p.uploading && <p className="text-xs text-slate-500 mt-1">Uploading…</p>}
                {p.uploadError && (
                  <p className="text-xs text-red-600 mt-1">
                    {p.uploadError}{" "}
                    <button
                      className="underline"
                      onClick={() => setProfiles((ps) => ps.map((x) => (x.key === p.key
                        ? { ...x, uploadError: undefined } : x)))}
                    >
                      dismiss and send without a CV
                    </button>
                  </p>
                )}
              </div>

              <div className="mt-3">
                <Field label="Anything we should know">
                  <input
                    className={inputCls} value={p.notes}
                    onChange={(e) => patch(p.key, "notes", e.target.value)}
                    placeholder="Notice period, current location, availability…"
                  />
                </Field>
              </div>
            </div>
          ))}
        </div>

        <button
          onClick={() => setProfiles((ps) => [...ps, blankProfile()])}
          className="mt-3 text-sm text-indigo-600 hover:underline"
        >
          + Add another candidate
        </button>

        <div className="mt-5">
          <Field label="Message to the recruiter (optional)">
            <textarea
              className={`${inputCls} min-h-[80px]`} value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Questions about the rate, availability, or anything else."
            />
          </Field>
        </div>

        {error && (
          <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>
        )}

        <button
          onClick={submit}
          disabled={submitting || uploadingCount > 0}
          className="mt-5 w-full rounded-xl bg-indigo-600 px-4 py-2.5 font-medium text-white hover:bg-indigo-700 disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {submitting
            ? "Sending…"
            : uploadingCount > 0
              ? `Uploading ${uploadingCount} CV${uploadingCount === 1 ? "" : "s"}…`
              : "Send profiles"}
        </button>
        <p className="mt-2 text-center text-xs text-slate-400">
          {view.expires_at
            ? `You can come back to this link and send more until ${dateLabel(view.expires_at)}.`
            : "You can come back to this link and send more."}
        </p>
      </div>
    </Shell>
  );
}

const inputCls =
  "w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500";

function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-xs font-medium text-slate-600 mb-1">
        {label}{required && <span className="text-red-500"> *</span>}
      </span>
      {children}
    </label>
  );
}
