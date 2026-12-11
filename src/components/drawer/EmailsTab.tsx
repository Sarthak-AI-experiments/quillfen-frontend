"use client";

import { useState } from "react";
import { Button, List, Tag, Collapse, App } from "antd";
import { MailOutlined, PaperClipOutlined } from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/datetime";
import { EmptyState } from "@/components/EmptyState";
import { useRouter } from "next/navigation";
import type { Message, MessageAttachment, GoogleStatus } from "@/lib/types";
import { ComposeEmailModal } from "./ComposeEmailModal";
import { Loading, useFileViewer } from "@/components/ui";

interface Props {
  entityType: "lead" | "company" | "candidate";
  entityId: string;
  primaryEmail?: string | null;
}

export function EmailsTab({ entityType, entityId, primaryEmail }: Props) {
  const qc = useQueryClient();
  const { message } = App.useApp();
  const viewer = useFileViewer();
  const router = useRouter();
  const [composing, setComposing] = useState<{ replyTo?: Message; open: boolean }>({ open: false });

  const { data: googleStatus } = useQuery({
    queryKey: ["google-status"],
    queryFn: () => api.get<GoogleStatus>("/google/status"),
    staleTime: 60_000,
  });

  async function downloadAttachment(att: MessageAttachment) {
    try {
      const r = await api.get<{ url: string }>(`/messages/attachments/${att.id}/download?inline=true`);
      viewer.open({ title: att.name, filename: att.name, url: r.url, contentType: att.content_type,
        download: async () => { const d = await api.get<{ url: string }>(`/messages/attachments/${att.id}/download`); window.location.href = d.url; } });
    } catch (e: any) { message.error(e?.detail?.detail || "Failed"); }
  }

  const { data, isLoading } = useQuery({
    queryKey: ["messages", entityType, entityId],
    queryFn: () => api.get<Message[]>(`/messages?entity_type=${entityType}&entity_id=${entityId}`),
  });

  function refetch() { qc.invalidateQueries({ queryKey: ["messages", entityType, entityId] }); }

  async function syncNow() {
    await api.post("/messages/sync");
    refetch();
  }

  return (
    <div>
      <div className="flex gap-2 mb-3">
        <Button type="primary" icon={<MailOutlined />} onClick={() => setComposing({ open: true })}>
          Compose
        </Button>
        <Button onClick={syncNow}>Sync</Button>
      </div>

      {isLoading ? <Loading /> : (
        <List
          dataSource={data || []}
          locale={{
            emptyText: googleStatus && !googleStatus.connected ? (
              <EmptyState
                size="compact"
                title="Connect Google to send and sync email"
                description="Once connected, replies from this contact will appear here automatically."
                primaryAction={{
                  label: "Open Integrations",
                  onClick: () => router.push("/admin/settings/integrations"),
                }}
              />
            ) : (
              <EmptyState
                size="compact"
                title="No emails yet"
                description={primaryEmail ? `Compose a message to ${primaryEmail}.` : "Add an email address to this record first."}
                primaryAction={primaryEmail ? { label: "Compose", onClick: () => setComposing({ open: true }) } : undefined}
              />
            ),
          }}
          renderItem={(m) => (
            <List.Item>
              <Collapse
                ghost
                className="w-full"
                items={[{
                  key: m.id,
                  label: (
                    <div>
                      <div className="font-medium">
                        <Tag color={m.direction === "inbound" ? "blue" : "green"}>{m.direction}</Tag>
                        {m.subject || "(no subject)"}
                      </div>
                      <div className="text-xs text-ink-2">
                        {m.direction === "inbound" ? `from ${m.from_address}` : `to ${(m.to_addresses || []).join(", ")}`}
                        {" · "}
                        {formatDateTime(m.received_at || m.sent_at || m.created_at)}
                      </div>
                      <div className="text-xs text-ink-2 mt-1">{m.snippet}</div>
                      {m.attachments && m.attachments.length > 0 && (
                        <div className="text-xs text-ink-2 mt-1">
                          <PaperClipOutlined /> {m.attachments.length} attachment{m.attachments.length > 1 ? "s" : ""}
                        </div>
                      )}
                    </div>
                  ),
                  children: (
                    <div>
                      {m.body_html ? (
                        <iframe
                          className="w-full min-h-[200px] border rounded"
                          // CSP blocks scripts and remote resources (incl. tracking pixels)
                          // until the user explicitly chooses to load them.
                          srcDoc={`<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:;"></head><body>${m.body_html}</body></html>`}
                          sandbox=""
                          referrerPolicy="no-referrer"
                          title="email body"
                        />
                      ) : (
                        <pre className="whitespace-pre-wrap text-sm">{m.body_text}</pre>
                      )}
                      {m.attachments && m.attachments.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {m.attachments.map((a) => (
                            <Button key={a.id} size="small" icon={<PaperClipOutlined />}
                              onClick={() => downloadAttachment(a)}>
                              {a.name}
                            </Button>
                          ))}
                        </div>
                      )}
                      <div className="mt-2">
                        <Button size="small" onClick={() => setComposing({ open: true, replyTo: m })}>
                          Reply
                        </Button>
                      </div>
                    </div>
                  ),
                }]}
              />
            </List.Item>
          )}
        />
      )}

      <ComposeEmailModal
        open={composing.open}
        defaultTo={composing.replyTo
          ? composing.replyTo.from_address
          : primaryEmail || undefined}
        defaultSubject={composing.replyTo?.subject
          ? (composing.replyTo.subject.startsWith("Re:")
              ? composing.replyTo.subject
              : `Re: ${composing.replyTo.subject}`)
          : undefined}
        inReplyTo={composing.replyTo?.gmail_message_id}
        threadId={composing.replyTo?.gmail_thread_id || undefined}
        entityType={entityType}
        entityId={entityId}
        onClose={() => { setComposing({ open: false }); refetch(); }}
      />
    </div>
  );
}
