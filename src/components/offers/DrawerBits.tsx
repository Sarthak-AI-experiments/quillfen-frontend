"use client";
/**
 * Pieces the Prepare-offer and Letter drawers share: field labels, numbered section
 * headers, the compact probation/notice picker, the annexure table (retention inside
 * the fixed block, incentives as "up to"), the summary rail and the missing-facts list.
 */
import { useState } from "react";
import { InputNumber, Select, Tooltip } from "antd";
import { CheckOutlined } from "@ant-design/icons";
import { inr, type Annexure, type VariableComponent } from "@/lib/offers";

export const L = ({ children, hint }: { children: React.ReactNode; hint?: string }) => (
  <div className="text-[12.5px] font-medium text-ink-2 mb-1 whitespace-nowrap overflow-hidden text-ellipsis">{children}{hint && <span className="font-normal text-ink-3"> · {hint}</span>}</div>
);

export const H = ({ n, children, right }: { n?: number; children: React.ReactNode; right?: React.ReactNode }) => (
  <div className="flex items-center gap-2 mb-3">
    {n != null && <span className="h-5 w-5 rounded-full bg-ink/10 text-[11px] font-semibold text-ink-2 inline-flex items-center justify-center tabular-nums">{n}</span>}
    <span className="text-[13.5px] font-semibold text-ink">{children}</span>
    {right && <span className="ml-auto">{right}</span>}
  </div>
);

export const RAIL_H = ({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) => (
  <div className="flex items-center gap-2 mb-2"><span className="text-[12px] uppercase tracking-wider font-semibold text-ink-3">{children}</span>{right}</div>
);

export const Pill = ({ children, tone = "neutral" }: { children: React.ReactNode; tone?: "neutral" | "good" | "warn" | "info" }) => {
  const cls = tone === "good" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : tone === "warn" ? "bg-amber-500/10 text-amber-700 dark:text-amber-400" : tone === "info" ? "bg-indigo-500/10 text-indigo-700 dark:text-indigo-400" : "bg-ink/10 text-ink-2";
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${cls}`}>{children}</span>;
};

// ── probation · notice ────────────────────────────────────────────────────────
export interface Terms { probation: number; noticeProb: number; notice: number }
export const PROBATIONS = [{ value: 0, label: "None" }, { value: 3, label: "3 months" }, { value: 6, label: "6 months" }];
const PRESETS: Terms[] = [
  { probation: 6, noticeProb: 30, notice: 90 }, { probation: 3, noticeProb: 30, notice: 90 },
  { probation: 0, noticeProb: 90, notice: 90 }, { probation: 0, noticeProb: 60, notice: 60 },
];
const key = (t: Terms) => `${t.probation}/${t.noticeProb}/${t.notice}`;
export function termsLabel(t: Terms, empType?: string): string {
  if (t.probation) return `${t.probation} months · ${t.noticeProb} / ${t.notice} days`;
  return `No probation · ${t.notice} days${empType === "fixed_term" ? " through the term" : ""}`;
}
/** One picker for probation and the two notice periods; Custom… opens the three fields. */
export function TermsPicker({ value, onChange, disabled, empType }: { value: Terms; onChange: (t: Terms) => void; disabled?: boolean; empType?: string }) {
  const [custom, setCustom] = useState(false);
  const isPreset = PRESETS.some((p) => key(p) === key(value));
  const showCustom = custom || !isPreset;
  return (
    <div>
      <Tooltip title={empType === "fixed_term" ? "Fixed-term hires usually have no probation — the contract is the trial." : undefined}><div><L>Probation · notice</L></div></Tooltip>
      <Select className="!w-full" disabled={disabled} value={showCustom ? "custom" : key(value)}
        options={[...PRESETS.map((p) => ({ value: key(p), label: termsLabel(p, empType) })), { value: "custom", label: "Custom…" }]}
        onChange={(v) => { if (v === "custom") { setCustom(true); return; } setCustom(false); onChange(PRESETS.find((p) => key(p) === v)!); }} />
      {showCustom && (
        <div className="grid grid-cols-3 gap-2 mt-2">
          <div><div className="text-[11.5px] text-ink-3 mb-1">Probation</div><Select className="!w-full" value={value.probation} options={PROBATIONS} onChange={(p) => onChange({ ...value, probation: p })} disabled={disabled} /></div>
          <div><div className="text-[11.5px] text-ink-3 mb-1 truncate">{value.probation ? "Notice in probation" : "Notice"}</div><InputNumber className="!w-full" value={value.noticeProb} min={0} max={365} addonAfter="d" onChange={(v) => onChange({ ...value, noticeProb: v ?? 0 })} disabled={disabled} /></div>
          <div><div className="text-[11.5px] text-ink-3 mb-1 truncate">{value.probation ? "Notice after" : empType === "fixed_term" ? "Through the term" : "Notice"}</div><InputNumber className="!w-full" value={value.notice} min={0} max={365} addonAfter="d" onChange={(v) => onChange({ ...value, notice: v ?? 0 })} disabled={disabled} /></div>
        </div>
      )}
    </div>
  );
}

// ── compensation reading ─────────────────────────────────────────────────────
/** The letter's reading: Retention Bonus is fixed monthly pay inside the fixed block; everything else variable, "up to". */
export function splitVariables(variables: VariableComponent[]) {
  const live = variables.filter((v) => (v.amount || 0) > 0);
  const retention = live.filter((v) => v.code === "retention_bonus");
  const incentives = live.filter((v) => v.code !== "retention_bonus");
  const retTotal = retention.reduce((a, v) => a + v.amount, 0);
  const incTotal = incentives.reduce((a, v) => a + v.amount, 0);
  return { retention, incentives, retTotal, incTotal };
}

export function AnnexureTable({ annexure, variables, foot }: { annexure: Annexure; variables: VariableComponent[]; foot?: React.ReactNode }) {
  const { retention, incentives, retTotal, incTotal } = splitVariables(variables);
  const fixed = annexure.ctc_annual + retTotal;
  return (
    <>
      <table className="w-full text-[12.5px]">
        <tbody>
          {annexure.lines.map((l) => <tr key={l.code} className="border-b border-line last:border-0"><td className="py-1 text-ink">{l.name}</td><td className="py-1 text-right tabular-nums text-ink">{inr(l.annual)}</td></tr>)}
          {retention.map((v, i) => <tr key={`r${i}`} className="border-b border-line"><td className="py-1 text-ink">{v.name}</td><td className="py-1 text-right tabular-nums text-ink">{inr(v.amount)}</td></tr>)}
          <tr className="font-semibold"><td className="py-1.5">{incTotal > 0 ? "Fixed CTC" : "Total CTC"}</td><td className="py-1.5 text-right tabular-nums">{inr(fixed)}</td></tr>
          {incentives.map((v, i) => <tr key={`i${i}`} className="border-t border-line"><td className="py-1 text-ink-2">{v.name} <span className="text-ink-3">· up to</span></td><td className="py-1 text-right tabular-nums text-ink-2">{inr(v.amount)}</td></tr>)}
          {incTotal > 0 && <tr className="font-semibold border-t border-line"><td className="py-1.5">Total CTC</td><td className="py-1.5 text-right tabular-nums">{inr(fixed + incTotal)}</td></tr>}
        </tbody>
      </table>
      {foot}
    </>
  );
}

/** Headline number the reader will see, with the fixed / variable split under it. */
export function BigTotal({ fixed, variable, empty }: { fixed: number; variable: number; empty?: string }) {
  if (!fixed) return <div className="mb-3"><div className="text-[26px] font-semibold tabular-nums text-ink-3 leading-none">₹ —</div><div className="text-[12px] text-ink-3 mt-1.5">{empty || "Enter the fixed CTC"}</div></div>;
  return (
    <div className="mb-3">
      <div className="text-[26px] font-semibold tabular-nums text-ink leading-none">{inr(fixed + variable)}</div>
      <div className="text-[12px] text-ink-2 mt-1.5">Fixed <span className="text-ink tabular-nums">{inr(fixed)}</span>{variable > 0 && <> · Variable up to <span className="text-ink tabular-nums">{inr(variable)}</span></>}</div>
    </div>
  );
}

export interface Fact { label: string; ok: boolean }
/** What is still missing before Generate works; the footer counts the same list. */
export function Checklist({ facts }: { facts: Fact[] }) {
  return (
    <ul className="space-y-1 text-[12.5px] mb-4">
      {facts.map((f) => (
        <li key={f.label} className={`flex items-center gap-2 ${f.ok ? "text-ink-3" : "text-ink"}`}>
          <span className={`h-4 w-4 rounded-full inline-flex items-center justify-center shrink-0 ${f.ok ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" : "border border-amber-500/60"}`}>{f.ok && <CheckOutlined className="text-[9px]" />}</span>
          <span className={f.ok ? "line-through decoration-ink-3/50" : ""}>{f.label}</span>
        </li>
      ))}
    </ul>
  );
}
export const missingText = (facts: Fact[], verb = "generated") => {
  const n = facts.filter((f) => !f.ok).length;
  return n === 0 ? null : `${n} fact${n === 1 ? "" : "s"} missing before this can be ${verb}.`;
};
