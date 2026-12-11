"use client";

import { useState } from "react";
import {
  Upload, Button, List, App, Tag, Modal, Form, Select, Steps, Space,
} from "antd";
import { UploadOutlined } from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/datetime";
import { EmptyState } from "@/components/EmptyState";
import { errMsg } from "@/lib/pipeline";
import type { OppDoc, OppDocStatus, OppDocType } from "@/lib/types";
import { Loading } from "@/components/ui";

const DOC_TYPES: { value: OppDocType; label: string }[] = [
  { value: "proposal", label: "Proposal" },
  { value: "sow", label: "SOW" },
  { value: "profile_pack", label: "Profile pack" },
  { value: "agreement", label: "Agreement" },
];

// Forward-only workflow. `declined` is a terminal alternative to `signed`.
const STATUS_FLOW: OppDocStatus[] = ["draft", "sent", "viewed", "signed"];

function statusColor(s: OppDocStatus): string {
  switch (s) {
    case "signed": return "green";
    case "declined": return "red";
    case "viewed": return "blue";
    case "sent": return "geekblue";
    default: return "default";
  }
}

/** The next status(es) a doc can advance to. Forward-only; terminal states have none. */
function nextStatuses(s: OppDocStatus): OppDocStatus[] {
  switch (s) {
    case "draft": return ["sent"];
    case "sent": return ["viewed", "declined"];
    case "viewed": return ["signed", "declined"];
    default: return [];
  }
}

interface Props { opportunityId: string }

export function OppDocumentsTab({ opportunityId }: Props) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [uploading, setUploading] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [docType, setDocType] = useState<OppDocType>("proposal");

  const { data, isLoading } = useQuery({
    queryKey: ["opp-documents", opportunityId],
    queryFn: () => api.get<OppDoc[]>(`/pipeline/opportunities/${opportunityId}/documents`),
    enabled: !!opportunityId,
  });

  function refetch() { qc.invalidateQueries({ queryKey: ["opp-documents", opportunityId] }); }

  async function doUpload(file: File, type: OppDocType) {
    setUploading(true);
    try {
      const presign = await api.post<{ upload_url: string; s3_key: string; headers: Record<string, string> }>(
        "/documents/presign",
        { entity_type: "opportunity", entity_id: opportunityId, filename: file.name, content_type: file.type || undefined },
      );
      const r = await fetch(presign.upload_url, { method: "PUT", headers: presign.headers, body: file });
      if (!r.ok) throw new Error(`Upload failed: ${r.status}`);
      await api.post("/pipeline/documents", {
        opportunity_id: opportunityId,
        name: file.name,
        s3_key: presign.s3_key,
        doc_type: type,
        content_type: file.type || undefined,
        size_bytes: file.size,
      });
      message.success("Uploaded");
      refetch();
    } catch (e) {
      message.error(errMsg(e, "Upload failed"));
    } finally {
      setUploading(false);
      setPendingFile(null);
    }
  }

  async function advance(doc: OppDoc, status: OppDocStatus) {
    try {
      await api.patch(`/pipeline/documents/${doc.id}/status`, { status });
      message.success(`Marked ${status}`);
      refetch();
    } catch (e) {
      message.error(errMsg(e, "Status change not allowed"));
    }
  }

  return (
    <div>
      <Upload
        beforeUpload={(file) => { setPendingFile(file as File); return false; }}
        showUploadList={false}
        className="mb-4 block"
      >
        <Button icon={<UploadOutlined />} loading={uploading}>Upload document</Button>
      </Upload>

      {isLoading ? <Loading /> : (
        <List
          dataSource={data || []}
          locale={{
            emptyText: <EmptyState size="compact" title="No documents yet" description="Upload a proposal, SOW, profile pack, or agreement." />,
          }}
          renderItem={(doc) => {
            const flowIdx = STATUS_FLOW.indexOf(doc.status);
            return (
              <List.Item>
                <div className="w-full">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-medium">{doc.name}</div>
                    <Space>
                      <Tag>{DOC_TYPES.find((t) => t.value === doc.doc_type)?.label || doc.doc_type}</Tag>
                      {doc.version != null && <Tag>v{doc.version}</Tag>}
                      <Tag color={statusColor(doc.status)}>{doc.status}</Tag>
                    </Space>
                  </div>
                  {doc.status !== "declined" && (
                    <Steps
                      size="small"
                      className="mt-2"
                      current={flowIdx < 0 ? 0 : flowIdx}
                      items={STATUS_FLOW.map((s) => ({ title: s }))}
                    />
                  )}
                  <div className="text-xs text-ink-2 mt-1">
                    {doc.sent_at && <>sent {formatDateTime(doc.sent_at)} · </>}
                    {doc.signed_at && <>signed {formatDateTime(doc.signed_at)} · </>}
                    {formatDateTime(doc.created_at)}
                  </div>
                  {nextStatuses(doc.status).length > 0 && (
                    <Space className="mt-2">
                      {nextStatuses(doc.status).map((s) => (
                        <Button
                          key={s}
                          size="small"
                          danger={s === "declined"}
                          type={s === "signed" ? "primary" : "default"}
                          onClick={() => advance(doc, s)}
                        >
                          Mark {s}
                        </Button>
                      ))}
                    </Space>
                  )}
                </div>
              </List.Item>
            );
          }}
        />
      )}

      <Modal
        open={!!pendingFile}
        title="Document type"
        onCancel={() => setPendingFile(null)}
        onOk={() => { if (pendingFile) void doUpload(pendingFile, docType); }}
        okText="Upload"
        confirmLoading={uploading}
        destroyOnClose
      >
        <Form layout="vertical">
          <Form.Item label="File">
            <span className="text-ink-2">{pendingFile?.name}</span>
          </Form.Item>
          <Form.Item label="Type">
            <Select value={docType} onChange={setDocType} options={DOC_TYPES} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
