"use client";

/** The whisper before a vendor exists twice: who already has this domain,
 *  GSTIN or a similar name — and who owns it, so the second scout adds a
 *  contact to the existing vendor instead of creating a twin. Informs, never
 *  blocks, except on free-mail addresses and GSTIN/PAN matches. */
import { useEffect, useState } from "react";
import { Alert, Tag } from "antd";
import { api } from "@/lib/api";

export interface DupHit { company_id: string; name: string; status: string; owner_name: string | null; spoc_name: string | null; spoc_email: string | null; website: string | null; strength: "block" | "strong" | "weak"; reasons: string[] }
export interface DupReg { registration_id: string; name: string | null; contact_email: string; status: string; invited_by_name: string | null; strength: "block" | "strong" | "weak"; reasons: string[] }
export interface DupResult { vendors: DupHit[]; registrations: DupReg[]; verdict: "block" | "strong" | "weak" | "none"; free_mail?: boolean }

export const FREE_MAIL = ["gmail.com", "googlemail.com", "yahoo.com", "yahoo.in", "yahoo.co.in", "outlook.com", "hotmail.com", "live.com", "rediffmail.com", "rediff.com", "protonmail.com", "proton.me", "icloud.com", "me.com", "aol.com", "zoho.com", "ymail.com"];
export function isFreeMail(email?: string | null): boolean {
  const d = (email || "").trim().toLowerCase().split("@")[1];
  return !!d && FREE_MAIL.includes(d);
}

export function useVendorDuplicates(q: { email?: string; website?: string; name?: string; gstin?: string; pan?: string; exclude?: string }, enabled = true) {
  const [result, setResult] = useState<DupResult | null>(null);
  const key = JSON.stringify(q);
  useEffect(() => {
    if (!enabled) { setResult(null); return; }
    const any = Object.values(q).some((v) => v && String(v).trim().length >= 3);
    if (!any) { setResult(null); return; }
    const t = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams(Object.entries(q).filter(([, v]) => v && String(v).trim()).map(([k, v]) => [k, String(v)]));
        setResult(await api.get<DupResult>(`/companies/vendor-duplicates?${params.toString()}`));
      } catch { setResult(null); }
    }, 450);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled]);
  return result;
}

const TONE: Record<string, "error" | "warning" | "info"> = { block: "error", strong: "warning", weak: "info" };

export function VendorDuplicateWhisper({ result, email, compact }: { result: DupResult | null; email?: string; compact?: boolean }) {
  if (isFreeMail(email)) {
    return <Alert type="error" showIcon className={compact ? "!py-1.5" : ""} message="Vendors register with a company email" description={`${(email || "").split("@")[1]} is a personal mailbox. Ask for their company address — that's also how we tell vendors apart.`} />;
  }
  if (!result || result.verdict === "none") return null;
  const items = [...result.vendors.map((v) => ({ kind: "vendor" as const, ...v })), ...result.registrations.map((r) => ({ kind: "reg" as const, ...r }))];
  return (
    <Alert
      type={TONE[result.verdict]} showIcon className={compact ? "!py-1.5" : ""}
      message={result.verdict === "block" ? "This is an existing vendor" : result.verdict === "strong" ? "Looks like a vendor we already have" : "Similar vendor names on file"}
      description={
        <div className="space-y-1.5 text-xs">
          {items.slice(0, 5).map((it) => (
            <div key={it.kind === "vendor" ? it.company_id : it.registration_id} className="flex items-center gap-2 flex-wrap">
              <Tag color={it.strength === "block" ? "red" : it.strength === "strong" ? "gold" : "default"} className="!m-0">{it.reasons[0]}</Tag>
              {it.kind === "vendor" ? (
                <>
                  <b>{it.name}</b>
                  <span className="text-ink-2">{[it.owner_name ? `owner ${it.owner_name}` : null, it.spoc_name ? `SPOC ${it.spoc_name}` : null, it.status].filter(Boolean).join(" · ")}</span>
                  <a href={`/admin/vendors?open=${it.company_id}`} target="_blank" rel="noreferrer" className="ml-auto whitespace-nowrap">Open vendor · add a contact ↗</a>
                </>
              ) : (
                <>
                  <b>{it.name || it.contact_email}</b>
                  <span className="text-ink-2">already invited{it.invited_by_name ? ` by ${it.invited_by_name}` : ""} · {it.status.replace("_", " ")}</span>
                  <a href={`/admin/vendors/registrations?open=${it.registration_id}`} target="_blank" rel="noreferrer" className="ml-auto whitespace-nowrap">Open registration ↗</a>
                </>
              )}
            </div>
          ))}
          {result.verdict !== "block" && <div className="text-ink-3">If the old contact has moved on, open the vendor and add the new person there instead of creating another vendor.</div>}
        </div>
      }
    />
  );
}
