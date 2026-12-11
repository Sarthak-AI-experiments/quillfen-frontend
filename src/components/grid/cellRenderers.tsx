"use client";

import type { ICellRendererParams } from "ag-grid-community";

const STATUS_COLORS: Record<string, { bg: string; fg: string }> = {
  // generic
  new:         { bg: "#dbeafe", fg: "#1e40af" },
  contacted:   { bg: "#fef3c7", fg: "#92400e" },
  qualified:   { bg: "#dcfce7", fg: "#166534" },
  disqualified:{ bg: "#fee2e2", fg: "#991b1b" },
  converted:   { bg: "#e9d5ff", fg: "#6b21a8" },
  active:      { bg: "#dcfce7", fg: "#166534" },
  inactive:    { bg: "#f3f4f6", fg: "#4b5563" },
  prospect:    { bg: "#dbeafe", fg: "#1e40af" },
  // tasks
  todo:        { bg: "#f3f4f6", fg: "#4b5563" },
  in_progress: { bg: "#dbeafe", fg: "#1e40af" },
  blocked:     { bg: "#fee2e2", fg: "#991b1b" },
  done:        { bg: "#dcfce7", fg: "#166534" },
  cancelled:   { bg: "#f3f4f6", fg: "#9ca3af" },
  // candidates
  on_hold:     { bg: "#fef3c7", fg: "#92400e" },
  placed:      { bg: "#dcfce7", fg: "#166534" },
  rejected:    { bg: "#fee2e2", fg: "#991b1b" },
  withdrawn:   { bg: "#f3f4f6", fg: "#4b5563" },
};

const PRIORITY_COLORS: Record<string, { bg: string; fg: string }> = {
  low:    { bg: "#f3f4f6", fg: "#6b7280" },
  normal: { bg: "#dbeafe", fg: "#1e40af" },
  high:   { bg: "#fef3c7", fg: "#92400e" },
  urgent: { bg: "#fee2e2", fg: "#991b1b" },
};

function Pill({ label, palette }: { label: string; palette: { bg: string; fg: string } }) {
  return (
    <span
      className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium"
      style={{ backgroundColor: palette.bg, color: palette.fg }}
    >
      {label.replace(/_/g, " ")}
    </span>
  );
}

export function StatusPill({ value }: { value: string | null | undefined }) {
  const v = String(value ?? "").toLowerCase();
  if (!v) return null;
  const palette = STATUS_COLORS[v] ?? { bg: "#f3f4f6", fg: "#4b5563" };
  return <Pill label={v} palette={palette} />;
}

export function PriorityPill({ value }: { value: string | null | undefined }) {
  const v = String(value ?? "").toLowerCase();
  if (!v) return null;
  const palette = PRIORITY_COLORS[v] ?? { bg: "#f3f4f6", fg: "#4b5563" };
  return <Pill label={v} palette={palette} />;
}

export function StatusPillRenderer(p: ICellRendererParams) {
  return <StatusPill value={p.value} />;
}

export function PriorityPillRenderer(p: ICellRendererParams) {
  return <PriorityPill value={p.value} />;
}

const AVATAR_PALETTE = [
  { bg: "#fce7f3", fg: "#9d174d" },
  { bg: "#dbeafe", fg: "#1e40af" },
  { bg: "#dcfce7", fg: "#166534" },
  { bg: "#fef3c7", fg: "#92400e" },
  { bg: "#e9d5ff", fg: "#6b21a8" },
  { bg: "#cffafe", fg: "#155e75" },
];

function colorFor(seed: string) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return AVATAR_PALETTE[h % AVATAR_PALETTE.length];
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function UserAvatar({ name, size = 24 }: { name: string; size?: number }) {
  const palette = colorFor(name);
  return (
    <span
      className="inline-flex items-center justify-center rounded-full font-semibold flex-shrink-0"
      style={{
        backgroundColor: palette.bg, color: palette.fg,
        width: size, height: size, fontSize: Math.max(9, size * 0.42),
      }}
      title={name}
    >
      {initials(name)}
    </span>
  );
}

export function makeAssigneeRenderer(usersById: Map<string, string>) {
  return function AssigneeRenderer(p: ICellRendererParams) {
    const id = p.value as string | null | undefined;
    if (!id) return <span className="text-ink-3 text-xs">Unassigned</span>;
    const name = usersById.get(id) ?? id.slice(0, 8);
    const palette = colorFor(name);
    return (
      <span className="inline-flex items-center gap-2">
        <span
          className="inline-flex items-center justify-center w-6 h-6 rounded-full text-[10px] font-semibold"
          style={{ backgroundColor: palette.bg, color: palette.fg }}
        >
          {initials(name)}
        </span>
        <span className="text-sm">{name}</span>
      </span>
    );
  };
}
