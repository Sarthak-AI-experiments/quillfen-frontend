"use client";
/** Offers for one candidate — shown inside the candidate drawer. Click a row to open it on the Offers page. */
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Button } from "antd";
import { PlusOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { offersApi, STATUS_TONE, inr, type Offer } from "@/lib/offers";
import { usePermissions } from "@/lib/permissions";

export const TONE_TEXT: Record<string, string> = { blue: "text-indigo-600 dark:text-indigo-400", green: "text-emerald-600 dark:text-emerald-400", red: "text-rose-600 dark:text-rose-400", orange: "text-amber-600 dark:text-amber-400", default: "text-ink-2" };

export function offerStatusLine(o: Offer): string {
  if (o.status === "draft") return o.approval_status === "pending" ? "awaiting approval" : o.approval_status === "approved" ? "approved · not issued" : o.approval_status === "rejected" ? "sent back" : "not issued";
  if (o.status === "generated") {
    const exp = o.days_to_expiry;
    const v = exp == null ? "" : exp < 0 ? `lapsed ${-exp} d ago` : exp === 0 ? "lapses today" : `valid ${exp} d`;
    const s = o.sent_at ? (o.opened_at ? `opened ${dayjs(o.opened_at).format("D MMM")}` : `sent ${dayjs(o.sent_at).format("D MMM")}`) : "not sent";
    return [v, s].filter(Boolean).join(" · ");
  }
  const when = o.decided_at ? dayjs(o.decided_at).format("D MMM") : "";
  return [when, o.response ? "online" : o.status === "expired" ? "lapsed" : ""].filter(Boolean).join(" · ");
}

export function OffersTab({ candidateId }: { candidateId: string }) {
  const router = useRouter();
  const { can } = usePermissions();
  const { data, isLoading } = useQuery({ queryKey: ["offers", "candidate", candidateId], queryFn: () => offersApi.list({ candidate_id: candidateId }) });
  if (!can("offers", "view")) return null;
  const rows = data || [];
  const live = rows.some((o) => ["draft", "generated"].includes(o.status));
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="text-[12.5px] text-ink-3">{isLoading ? "Loading…" : rows.length ? `${rows.length} offer${rows.length === 1 ? "" : "s"}` : "No offers yet."}</div>
        {can("offers", "create") && !live && <Button size="small" type="primary" icon={<PlusOutlined />} onClick={() => router.push(`/admin/offers?candidate=${candidateId}`)}>Prepare offer</Button>}
      </div>
      {rows.map((o) => {
        const t = STATUS_TONE[o.status];
        return (
          <button key={o.id} type="button" onClick={() => router.push(`/admin/offers?id=${o.id}`)}
            className="w-full text-left rounded-lg border border-line bg-surface px-3 py-2.5 hover:border-ink-3 transition-colors">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="font-medium text-ink truncate">{o.designation}<span className="text-ink-3 font-normal"> · {o.entity_name}</span></div>
                <div className="text-[12px] text-ink-3 truncate">{o.ref_no || "draft"}{o.version > 1 ? ` · v${o.version}` : ""} · joining {dayjs(o.joining_date).format("D MMM YYYY")}</div>
              </div>
              <div className="text-right shrink-0">
                <div className="tabular-nums text-ink">{inr(o.total_ctc_annual)}</div>
                <div className={`text-[12px] font-medium ${TONE_TEXT[t.color] || "text-ink-2"}`}>{t.label}<span className="text-ink-3 font-normal"> · {offerStatusLine(o)}</span></div>
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}
