"use client";

/**
 * The lead sheet's shared vocabulary — types, colours and the two small
 * components the sheet and the lead drawer both render. Lives outside the page
 * so the drawer can import it without reaching into a route file.
 */
import { useEffect, useRef, useState } from "react";
import { Button, Input, Popover, Tooltip } from "antd";
import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { api } from "@/lib/api";
import { useTheme } from "@/components/ThemeProvider";

export interface Lead {
  id: string; owner_id: string; added_on: string | null;
  converted_company_id?: string | null;
  name: string | null; designation: string | null; company: string | null;
  location: string | null; phone: string | null; email: string | null;
  linkedin_url: string | null;
  call_status: string | null; email_status: string | null;
  linkedin_status: string | null; whatsapp_status: string | null;
  follow_up_raw: string | null; follow_up_on: string | null;
  remarks: string | null; highlight: string | null;
  source?: string | null; archived_at?: string | null; notes?: string | null;
  shared_with?: { id: string; name: string | null }[]; shared_by?: string | null; share_note?: string | null;
}

export const STATUSES = ["", "Not Started", "Attempted", "Connected", "No Response", "Rejected"];
export const STATUS_COLOR: Record<string, string> = {
  Connected: "#3d6b45", Attempted: "#8a6410", "No Response": "#973a30",
  Rejected: "#973a30", "Not Started": "#8d887a",
};
// The same meanings, readable on a dark ground.
export const STATUS_COLOR_DARK: Record<string, string> = {
  Connected: "#7fc48b", Attempted: "#e0b455", "No Response": "#f0908a",
  Rejected: "#f0908a", "Not Started": "#9aa39f",
};
// A light tint (chip, highlighter row) becomes a translucent wash of the same
// hue over the dark surface — meaning survives, glare doesn't.
export const tint = (hex: string, dark: boolean) =>
  dark ? `color-mix(in srgb, ${hex} 28%, rgb(var(--color-surface)))` : hex;

// ── Channels, compact: four chips in one cell instead of four columns. ──
export const CHANNEL_DEFS: [keyof Lead & string, string][] = [
  ["call_status", "📞"], ["email_status", "✉️"], ["linkedin_status", "in"], ["whatsapp_status", "Ⓦ"],
];
export const CHANNEL_LABEL: Record<string, string> = {
  call_status: "Call", email_status: "Email", linkedin_status: "LinkedIn", whatsapp_status: "WhatsApp",
};
export const CHIP_BG: Record<string, string> = {
  Connected: "#dcfce7", Attempted: "#fef3c7", "No Response": "#fee2e2",
  Rejected: "#fee2e2", "Not Started": "#f3f4f6",
};

// Which contact detail each channel needs before it can be worked.
export const CHANNEL_NEEDS: Record<string, { field: keyof Lead & string; label: string; placeholder: string }> = {
  call_status: { field: "phone", label: "phone number", placeholder: "+91 98… or 022 …" },
  whatsapp_status: { field: "phone", label: "phone number", placeholder: "+91 98…" },
  email_status: { field: "email", label: "email address", placeholder: "name@company.com" },
  linkedin_status: { field: "linkedin_url", label: "LinkedIn profile", placeholder: "linkedin.com/in/…" },
};

export function ChannelChips({ lead, onSet, size = "sm" }: {
  lead: Lead; onSet: (field: string, v: string | null) => void; size?: "sm" | "md";
}) {
  const { effective } = useTheme();
  const dark = effective === "dark";
  const statusColor = dark ? STATUS_COLOR_DARK : STATUS_COLOR;
  const [feed, setFeed] = useState<Record<string, string>>({});
  const w = size === "md" ? 34 : 26, h = size === "md" ? 26 : 20;
  return (
    <span className="flex items-center gap-1">
      {CHANNEL_DEFS.map(([field, icon]) => {
        const v = lead[field] as string | null;
        const need = CHANNEL_NEEDS[field];
        const contact = need ? (lead[need.field] as string | null) : null;
        const missing = !!need && !contact;
        const label = CHANNEL_LABEL[field];
        return (
          <Popover
            key={field}
            trigger="click"
            title={<span className="text-xs font-medium">{label}</span>}
            content={
              missing ? (
                // No number, no call: the popup asks for the detail first, then the statuses appear.
                <div className="w-[240px] space-y-2">
                  <div className="text-xs text-ink-2">Add the {need.label} first — the channel unlocks the moment it&rsquo;s saved.</div>
                  <div className="flex gap-1.5">
                    <Input
                      size="small" autoFocus placeholder={need.placeholder} value={feed[field] || ""}
                      onChange={(e) => setFeed((f) => ({ ...f, [field]: e.target.value }))}
                      onPressEnter={() => { const val = (feed[field] || "").trim(); if (val) { onSet(need.field, val); setFeed((f) => ({ ...f, [field]: "" })); } }}
                    />
                    <Button size="small" type="primary" disabled={!(feed[field] || "").trim()}
                      onClick={() => { const val = (feed[field] || "").trim(); if (val) { onSet(need.field, val); setFeed((f) => ({ ...f, [field]: "" })); } }}>Save</Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-0.5">
                  {STATUSES.filter(Boolean).map((st) => (
                    <div key={st}
                      className={`px-2 py-1 rounded cursor-pointer text-xs flex items-center gap-2 ${
                        v === st ? "bg-surface-2 font-semibold" : "hover:bg-surface-2"}`}
                      style={{ color: statusColor[st] }}
                      onClick={() => onSet(field, st)}>
                      <span className="w-3 inline-block">{v === st ? "✓" : ""}</span>{st}
                    </div>
                  ))}
                  <div className="px-2 py-1 rounded cursor-pointer hover:bg-surface-2 text-xs text-ink-3 pl-7"
                    onClick={() => onSet(field, null)}>clear</div>
                </div>
              )
            }
          >
            <Tooltip title={missing ? `${label}: add a ${need.label} first` : `${label}: ${v || "—"}`}>
              <span
                className="inline-flex items-center justify-center rounded cursor-pointer select-none"
                style={{
                  width: w, height: h, fontSize: size === "md" ? 13 : 11,
                  background: v ? tint(CHIP_BG[v], dark) : "transparent",
                  border: v ? (dark ? "1px solid rgba(255,255,255,0.08)" : "1px solid rgba(0,0,0,0.06)") : "1px dashed rgb(var(--color-border))",
                  opacity: missing ? 0.28 : v ? 1 : 0.55,
                  filter: missing ? "grayscale(1)" : undefined,
                }}
                onClick={(e) => e.stopPropagation()}
              >{icon}</span>
            </Tooltip>
          </Popover>
        );
      })}
    </span>
  );
}

/** Every follow-up date this lead has carried, newest first — the trail the
 *  Excel sheet lost each time a cell was overwritten. */
export function FollowUpTrail({ leadId }: { leadId: string }) {
  const { data } = useQuery({
    queryKey: ["bd-lead-followups", leadId],
    queryFn: () => api.get<{ field: string; old_value: string | null; new_value: string | null; by: string | null; at: string }[]>(
      `/bd-leads/${leadId}/history?field=follow_up_raw`),
    staleTime: 30_000,
  });
  if (!data) return <span className="text-xs text-ink-3">…</span>;
  const rows = data.filter((e) => e.new_value);
  if (!rows.length) return <span className="text-xs text-ink-3">No earlier follow-ups.</span>;
  return (
    <div className="max-w-[320px] space-y-1">
      <div className="text-[10px] uppercase tracking-wider text-ink-3 mb-1">Follow-up trail</div>
      {rows.map((e, i) => (
        <div key={i} className="text-xs flex items-baseline gap-2">
          <span className={`font-medium ${i === 0 ? "text-ink" : "text-ink-2 line-through decoration-ink-3"}`}>{e.new_value}</span>
          <span className="text-ink-3 ml-auto whitespace-nowrap">{e.by ? `${e.by.split(" ")[0]} · ` : ""}{dayjs(e.at).format("MMM D")}</span>
        </div>
      ))}
    </div>
  );
}


/** The ↗ in a sheet cell that opens the lead file. The grid edits on single
 *  click and its own handler runs before React's, so this button stops the
 *  native mousedown/click at the element — the cell never sees them. */
export function OpenFileButton({ onOpen, title = "Open the lead file" }: { onOpen: () => void; title?: string }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const stop = (ev: Event) => { ev.stopPropagation(); ev.preventDefault(); };
    const open = (ev: Event) => { ev.stopPropagation(); ev.preventDefault(); onOpen(); };
    el.addEventListener("mousedown", stop, true);
    el.addEventListener("dblclick", stop, true);
    el.addEventListener("click", open, true);
    return () => { el.removeEventListener("mousedown", stop, true); el.removeEventListener("dblclick", stop, true); el.removeEventListener("click", open, true); };
  }, [onOpen]);
  return (
    <Tooltip title={title}>
      <button ref={ref} type="button" aria-label={title}
        className="ml-auto shrink-0 text-[12px] leading-none px-1.5 py-0.5 rounded text-ink-3 opacity-40 group-hover:opacity-100 hover:!opacity-100 hover:!text-indigo-600 dark:hover:!text-indigo-400 hover:bg-surface-2 transition-opacity">↗</button>
    </Tooltip>
  );
}
