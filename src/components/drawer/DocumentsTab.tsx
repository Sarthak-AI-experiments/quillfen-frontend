"use client";

import { useState } from "react";
import { Upload, Button, List, Popconfirm, App } from "antd";
import { UploadOutlined, DownloadOutlined, DeleteOutlined, EyeOutlined } from "@ant-design/icons";
import type { UploadFile } from "antd/es/upload/interface";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/datetime";
import { EmptyState } from "@/components/EmptyState";
import type { DocumentRow } from "@/lib/types";
import { Loading, useFileViewer } from "@/components/ui";

interface Props {
  entityType: "lead" | "company" | "candidate";
  entityId: string;
}

export function DocumentsTab({ entityType, entityId }: Props) {
  const { message } = App.useApp();
  const viewer = useFileViewer();
  const qc = useQueryClient();
  const [uploading, setUploading] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["documents", entityType, entityId],
    queryFn: () => api.get<DocumentRow[]>(`/documents?entity_type=${entityType}&entity_id=${entityId}`),
    enabled: !!entityId,
  });

  function refetch() { qc.invalidateQueries({ queryKey: ["documents", entityType, entityId] }); }

  async function uploadFile(file: File) {
    setUploading(true);
    try {
      const presign = await api.post<{ upload_url: string; s3_key: string; headers: Record<string, string> }>(
        "/documents/presign",
        { entity_type: entityType, entity_id: entityId, filename: file.name, content_type: file.type || undefined },
      );
      const r = await fetch(presign.upload_url, {
        method: "PUT",
        headers: presign.headers,
        body: file,
      });
      if (!r.ok) throw new Error(`Upload failed: ${r.status}`);
      await api.post("/documents", {
        entity_type: entityType,
        entity_id: entityId,
        name: file.name,
        s3_key: presign.s3_key,
        content_type: file.type || undefined,
        size_bytes: file.size,
      });
      message.success("Uploaded");
      refetch();
    } catch (e: any) {
      message.error(e?.detail?.detail || e?.message || "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function view(doc: DocumentRow) {
    try {
      const r = await api.get<{ url: string }>(`/documents/${doc.id}/download?inline=true`);
      viewer.open({ title: doc.name, filename: doc.name, url: r.url, contentType: doc.content_type,
        download: async () => { const d = await api.get<{ url: string }>(`/documents/${doc.id}/download`); window.location.href = d.url; } });
    } catch (e: any) {
      message.error(e?.detail?.detail || "Could not open the file");
    }
  }
  async function download(doc: DocumentRow) {
    try {
      const r = await api.get<{ url: string }>(`/documents/${doc.id}/download`);
      window.location.href = r.url;
    } catch (e: any) {
      message.error(e?.detail?.detail || "Download failed");
    }
  }

  async function remove(doc: DocumentRow) {
    try {
      await api.delete(`/documents/${doc.id}`);
      message.success("Deleted");
      refetch();
    } catch (e: any) { message.error(e?.detail?.detail || "Failed"); }
  }

  return (
    <div>
      <Upload.Dragger
        beforeUpload={(file) => { uploadFile(file as File); return false; }}
        showUploadList={false}
        multiple
        className="mb-4"
      >
        <p className="ant-upload-drag-icon"><UploadOutlined /></p>
        <p className="ant-upload-text">Drop files here, or click to browse</p>
        <p className="ant-upload-hint text-xs">
          {uploading ? "Uploading…" : "Upload contracts, resumes, decks, etc."}
        </p>
      </Upload.Dragger>

      <div className="mt-4">
        {isLoading ? <Loading /> : (
          <List
            dataSource={data || []}
            locale={{
              emptyText: <EmptyState size="compact" title="No documents yet" description="Drop files above to attach them to this record." />,
            }}
            renderItem={(doc) => (
              <List.Item
                actions={[
                  <Button key="view" size="small" icon={<EyeOutlined />} onClick={() => view(doc)}>View</Button>,
                  <Button key="dl" size="small" type="text" icon={<DownloadOutlined />} onClick={() => download(doc)} aria-label="Download" />,
                  <Popconfirm key="del" title="Delete this document?" onConfirm={() => remove(doc)}>
                    <Button size="small" danger icon={<DeleteOutlined />} />
                  </Popconfirm>,
                ]}
              >
                <div>
                  <div className="font-medium">{doc.name}</div>
                  <div className="text-xs text-ink-2">
                    {formatBytes(doc.size_bytes)} · {formatDateTime(doc.created_at)}
                  </div>
                </div>
              </List.Item>
            )}
          />
        )}
      </div>
    </div>
  );
}

function formatBytes(n: number | null | undefined): string {
  if (!n) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
