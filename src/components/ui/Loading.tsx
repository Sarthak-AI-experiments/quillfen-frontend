"use client";

import { Spin } from "antd";

/** The kit loader (2026-09-18). A bare antd <Spin /> renders inline at the top-left of
 *  whatever box it lands in; this centres it with breathing room, announces itself to
 *  screen readers, and takes an optional label. `inline` is the small variant for a
 *  line of text ("Loading KYC…"); `full` fills the viewport for whole-page waits. */
export function Loading({ label, inline, full, className = "" }: { label?: string; inline?: boolean; full?: boolean; className?: string }) {
  if (inline) {
    return <span role="status" className={`inline-flex items-center gap-2 text-sm text-ink-2 ${className}`}><Spin size="small" />{label}</span>;
  }
  return (
    <div role="status" aria-live="polite" className={`flex w-full items-center justify-center gap-3 text-sm text-ink-3 ${full ? "min-h-screen" : "py-10"} ${className}`}>
      <Spin />{label && <span>{label}</span>}
    </div>
  );
}
