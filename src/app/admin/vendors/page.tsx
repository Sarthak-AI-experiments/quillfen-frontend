"use client";

/** Vendor Management — the supply side of recruiting.
 *
 *  Vendors used to sit under Sales next to clients and leads, which is a
 *  category error: a vendor is a sourcing channel feeding requirements, not a
 *  sales account (Satish, 2026-08-28). This page is built around the questions
 *  a recruiter actually asks — who can I float this to, who responds, who is
 *  missing a contact — rather than being a generic company grid.
 */
import { useMemo, useState, useEffect } from "react";
import { Button, Empty, Input, Segmented, Table, Tabs, Tag, Tooltip } from "antd";
import { SendOutlined } from "@ant-design/icons";
import { MailOutlined, PlusOutlined } from "@ant-design/icons";
import InviteVendorModal from "@/components/vendors/InviteVendorModal";
import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { api } from "@/lib/api";
import { jdApi } from "@/lib/jds";
import { useRequirePermission, Can } from "@/lib/permissions";
import { SkeletonRows, PAGE_SHELL, HUB_TABS } from "@/components/ui";
import { EmptyState } from "@/components/EmptyState";
import { VendorDrawer, VENDOR_NEW } from "./_VendorDrawer";
import { VendorScorecard } from "./_Scorecard";
import { FloatToVendorModal } from "./_FloatToVendor";
import type { Company, ContactLevel } from "@/lib/types";

/** Per-vendor activity, so the list answers "who is actually working out?" */
interface VendorRow extends Company {
  shares_sent?: number;
  profiles_received?: number;
  last_shared_at?: string | null;
}

type Lens = "all" | "reachable" | "needs_contact";

export default function VendorManagementPage() {
  const [inviting, setInviting] = useState(false);
  useRequirePermission("vendors", "view");
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const o = new URLSearchParams(window.location.search).get("open");
    if (o) setOpenId(o);
  }, []);
  const [tab, setTab] = useState("directory");
  // "Add an email" should land on the field, not just open the drawer.
  const [focusEmail, setFocusEmail] = useState(false);
  const [lens, setLens] = useState<Lens>("all");
  const [q, setQ] = useState("");
  // Float-from-vendor (Step 2): the "what have you got?" call, inverted.
  const [floatVendor, setFloatVendor] = useState<VendorRow | null>(null);

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ["vendors-list"],
    queryFn: () => api.post<{ rows: Company[]; total: number }>("/companies/list", {
      start_row: 0, end_row: 300,
      company_type: "vendor",
      sort_model: [{ colId: "name", sort: "asc" }],
    }),
  });

  // Float activity, so the list can answer "what have I sent them?".
  const { data: activity } = useQuery({
    queryKey: ["vendor-activity"],
    queryFn: () => jdApi.vendorActivity(),
    staleTime: 60_000,
  });
  const activityById = useMemo(
    () => new Map((activity || []).map((a) => [a.vendor_company_id, a])),
    [activity],
  );

  const rows: VendorRow[] = useMemo(() => data?.rows || [], [data]);

  const reachable = (v: VendorRow) =>
    !!(v.spoc_email || (v.contacts || []).some((c) => c.email));

  const visible = useMemo(() => {
    let out = rows;
    if (lens === "reachable") out = out.filter(reachable);
    if (lens === "needs_contact") out = out.filter((v) => !reachable(v));
    const s = q.trim().toLowerCase();
    if (s) {
      out = out.filter((v) =>
        (v.name || "").toLowerCase().includes(s)
        || (v.spoc_name || "").toLowerCase().includes(s)
        || (v.spoc_email || "").toLowerCase().includes(s)
        || (v.city || "").toLowerCase().includes(s),
      );
    }
    return out;
  }, [rows, lens, q]);

  const missing = rows.filter((v) => !reachable(v)).length;

  const directoryTab = (
    <>
      {/* No page H1 — the header pill names the page (2026-08-28 pattern). */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <Segmented
          value={lens}
          onChange={(v) => setLens(v as Lens)}
          options={[
            { value: "all", label: `All ${rows.length}` },
            { value: "reachable", label: `Reachable ${rows.length - missing}` },
            {
              value: "needs_contact",
              label: (
                <span className="inline-flex items-center gap-1.5">
                  Needs a contact
                  <span className={`tabular-nums ${missing ? "text-amber-600 dark:text-amber-400" : "text-ink-3"}`}>{missing}</span>
                </span>
              ),
            },
          ]}
        />
        <Input.Search
          allowClear placeholder="Search vendor, SPOC, city"
          value={q} onChange={(e) => setQ(e.target.value)}
          style={{ width: 260 }}
        />
        <span className="flex-1" />
        <Can module="vendors" action="create">
          <Button icon={<MailOutlined />} onClick={() => setInviting(true)}>Invite vendor</Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setOpenId(VENDOR_NEW)}>
            New vendor
          </Button>
        </Can>
      </div>

      {/* No banner: it repeated the "Needs a contact" chip sitting inches away,
          and with everything unreachable it warned about 100% of the list. */}

      {isLoading ? (
        <SkeletonRows rows={6} cols={6} />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No vendors yet"
          description="Add the staffing partners you float requirements to. Each needs a SPOC email so requirements can reach them."
          primaryAction={{ label: "Add a vendor", onClick: () => setOpenId(VENDOR_NEW) }}
        />
      ) : (
        <div className="rounded-xl border border-line bg-surface overflow-hidden">
          <Table<VendorRow>
            rowKey="id"
            size="middle"
            dataSource={visible}
            scroll={{ x: 900 }}
            pagination={{ pageSize: 25, hideOnSinglePage: true, showTotal: (n) => `${n} vendors` }}
            onRow={(r) => ({
              onClick: () => setOpenId(r.id),
              // Rows are the only way into a vendor, so they must be reachable
              // without a mouse.
              onKeyDown: (e: React.KeyboardEvent) => {
                if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpenId(r.id); }
              },
              tabIndex: 0,
              // No role="button": that overrides the row's table semantics and
              // the row already contains its own focusable buttons.
              "aria-label": `Open ${r.name}`,
              style: { cursor: "pointer" },
            })}
            locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No vendors match this filter." /> }}
            columns={[
              {
                title: "Vendor", dataIndex: "name",
                render: (name: string, v) => (
                  <div className="min-w-0">
                    <Tooltip title={name}>
                      <div className="font-medium truncate">{name}</div>
                    </Tooltip>
                    <div className="text-xs text-ink-3 truncate">
                      {[v.city, v.country].filter(Boolean).join(", ") || "—"}
                    </div>
                  </div>
                ),
                sorter: (a, b) => (a.name || "").localeCompare(b.name || ""),
                defaultSortOrder: "ascend",
              },
              {
                // The page's whole question is "can I reach this vendor?", so
                // this column carries the answer instead of a lone tag.
                title: "Contact", key: "contact", width: 300,
                render: (_, v) => {
                  const extra = (v.contacts || []).filter((c) => c.email);
                  if (!v.spoc_email && !extra.length) {
                    return (
                      <Button
                        size="small" type="text"
                        className="!text-amber-700 dark:!text-amber-400 !bg-amber-50 dark:!bg-amber-900/25 hover:!bg-amber-100 !px-2"
                        onClick={(e) => { e.stopPropagation(); setOpenId(v.id); setFocusEmail(true); }}
                      >
                        + Add an email
                      </Button>
                    );
                  }
                  const email = v.spoc_email || extra[0]?.email;
                  return (
                    <div className="min-w-0">
                      <div className="text-sm truncate">
                        {v.spoc_name || extra[0]?.name || <span className="text-ink-3">Unnamed contact</span>}
                      </div>
                      <Tooltip title={email}>
                        <div className="text-xs text-ink-2 truncate">{email}</div>
                      </Tooltip>
                      {v.spoc_phone && (
                        <div className="text-xs text-ink-3 truncate">{v.spoc_phone}</div>
                      )}
                    </div>
                  );
                },
              },
              {
                // Reads as words, not a grey-vs-blue tag triple nobody decodes.
                title: "Escalation", key: "levels", width: 130,
                render: (_, v) => {
                  const levels = (v.contacts || [])
                    .filter((c) => c.level && (c.email || c.name))
                    .map((c) => c.level as string)
                    .sort();
                  if (!levels.length) return <span className="text-ink-3">Not set</span>;
                  return (
                    <Tooltip title={`Escalation contacts on file: ${levels.join(", ")}`}>
                      <span className="text-sm text-ink-2">{levels.join(", ")}</span>
                    </Tooltip>
                  );
                },
              },
              {
                // "What have I sent them, and did they reply?" — the question
                // this page previously could not answer at all.
                title: "Requirements sent", key: "activity", width: 160,
                render: (_, v) => {
                  const a = activityById.get(v.id);
                  if (!a || !a.shares_sent) return <span className="text-ink-3">None yet</span>;
                  return (
                    <div className="min-w-0">
                      <span className="text-sm tabular-nums">{a.shares_sent}</span>
                      {a.responded > 0 && (
                        <span className="text-xs text-emerald-600 dark:text-emerald-400"> · {a.responded} replied</span>
                      )}
                      {a.last_shared_at && (
                        <div className="text-xs text-ink-3">
                          last {dayjs(a.last_shared_at).format("MMM D")}
                        </div>
                      )}
                    </div>
                  );
                },
                sorter: (a, b) =>
                  (activityById.get(a.id)?.shares_sent || 0) - (activityById.get(b.id)?.shares_sent || 0),
              },
              {
                // Commercial facts, not decoration: terms drive every invoice
                // and the type decides whether a placement needs a SOW at all.
                title: "Terms", key: "terms", width: 150,
                render: (_, v) => {
                  const days = v.payment_terms_days;
                  const type = v.vendor_type;
                  if (!days && !type) return <span className="text-ink-3">—</span>;
                  return (
                    <div className="min-w-0">
                      {days ? (
                        <span className="text-sm tabular-nums">Net {days}</span>
                      ) : (
                        <span className="text-ink-3 text-sm">No terms</span>
                      )}
                      {type && (
                        <div className="text-xs text-ink-3 truncate">
                          {type === "staffing" ? "Contractors"
                            : type === "recruitment" ? "For our payroll" : "Both"}
                        </div>
                      )}
                    </div>
                  );
                },
                sorter: (a, b) => (a.payment_terms_days ?? 999) - (b.payment_terms_days ?? 999),
              },
              {
                title: "Tier", dataIndex: "priority", width: 90,
                render: (p: string | null) => p ? <Tag className="!mr-0">{p}</Tag> : <span className="text-ink-3">—</span>,
                sorter: (a, b) => (a.priority || "Z").localeCompare(b.priority || "Z"),
                filters: [{ text: "A", value: "A" }, { text: "B", value: "B" }, { text: "C", value: "C" }],
                onFilter: (val, v) => v.priority === val,
              },
              {
                title: "Status", dataIndex: "status", width: 110,
                render: (s: string) => (
                  <Tag color={s === "active" ? "green" : undefined} className="!mr-0">
                    {s ? s[0].toUpperCase() + s.slice(1) : "—"}
                  </Tag>
                ),
                filters: [
                  { text: "Active", value: "active" },
                  { text: "Inactive", value: "inactive" },
                  { text: "Prospect", value: "prospect" },
                ],
                onFilter: (val, v) => v.status === val,
              },
              {
                // Floating from here is the point of the page — a recruiter on
                // a call with a vendor shouldn't have to go find requirements
                // one at a time from the other side.
                title: "", key: "float", width: 120, fixed: "right",
                render: (_, v) => (
                  <Can module="jds" action="edit">
                    <Tooltip
                      title={reachable(v)
                        ? `Send open requirements to ${v.name}`
                        : "Add a contact email first"}
                    >
                      <Button
                        size="small"
                        icon={<SendOutlined />}
                        disabled={!reachable(v)}
                        onClick={(e) => { e.stopPropagation(); setFloatVendor(v); }}
                      >
                        Float work
                      </Button>
                    </Tooltip>
                  </Can>
                ),
              },
            ]}
          />
        </div>
      )}

    </>
  );

  return (
    <div className={PAGE_SHELL}>
      <Tabs className={HUB_TABS}
        activeKey={tab}
        onChange={setTab}
        items={[
          { key: "directory", label: "Directory", children: directoryTab },
          {
            key: "scorecard", label: "Scorecard",
            children: <VendorScorecard onPickVendor={(id) => setOpenId(id)} />,
          },
        ]}
      />

      <InviteVendorModal open={inviting} onClose={() => setInviting(false)} />
      <FloatToVendorModal
        vendor={floatVendor}
        open={!!floatVendor}
        onClose={() => setFloatVendor(null)}
      />

      <VendorDrawer
        onFloat={(v) => { setOpenId(null); setFloatVendor(v as VendorRow); }}
        vendorId={openId}
        focusEmail={focusEmail}
        onClose={() => { setOpenId(null); setFocusEmail(false); }}
        onSaved={() => refetch()}
      />
    </div>
  );
}
