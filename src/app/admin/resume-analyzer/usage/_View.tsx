"use client";

/** Admin: per-user resume-analyser usage + recent runs. */
import { useState } from "react";
import { Button, Card, Tag, Table, Tabs, Empty } from "antd";
import { SkeletonRows, StatusChip } from "@/components/ui";
import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { resumeApi } from "@/lib/resume";
import type { ResumeRun, ResumeUsageRow } from "@/lib/types";

/** Status → shared StatusChip label/tone — the same vocabulary as My runs,
 *  so "queued" doesn't read as an unstyled lowercase slug here and "In queue"
 *  there. */
const RUN_STATUS: Record<string, { label: string; tone: "warning" | "info" | "success" | "danger" }> = {
  queued:    { label: "In queue",   tone: "warning" },
  running:   { label: "Processing", tone: "info" },
  succeeded: { label: "Done",       tone: "success" },
  failed:    { label: "Failed",     tone: "danger" },
};

export function ResumeUsageView() {
  return (
    <div>
      <Tabs items={[
        { key: "usage", label: "By user", children: <UsageTab /> },
        { key: "runs", label: "Recent runs", children: <RunsTab /> },
      ]} />
    </div>
  );
}

function UsageTab() {
  const { data, isLoading } = useQuery({
    queryKey: ["resume-usage"],
    queryFn: () => resumeApi.usage(),
  });
  if (isLoading) return <SkeletonRows rows={5} cols={4} />;
  if (!data || data.length === 0) return <Empty description="No analyser runs yet." />;
  return (
    <Card>
      <Table<ResumeUsageRow>
        rowKey="actor_id" pagination={false} size="middle"
        dataSource={data}
        columns={[
          { title: "User", render: (_, r) => r.actor_name || r.actor_id.slice(0, 8) },
          { title: "Runs", dataIndex: "runs", width: 80 },
          { title: "Succeeded", dataIndex: "succeeded", width: 100,
            render: (n) => <Tag color="green">{n}</Tag> },
          { title: "Failed", dataIndex: "failed", width: 80,
            render: (n) => n > 0 ? <Tag color="red">{n}</Tag> : <span className="text-ink-3">0</span> },
          { title: "Tokens", dataIndex: "total_tokens", width: 120,
            render: (n) => n.toLocaleString() },
          { title: "Avg score", dataIndex: "avg_score_pct", width: 110,
            render: (n) => n != null ? `${Math.round(n)}%` : "—" },
        ]}
      />
    </Card>
  );
}

function RunsTab() {
  // Resume runs grow ~50/week — page the table client-side and let the
  // admin pull more history from the server on demand.
  const [limit, setLimit] = useState(200);
  const { data, isLoading, isFetching } = useQuery({
    queryKey: ["resume-runs-all", limit],
    queryFn: () => resumeApi.listRuns({ limit }),
    placeholderData: (prev) => prev,
  });
  if (isLoading) return <SkeletonRows rows={5} cols={4} />;
  if (!data || data.length === 0) return <Empty description="No runs yet." />;
  return (
    <Card>
      <Table<ResumeRun>
        rowKey="id" size="middle"
        pagination={{ pageSize: 50, showSizeChanger: true, showTotal: (t, r) => `${r[0]}–${r[1]} of ${t} loaded` }}
        dataSource={data}
        columns={[
          { title: "When", dataIndex: "created_at", width: 140,
            render: (d) => dayjs(d).format("MMM D, HH:mm") },
          { title: "Candidate", dataIndex: "candidate_name", render: (n, r) => n || r.candidate_id.slice(0, 8) },
          { title: "Template", dataIndex: "template_name", render: (n) => n || "—" },
          { title: "User", dataIndex: "actor_name", render: (n, r) => n || (r.actor_id || "—").slice(0, 8) },
          { title: "Status", dataIndex: "status", width: 100,
            render: (s) => {
              const m = RUN_STATUS[s];
              return m ? <StatusChip status={m.label} tone={m.tone} /> : <StatusChip status={s} />;
            } },
          { title: "Score", dataIndex: "score_pct", width: 90,
            render: (s) => s != null ? `${s}%` : "—" },
          { title: "Tokens", dataIndex: "total_tokens", width: 100,
            render: (n) => n != null ? n.toLocaleString() : "—" },
          { title: "Time", dataIndex: "duration_ms", width: 80,
            render: (ms) => ms != null ? `${(ms / 1000).toFixed(1)}s` : "—" },
        ]}
      />
      {data.length >= limit && (
        <div className="text-center pt-3">
          <Button size="small" loading={isFetching} onClick={() => setLimit((l) => l + 200)}>
            Load 200 more from server
          </Button>
        </div>
      )}
    </Card>
  );
}
