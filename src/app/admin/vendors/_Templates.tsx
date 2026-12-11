"use client";

/** The blank NDA / MSA / SOW everything else is generated from.
 *
 *  Lives under Vendors rather than Settings (Satish, 2026-08-29): these are
 *  vendor documents, and the house rule is that module config sits on its
 *  module — the same reason Onboarding Templates sits under People.
 *
 *  Admin-managed rather than shipped in the code because these are legal
 *  documents that get revised — legal should be able to swap a clause without
 *  a deploy.
 *
 *  Uploading a new file for a kind supersedes the previous one rather than
 *  replacing it: a SOW generated last month came from whatever the template
 *  said then, and that has to stay answerable.
 */
import { useState } from "react";
import {
  Alert, App, Button, Card, Form, Input, Modal, Table, Tag, Tooltip, Upload,
} from "antd";
import { EditOutlined, EyeOutlined, InboxOutlined, UploadOutlined } from "@ant-design/icons";
import { TemplateEditor } from "./_TemplateEditor";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { api } from "@/lib/api";
import { jdApi, type AgreementTemplateRow } from "@/lib/jds";
import { SkeletonRows } from "@/components/ui";

type Kind = "nda" | "msa" | "sow";

const KINDS: { kind: Kind; label: string; blurb: string }[] = [
  {
    kind: "nda", label: "NDA",
    blurb: "Signed once per vendor, before any requirement is shared.",
  },
  {
    kind: "msa", label: "MSA",
    blurb: "Signed once per vendor, before the first placement. Every SOW is issued under it.",
  },
  {
    kind: "sow", label: "SOW",
    blurb: "Generated fresh for every deployment.",
  },
];

export function VendorTemplatesTab() {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [adding, setAdding] = useState<Kind | null>(null);
  const [previewing, setPreviewing] = useState<Kind | null>(null);
  const [editingContent, setEditingContent] = useState<Kind | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["agreement-templates"],
    queryFn: () => jdApi.agreementTemplates(),
  });
  const rows = data || [];
  const activeFor = (k: Kind) => rows.find((r) => r.kind === k && r.active);

  return (
    <div className="space-y-4">
      {KINDS.map(({ kind, label, blurb }) => {
        const active = activeFor(kind);
        const history = rows.filter((r) => r.kind === kind && !r.active);
        return (
          <Card
            key={kind}
            size="small"
            title={
              <div className="flex items-center gap-2">
                <span>{label}</span>
                {active ? (
                  <Tag color="green" className="!mr-0">v{active.version} active</Tag>
                ) : (
                  <Tag color="warning" className="!mr-0">Not set up</Tag>
                )}
              </div>
            }
            extra={
              <div className="flex items-center gap-1.5">
                {active && (
                  <>
                    <Button size="small" icon={<EyeOutlined />} onClick={() => setPreviewing(kind)}>
                      Preview
                    </Button>
                    <Button
                      size="small" type="primary" icon={<EditOutlined />}
                      onClick={() => setEditingContent(kind)}
                    >
                      Edit
                    </Button>
                  </>
                )}
                {/* Demoted: an uploaded .docx brings its own styles and
                    numbering, so it is for the one case that needs it —
                    legal sending a revised contract. */}
                <Tooltip title={active ? "Replaces the whole file, layout and all" : undefined}>
                  <Button size="small" type="text" icon={<UploadOutlined />} onClick={() => setAdding(kind)}>
                    {active ? "Replace file" : "Upload template"}
                  </Button>
                </Tooltip>
              </div>
            }
          >
            <p className="text-xs text-ink-2 mb-2">{blurb}</p>

            {isLoading ? (
              <SkeletonRows rows={1} cols={3} />
            ) : active ? (
              <>
                <div className="text-sm">
                  {active.name}{" "}
                  <span className="text-ink-3 text-xs">
                    · {active.filename} · uploaded {dayjs(active.created_at).format("MMM D, YYYY")}
                    {active.uploaded_by_name && ` by ${active.uploaded_by_name}`}
                  </span>
                </div>
                {active.unknown_placeholders.length > 0 && (
                  <Alert
                    className="!mt-2"
                    type="warning"
                    showIcon
                    message="This template asks for fields we can't fill"
                    description={
                      <>
                        <code>{active.unknown_placeholders.join(", ")}</code> will render blank.
                        Remove them from the template, or the generated document will have gaps.
                      </>
                    }
                  />
                )}
                {history.length > 0 && (
                  <details className="mt-2">
                    <summary className="text-xs text-ink-2 cursor-pointer">
                      {history.length} earlier version{history.length === 1 ? "" : "s"} kept
                    </summary>
                    <div className="mt-1.5 space-y-1">
                      {history.map((h) => (
                        <div key={h.id} className="text-xs text-ink-2 flex items-center gap-2">
                          <span className="tabular-nums text-ink-3 w-8">v{h.version}</span>
                          <span className="truncate flex-1">{h.name}</span>
                          <span className="text-ink-3">
                            {dayjs(h.created_at).format("MMM D, YYYY")}
                          </span>
                        </div>
                      ))}
                    </div>
                  </details>
                )}
              </>
            ) : (
              <div className="text-sm text-ink-3">
                No template yet. {label === "SOW"
                  ? "Deployments can't generate a SOW until one is uploaded."
                  : `You won't be able to send an ${label} until one is uploaded.`}
              </div>
            )}
          </Card>
        );
      })}

      <UploadModal
        kind={adding}
        onClose={() => setAdding(null)}
        onDone={(r) => {
          qc.invalidateQueries({ queryKey: ["agreement-templates"] });
          if (r.unknown_placeholders.length) {
            message.warning(
              `Saved, but ${r.unknown_placeholders.length} placeholder(s) can't be filled — check the warning on the card.`,
            );
          } else {
            message.success(`${r.kind.toUpperCase()} template saved as v${r.version}`);
          }
          setAdding(null);
        }}
      />

      <PreviewModal kind={previewing} onClose={() => setPreviewing(null)} />

      <TemplateEditor kind={editingContent} onClose={() => setEditingContent(null)} />
    </div>
  );
}

/** The template filled with sample data, beside the variables that filled it.
 *
 *  Two things make this useful rather than decorative. It renders a GENERATED
 *  document, not the blank — the failure mode worth catching is a value
 *  landing in the wrong clause, which a blank cannot show. And the variables
 *  sit BESIDE it rather than collapsed underneath, so "which one put that
 *  there?" is answerable without leaving the document.
 */
function PreviewModal({ kind, onClose }: { kind: Kind | null; onClose: () => void }) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ["agreement-template-preview", kind],
    queryFn: () => jdApi.previewAgreementTemplate(kind!),
    enabled: !!kind,
  });

  const used = (data?.variables || []).filter((v) => v.used);
  const unused = (data?.variables || []).filter((v) => !v.used);

  return (
    <Modal
      open={!!kind}
      onCancel={onClose}
      footer={null}
      // Fill the viewport the way the Resume Analyser preview does: the
      // document scrolls inside rather than pushing the modal past the fold.
      centered
      width="min(1200px, 95vw)"
      styles={{ body: { padding: 0, height: "calc(100vh - 160px)", overflow: "hidden" } }}
      title={kind ? `${kind.toUpperCase()} preview` : ""}
      destroyOnHidden
    >
      {isLoading ? (
        <div className="p-6"><SkeletonRows rows={10} cols={1} /></div>
      ) : isError || !data ? (
        <Alert
          className="m-6" type="error" showIcon
          message="Could not render this template"
          description="The file may use Word features we can't display. You can still download it and open it in Word."
          action={
            kind ? (
              <Button
                size="small"
                onClick={async () => {
                  const { url } = await jdApi.templateDownloadUrl(kind);
                  window.open(url, "_blank");
                }}
              >
                Download
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="flex h-full min-h-0">
          {/* The document */}
          {/* A page, not a web page: the document sits on a white sheet with
              print-like margins against a grey ground, so what you review
              looks like what the vendor will receive. */}
          <div className="flex-1 min-w-0 overflow-y-auto bg-surface-2 px-6 py-6 border-r border-line">
            <div className="mx-auto max-w-[46rem] bg-surface shadow-sm rounded-sm px-12 py-10">
              <div className="doc-preview" dangerouslySetInnerHTML={{ __html: data.html }} />
            </div>
          </div>

          {/* What filled it */}
          <div className="w-[300px] flex-none overflow-y-auto bg-surface-2/60 px-4 py-4">
            <div className="text-[11px] uppercase tracking-wide font-semibold text-ink-2 mb-2">
              In this template
            </div>
            {used.length === 0 ? (
              <div className="text-xs text-amber-600 dark:text-amber-400">
                This template has no placeholders — every document would come out identical.
              </div>
            ) : (
              <div className="space-y-2">
                {used.map((v) => <VarRow key={v.name} v={v} />)}
              </div>
            )}

            {unused.length > 0 && (
              <>
                <div className="text-[11px] uppercase tracking-wide font-semibold text-ink-2 mt-4 mb-2">
                  Available, not used
                </div>
                <div className="flex flex-wrap gap-1">
                  {unused.map((v) => (
                    <Tooltip key={v.name} title={v.label}>
                      <Tag className="!mr-0 !text-[11px] !font-mono">{`{{ ${v.name} }}`}</Tag>
                    </Tooltip>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

const SOURCE_HINT: Record<string, string> = {
  auto: "Filled from the record automatically",
  typed: "Someone enters this on the deployment",
  fixed: "Always the same — our own details",
};

function VarRow({
  v,
}: {
  v: { name: string; label: string; source: "auto" | "typed" | "fixed"; sample: string };
}) {
  return (
    <div className="rounded-md border border-line bg-surface px-2.5 py-1.5">
      <div className="flex items-center gap-1.5 flex-wrap">
        <code className="text-[11px] text-indigo-700 dark:text-indigo-400">{`{{ ${v.name} }}`}</code>
        <Tooltip title={SOURCE_HINT[v.source]}>
          <Tag
            className="!mr-0 !text-[10px] !leading-4 !px-1"
            color={v.source === "typed" ? "orange" : v.source === "fixed" ? "default" : "blue"}
          >
            {v.source === "typed" ? "you enter" : v.source === "fixed" ? "fixed" : "auto"}
          </Tag>
        </Tooltip>
      </div>
      <div className="text-xs text-ink-2 mt-0.5">{v.label}</div>
      <div className="text-xs text-ink truncate" title={v.sample}>
        {v.sample || <span className="text-ink-3">—</span>}
      </div>
    </div>
  );
}

function UploadModal({
  kind, onClose, onDone,
}: {
  kind: Kind | null;
  onClose: () => void;
  onDone: (r: AgreementTemplateRow) => void;
}) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [file, setFile] = useState<{ s3_key: string; filename: string } | null>(null);
  const [uploading, setUploading] = useState(false);

  const save = useMutation({
    mutationFn: async () => {
      const v = await form.validateFields();
      if (!file) throw new Error("Choose a .docx file first");
      return jdApi.registerAgreementTemplate({
        kind: kind!, name: v.name, description: v.description || undefined,
        filename: file.filename, s3_key: file.s3_key,
      });
    },
    onSuccess: onDone,
    onError: (e: unknown) =>
      message.error(e instanceof Error ? e.message : "Could not save that template"),
  });

  async function pick(f: File) {
    setUploading(true);
    try {
      const presign = await api.post<{ upload_url: string; s3_key: string; headers: Record<string, string> }>(
        "/uploads/presign", { filename: f.name, content_type: f.type || undefined },
      );
      const r = await fetch(presign.upload_url, {
        method: "PUT", headers: presign.headers, body: f,
      });
      if (!r.ok) throw new Error("Upload failed");
      setFile({ s3_key: presign.s3_key, filename: f.name });
      if (!form.getFieldValue("name")) form.setFieldValue("name", f.name.replace(/\.docx$/i, ""));
    } catch (e) {
      message.error(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  return (
    <Modal
      open={!!kind}
      title={kind ? `Upload ${kind.toUpperCase()} template` : ""}
      onCancel={() => { setFile(null); form.resetFields(); onClose(); }}
      afterClose={() => { setFile(null); form.resetFields(); }}
      okText="Save template"
      okButtonProps={{ disabled: !file, loading: save.isPending }}
      onOk={() => save.mutate()}
      destroyOnHidden
    >
      <Form form={form} layout="vertical" className="!mt-3">
        <Form.Item
          name="name" label="Name"
          rules={[{ required: true, message: "Give it a name you'll recognise" }]}
        >
          <Input placeholder="NDA — Acme Software FTE" />
        </Form.Item>
        <Form.Item name="description" label="Note (optional)">
          <Input placeholder="What changed in this version" />
        </Form.Item>
      </Form>

      <Upload.Dragger
        accept=".docx"
        showUploadList={false}
        beforeUpload={(f) => { void pick(f as File); return false; }}
        disabled={uploading}
      >
        <p className="ant-upload-drag-icon"><InboxOutlined /></p>
        <p className="ant-upload-text">
          {file ? file.filename : "Drop the .docx here, or click to browse"}
        </p>
        <p className="ant-upload-hint">
          {uploading ? "Uploading…" : "Word format only — the placeholders live inside it."}
        </p>
      </Upload.Dragger>
    </Modal>
  );
}
