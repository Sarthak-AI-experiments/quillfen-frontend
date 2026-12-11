"use client";

/**
 * Self-serve door onto a practice call (public, no login, no email).
 *
 * /practice/join?l=<slug> — the admin circulates this one link; the caller
 * types name + phone (+ organisation, + email) and is handed a personal
 * /screen?token=… link, which is the same lobby → call → report flow an
 * emailed invite leads to. Talks only to /api/practice/link/*.
 */
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { T, FONT } from "@/lib/screener-ui";

const BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api";

interface LinkInfo { title: string; minutes: number | null; language: string | null; open: boolean; reason?: string | null }

const sheet = `
@keyframes spin { to { transform: rotate(360deg); } }
@keyframes fadeUp { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
.pj-input {
  font-family: ${FONT}; font-size: 15px; width: 100%; padding: 11px 13px; border-radius: ${T.radius.md}px;
  border: 1px solid ${T.border}; background: ${T.surface}; color: ${T.text}; outline: none;
  transition: border-color .15s ease, box-shadow .15s ease;
}
.pj-input:focus { border-color: ${T.accent}; box-shadow: ${T.focusRing}; }
.pj-input.err { border-color: ${T.danger}; }
.pj-btn {
  font-family: ${FONT}; border: none; cursor: pointer; width: 100%; padding: 13px 20px; font-size: 15px; font-weight: 600;
  border-radius: ${T.radius.pill}px; background: ${T.accent}; color: #fff; box-shadow: ${T.shadow.md};
  display: inline-flex; align-items: center; justify-content: center; gap: 10px;
  transition: background .15s ease, transform .1s ease;
}
.pj-btn:hover:not(:disabled) { background: ${T.accentHover}; }
.pj-btn:active:not(:disabled) { transform: scale(.98); }
.pj-btn:disabled { background: ${T.textFaint}; cursor: default; box-shadow: none; }
.pj-card { padding: 32px 32px 36px; }
@media (max-width: 640px) { .pj-card { padding: 22px 18px 26px; } }
`;

export default function PracticeJoinPage() {
  return (
    <Suspense fallback={<Shell><Spinner /></Shell>}>
      <Inner />
    </Suspense>
  );
}

function Inner() {
  const params = useSearchParams();
  const slug = params.get("l") || "";
  const [info, setInfo] = useState<LinkInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [org, setOrg] = useState("");
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState("");   // honeypot
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!slug) { setLoadError("This link is missing its code. Ask your coordinator to send it again."); return; }
    fetch(`${BASE}/practice/link/${encodeURIComponent(slug)}`, { cache: "no-store" })
      .then(async (r) => {
        if (r.status === 404) throw new Error("This practice link is not valid. Check you copied the whole link.");
        if (!r.ok) throw new Error("Could not load this link right now. Try again in a moment.");
        setInfo((await r.json()) as LinkInfo);
      })
      .catch((e: Error) => setLoadError(e.message));
  }, [slug]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 2) { setError("Please tell us your name."); return; }
    if (phone.replace(/\D/g, "").length < 10) { setError("Please enter your full phone number."); return; }
    setBusy(true);
    try {
      const r = await fetch(`${BASE}/practice/link/${encodeURIComponent(slug)}/join`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ full_name: name, phone, organisation: org || null, email: email || null, website }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.detail || "Could not start the call. Try again.");
      // Hand over to the lobby: the token is the caller's personal room link.
      window.location.replace(`/screen?token=${encodeURIComponent(j.token)}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  if (loadError || (info && !info.open)) {
    return (
      <Shell>
        <Card>
          <Logo />
          <h1 style={h1}>This link isn&apos;t open</h1>
          <p style={muted}>{loadError || info?.reason}</p>
        </Card>
      </Shell>
    );
  }
  if (!info) return <Shell><Spinner /></Shell>;

  return (
    <Shell>
      <Card>
        <Logo />
        <div style={{ fontSize: 12, fontWeight: 600, letterSpacing: ".08em", textTransform: "uppercase", color: T.accent, marginBottom: 8 }}>
          Practice call
        </div>
        <h1 style={h1}>{info.title}</h1>
        <p style={{ ...muted, marginBottom: 22 }}>
          The AI plays the person you&apos;ll be calling. Fill in who you are and you&apos;ll go straight to the check-in room.
          {info.minutes ? ` Takes about ${info.minutes} minutes.` : ""}{info.language ? ` In ${info.language}.` : ""}
        </p>

        <form onSubmit={submit} noValidate style={{ textAlign: "left", display: "grid", gap: 14 }}>
          <Field label="Your name" required>
            <input className="pj-input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" placeholder="As your coordinator knows you" />
          </Field>
          <Field label="Phone number" required>
            <input className="pj-input" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" inputMode="tel" placeholder="10-digit mobile number" />
          </Field>
          <Field label="Organisation">
            <input className="pj-input" value={org} onChange={(e) => setOrg(e.target.value)} autoComplete="organization" placeholder="Centre, branch or team" />
          </Field>
          <Field label="Email" hint="optional">
            <input className="pj-input" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" inputMode="email" placeholder="If you'd like your report by email" />
          </Field>
          {/* Honeypot: hidden from people, filled by bots. */}
          <div aria-hidden style={{ position: "absolute", left: -9999, width: 1, height: 1, overflow: "hidden" }}>
            <label>Website<input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} /></label>
          </div>

          <div style={{ background: T.bg, border: `1px solid ${T.border}`, borderRadius: T.radius.md, padding: "12px 14px", fontSize: 13, color: T.textMuted, lineHeight: 1.55 }}>
            <div style={{ fontWeight: 600, color: T.text, marginBottom: 4 }}>Before you continue</div>
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              <li>Use a <b style={{ color: T.text }}>laptop or desktop</b> in <b style={{ color: T.text }}>Google Chrome</b>, not a phone.</li>
              <li>Allow the camera and microphone when the browser asks.</li>
              <li>Sit somewhere quiet; earphones with a mic work best.</li>
              <li>The call is recorded so your coach can go through it with you.</li>
            </ul>
          </div>

          {error && (
            <div role="alert" style={{ background: T.dangerSoft, color: T.danger, borderRadius: T.radius.md, padding: "10px 13px", fontSize: 13.5 }}>{error}</div>
          )}

          <button className="pj-btn" type="submit" disabled={busy}>
            {busy ? <><Spinner small /> Setting up your call…</> : "Continue to the call"}
          </button>
        </form>
      </Card>
    </Shell>
  );
}

const h1: React.CSSProperties = { fontSize: 22, fontWeight: 700, color: T.text, margin: "0 0 8px", lineHeight: 1.25, letterSpacing: "-0.01em" };
const muted: React.CSSProperties = { fontSize: 14.5, color: T.textMuted, margin: 0, lineHeight: 1.55 };

function Field({ label, hint, required, children }: { label: string; hint?: string; required?: boolean; children: React.ReactNode }) {
  return (
    <label style={{ display: "grid", gap: 6 }}>
      <span style={{ fontSize: 13, fontWeight: 600, color: T.text }}>
        {label}{required && <span style={{ color: T.danger }}> *</span>}
        {hint && <span style={{ fontWeight: 400, color: T.textFaint }}> · {hint}</span>}
      </span>
      {children}
    </label>
  );
}

function Logo() {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/brand-lockup.png" alt="Acme One" style={{ height: 22, width: "auto", marginBottom: 22 }} />;
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div style={{
      minHeight: "100dvh", display: "grid", placeItems: "center", padding: 20, fontFamily: FONT,
      background: `linear-gradient(180deg, ${T.surface} 0%, ${T.bg} 100%)`,
    }}>
      {children}
      <style>{sheet}</style>
    </div>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return (
    <div className="pj-card" style={{
      width: "100%", maxWidth: 500, background: T.surface, borderRadius: T.radius.lg, textAlign: "center",
      boxShadow: T.shadow.lg, border: `1px solid ${T.border}`, animation: "fadeUp .5s ease", position: "relative",
    }}>{children}</div>
  );
}

function Spinner({ small }: { small?: boolean }) {
  const s = small ? 16 : 28;
  return <div style={{ width: s, height: s, border: `${small ? 2 : 3}px solid ${small ? "rgba(255,255,255,.4)" : T.border}`,
                       borderTopColor: small ? "#fff" : T.accent, borderRadius: "50%", animation: "spin .8s linear infinite" }} />;
}
