"use client";

/**
 * Interview detail drawer — the home for a single interview: subject, stage,
 * status (changeable), format/time/panel, the Meet link, and a discussion
 * thread with per-message attachments. Status changes auto-post into the thread.
 */
import { App, Drawer, Select, Tag, Divider, Space } from "antd";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { interviewsApi } from "@/lib/interviews";
import { CommentThread } from "@/components/CommentThread";
import type { Interview, InterviewStatus } from "@/lib/types";
import { Loading } from "@/components/ui";

const STATUSES: InterviewStatus[] = ["scheduled", "completed", "on_hold", "next_round", "cancelled", "no_show"];
const STATUS_COLORS: Record<string, string> = {
  scheduled: "blue", completed: "green", on_hold: "orange",
  next_round: "purple", cancelled: "default", no_show: "red",
};

interface Props {
  interviewId: string | null;
  /** Optional preloaded row to render immediately while the thread loads. */
  initial?: Interview | null;
  onClose: () => void;
  onChanged?: () => void;
}

export function InterviewDrawer({ interviewId, initial, onClose, onChanged }: Props) {
  const { message } = App.useApp();
  const qc = useQueryClient();

  // We don't have a GET /interviews/{id}; the list provides the row. Use the
  // passed-in row, refreshing the global list on changes.
  const iv = initial || null;

  async function setStatus(status: InterviewStatus) {
    if (!interviewId) return;
    try {
      await interviewsApi.update(interviewId, { status });
      message.success("Status updated");
      qc.invalidateQueries({ queryKey: ["interviews-global"] });
      onChanged?.();
    } catch (e) {
      message.error((e as Error).message);
    }
  }

  return (
    <Drawer
      open={!!interviewId}
      onClose={onClose}
      width={620}
      title={iv ? `${iv.stage} interview — ${iv.subject_name || ""}` : "Interview"}
    >
      {!interviewId ? null : !iv ? (
        <Loading />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Tag color="blue">{iv.stage}</Tag>
            <Tag color={iv.subject_kind === "employee" ? "geekblue" : "default"}>
              {iv.subject_kind === "employee" ? "Employee" : "Candidate"}
            </Tag>
            {iv.format && <Tag color={iv.format === "virtual" ? "cyan" : "default"}>{iv.format === "virtual" ? "Virtual" : "In-person"}</Tag>}
            {iv.meet_link && <a href={iv.meet_link} target="_blank" rel="noreferrer">Join</a>}
          </div>

          <div className="text-sm text-ink-2 space-y-1">
            {iv.scheduled_at && <div>When: {dayjs(iv.scheduled_at).format("MMM D, YYYY HH:mm")}</div>}
            {iv.location && <div>Location: {iv.location}</div>}
            {iv.score != null && <div>Score: {iv.score}/5</div>}
          </div>

          <div>
            <div className="text-xs uppercase text-ink-2 mb-1">Status</div>
            <Space>
              <Select
                value={iv.status}
                style={{ width: 200 }}
                onChange={(v) => setStatus(v as InterviewStatus)}
                options={STATUSES.map((s) => ({ value: s, label: s.replace(/_/g, " ") }))}
              />
              <Tag color={STATUS_COLORS[iv.status] || "default"}>{iv.status.replace(/_/g, " ")}</Tag>
            </Space>
          </div>

          {iv.feedback && (
            <div>
              <div className="text-xs uppercase text-ink-2 mb-1">Feedback</div>
              <div className="text-sm bg-surface-2 border rounded p-2 whitespace-pre-wrap">{iv.feedback}</div>
            </div>
          )}

          <Divider>Discussion</Divider>
          <CommentThread entityType="interview" entityId={interviewId} />
        </div>
      )}
    </Drawer>
  );
}
