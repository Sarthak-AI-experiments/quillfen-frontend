"use client";

/** Client → template mapping, TEMPLATE-FIRST.
 *
 *  The first version was a client table with checkboxes and a bulk toolbar.
 *  It read as broken (every control disabled until you selected rows) and
 *  repeated "House template" on every unmapped row — noise on a non-decision.
 *  Product owner: "the interface is so much confusing".
 *
 *  This matches how the mapping is actually thought about: "this template covers
 *  Initech and Globex", not "Initech — what template?". One card per
 *  template, its clients as removable chips, one picker to add more. The
 *  unmapped majority is a single quiet line, stated once. */
import { useMemo, useState } from "react";
import { Card, Button, Select, Tag, App, Modal, Empty } from "antd";
import { SkeletonRows } from "@/components/ui";
import { PlusOutlined, CloseOutlined } from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { resumeApi, type ClientTemplateRow } from "@/lib/resume";

export function ClientTemplateMapping() {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [addingTo, setAddingTo] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["template-mapping"],
    queryFn: () => resumeApi.getTemplateMapping(),
  });
  const { data: templates, isLoading: loadingTpl } = useQuery({
    queryKey: ["html-templates"],
    queryFn: () => resumeApi.listHtmlTemplates(),
  });

  const house = data?.house_template_code || "house";
  const clients = useMemo(() => data?.clients || [], [data]);
  const nameOf = (code: string) =>
    (templates || []).find((t) => t.code === code)?.name || code;

  const byTemplate = useMemo(() => {
    const m = new Map<string, ClientTemplateRow[]>();
    for (const c of clients) {
      if (!c.template_code) continue;
      m.set(c.template_code, [...(m.get(c.template_code) || []), c]);
    }
    return m;
  }, [clients]);

  const unmapped = clients.filter((c) => !c.template_code);

  async function assign(companyIds: string[], code: string | null, label: string) {
    setSaving(true);
    try {
      await resumeApi.setTemplateMapping({ company_ids: companyIds, template_code: code });
      message.success(label);
      qc.invalidateQueries({ queryKey: ["template-mapping"] });
      setAddingTo(null);
      setPicked([]);
    } catch (e) { message.error((e as Error).message); }
    finally { setSaving(false); }
  }

  if (isLoading || loadingTpl) {
    return <SkeletonRows rows={5} cols={4} />;
  }
  if ((templates || []).length === 0) {
    return <Empty description="No templates yet — add one on the Templates tab." />;
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-ink-2">
        When a recruiter links a requirement, the analyser uses the template mapped
        to that requirement&apos;s client. Anyone not listed below uses{" "}
        <span className="font-medium text-ink">{nameOf(house)}</span>.
      </p>

      {(templates || []).map((t) => {
        const users = byTemplate.get(t.code) || [];
        const isHouse = t.code === house;
        return (
          <Card key={t.code} size="small">
            <div className="flex items-baseline gap-2 flex-wrap mb-2">
              <span className="font-medium text-ink">{t.name}</span>
              {isHouse && <Tag color="default" className="!mr-0">House default</Tag>}
              {/* The house card counts two different things: clients mapped to
                  it on purpose, and the unmapped majority that lands here. Say
                  both — one number would misrepresent either group. */}
              <span className="text-xs text-ink-3">
                {isHouse
                  ? [
                      users.length > 0 ? `${users.length} mapped` : null,
                      unmapped.length > 0 ? `${unmapped.length} unmapped` : null,
                    ].filter(Boolean).join(" · ") || "no clients"
                  : users.length === 0
                    ? "no clients yet"
                    : `${users.length} client${users.length === 1 ? "" : "s"}`}
              </span>
              <span className="flex-1" />
              <Button
                size="small" type="text" icon={<PlusOutlined />}
                className="!text-indigo-600 dark:!text-indigo-400"
                onClick={() => { setAddingTo(t.code); setPicked([]); }}
              >
                Add clients
              </Button>
            </div>

            {users.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {users.map((c) => (
                  <span
                    key={c.company_id}
                    className="inline-flex items-center gap-1 rounded-full bg-indigo-50 dark:bg-indigo-900/25 text-indigo-700 dark:text-indigo-400 ring-1 ring-inset ring-indigo-200 dark:ring-indigo-800 pl-2.5 pr-1 py-0.5 text-xs"
                  >
                    {c.company_name}
                    <button
                      type="button"
                      title={`Remove — ${c.company_name} goes back to ${nameOf(house)}`}
                      className="rounded-full p-0.5 hover:bg-indigo-100 dark:hover:bg-indigo-900/40"
                      onClick={() => assign([c.company_id], null,
                        `${c.company_name} → ${nameOf(house)}`)}
                    >
                      <CloseOutlined className="!text-[9px]" />
                    </button>
                  </span>
                ))}
              </div>
            ) : !isHouse ? (
              <p className="text-xs text-ink-3">
                Add the clients whose resumes should use this template.
              </p>
            ) : null}

            {/* The fallback crowd, named once on the card they fall back to —
                not repeated down a column as "House · …" on every row. */}
            {isHouse && unmapped.length > 0 && (
              <p className={`text-xs text-ink-3 ${users.length > 0 ? "mt-2" : ""}`}>
                Falling back here (no mapping of their own):{" "}
                <span className="text-ink-2">
                  {unmapped.map((c) => c.company_name).join(", ")}
                </span>
              </p>
            )}
          </Card>
        );
      })}

      <Modal
        open={!!addingTo}
        title={addingTo ? `Add clients to ${nameOf(addingTo)}` : ""}
        okText={picked.length > 0 ? `Add ${picked.length}` : "Add"}
        okButtonProps={{ disabled: picked.length === 0, loading: saving }}
        onOk={() => addingTo && assign(picked, addingTo,
          `${picked.length} client${picked.length === 1 ? "" : "s"} → ${nameOf(addingTo)}`)}
        onCancel={() => { setAddingTo(null); setPicked([]); }}
        destroyOnHidden
      >
        <p className="text-sm text-ink-2 mb-2">
          Their requirements will use this template automatically. A client can only
          have one template, so picking one here moves it from wherever it is now.
        </p>
        <Select
          mode="multiple"
          className="!w-full"
          autoFocus
          placeholder="Search clients…"
          value={picked}
          onChange={setPicked}
          optionFilterProp="label"
          options={clients
            .filter((c) => c.template_code !== addingTo)
            .map((c) => ({
              value: c.company_id,
              label: c.company_name,
              // Say where it's coming from, so a move is never a surprise.
              title: c.template_code ? `currently ${nameOf(c.template_code)}` : undefined,
            }))}
          optionRender={(o) => {
            const c = clients.find((x) => x.company_id === o.value);
            return (
              <div className="flex items-center justify-between gap-3">
                <span className="truncate">{o.label}</span>
                {c?.template_code && (
                  <span className="text-[11px] text-amber-600 dark:text-amber-400 shrink-0">
                    moves from {nameOf(c.template_code)}
                  </span>
                )}
              </div>
            );
          }}
        />
      </Modal>
    </div>
  );
}
