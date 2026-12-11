"use client";

import { Suspense, useEffect } from "react";
import { Card, Button, Tag, App, Popconfirm } from "antd";
import { GoogleOutlined } from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/datetime";
import { useRequirePermission } from "@/lib/permissions";
import type { GoogleStatus } from "@/lib/types";
import { Loading } from "@/components/ui";

/** Reads OAuth-callback search params; rendered inside a Suspense boundary. */
function CallbackToast() {
  const { message } = App.useApp();
  const params = useSearchParams();
  useEffect(() => {
    if (params.get("connected")) message.success("Google connected");
    if (params.get("error")) message.error(`Google error: ${params.get("error")}`);
  }, [params, message]);
  return null;
}

export default function IntegrationsPage() {
  useRequirePermission("settings", "view");
  const { message } = App.useApp();
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ["google-status"],
    queryFn: () => api.get<GoogleStatus>("/google/status"),
  });

  async function connect() {
    try {
      const r = await api.get<{ url: string }>("/google/connect");
      window.location.href = r.url;
    } catch (e: any) { message.error(e?.message || "Failed"); }
  }

  async function disconnect() {
    try {
      await api.post("/google/disconnect");
      qc.invalidateQueries({ queryKey: ["google-status"] });
      message.success("Disconnected");
    } catch (e: any) { message.error(e?.message || "Failed"); }
  }

  async function startGmailWatch() {
    try {
      await api.post("/messages/watch/start");
      message.success("Gmail watch started");
      qc.invalidateQueries({ queryKey: ["google-status"] });
    } catch (e: any) { message.error(e?.message || "Failed"); }
  }

  async function startCalWatch() {
    try {
      await api.post("/meetings/watch/start");
      message.success("Calendar watch started");
      qc.invalidateQueries({ queryKey: ["google-status"] });
    } catch (e: any) { message.error(e?.message || "Failed"); }
  }

  async function syncNow() {
    try {
      const [g, c] = await Promise.all([
        api.post<{ new_messages: number }>("/messages/sync"),
        api.post<{ changes: number }>("/meetings/sync"),
      ]);
      message.success(`Gmail: ${g.new_messages} new · Calendar: ${c.changes} changes`);
    } catch (e: any) { message.error(e?.message || "Failed"); }
  }

  return (
    <div className="p-6 max-w-2xl">
      <Suspense fallback={null}>
        <CallbackToast />
      </Suspense>
      <h2 className="text-lg font-semibold mb-4">Integrations</h2>
      <Card title={<span><GoogleOutlined /> Google (Gmail + Calendar)</span>}>
        {isLoading ? <Loading /> : data?.connected ? (
          <>
            <div className="mb-3">
              <Tag color="green">connected</Tag>
              <span className="text-sm text-ink">{data.email}</span>
            </div>
            <div className="text-xs text-ink-2 mb-4">
              Connected {formatDateTime(data.connected_at)}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button onClick={syncNow}>Sync now</Button>
              <Button onClick={startGmailWatch} disabled={data.gmail_watching}>
                {data.gmail_watching ? "Gmail watch active" : "Start Gmail watch"}
              </Button>
              <Button onClick={startCalWatch} disabled={data.calendar_watching}>
                {data.calendar_watching ? "Calendar watch active" : "Start Calendar watch"}
              </Button>
              <Popconfirm title="Disconnect Google?" onConfirm={disconnect}>
                <Button danger>Disconnect</Button>
              </Popconfirm>
            </div>
          </>
        ) : (
          <>
            <p className="text-sm text-ink-2 mb-3">
              Connect your Google account to send emails from inside the CRM,
              receive replies on linked records, and sync your calendar.
            </p>
            <Button type="primary" icon={<GoogleOutlined />} onClick={connect}>
              Connect Google
            </Button>
          </>
        )}
      </Card>
    </div>
  );
}
