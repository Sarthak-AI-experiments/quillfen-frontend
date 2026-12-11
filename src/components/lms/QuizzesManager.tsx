"use client";

import { useState } from "react";
import { App, Button, Input, Popconfirm, Table, Modal, Form } from "antd";
import {
  PlusOutlined, DeleteOutlined, EditOutlined, ArrowLeftOutlined, SearchOutlined,
} from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { lmsApi } from "@/lib/lms";
import type { LmsQuizListItem } from "@/lib/types";
import QuizEditor from "./QuizEditor";

/** Quiz management surface — create/edit quizzes, reusable across lessons.
 *  Rendered both by the /admin/lms/quizzes route and as the Quizzes tab inside
 *  My Learning, so the two stay in sync. Permission gating lives with each host
 *  (the route checks it; the tab is only rendered at team scope). */
export function QuizzesManager() {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [activeQuizId, setActiveQuizId] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const { data: quizzes, refetch: refetchList, isLoading } = useQuery({
    queryKey: ["lms-quizzes"],
    queryFn: () => lmsApi.listQuizzes(),
  });

  const activeQuiz = (quizzes || []).find((q) => q.id === activeQuizId) || null;

  async function createQuiz(v: { title: string; description?: string }) {
    try {
      const q = await lmsApi.createQuiz(v);
      setActiveQuizId(q.id);
      setCreating(false);
      refetchList();
      message.success("Quiz created");
    } catch (e) {
      message.error((e as Error).message);
    }
  }

  async function deleteQuiz(id: string) {
    try {
      await lmsApi.deleteQuiz(id);
      if (activeQuizId === id) setActiveQuizId(null);
      refetchList();
      qc.invalidateQueries({ queryKey: ["lms-quizzes"] });
      message.success("Quiz deleted");
    } catch (e) {
      message.error((e as Error).message);
    }
  }

  /* Detail view ─────────────────────────────────────────────── */
  if (activeQuizId) {
    return (
      <div className="bg-surface min-h-screen">
        <div className="sticky top-0 z-10 bg-surface/85 backdrop-blur supports-[backdrop-filter]:bg-white/70 border-b border-line">
          <div className="max-w-5xl mx-auto px-6 py-4">
            <button
              onClick={() => setActiveQuizId(null)}
              className="text-xs font-medium text-ink-2 hover:text-ink transition-colors inline-flex items-center gap-1 mb-2"
            >
              <ArrowLeftOutlined /> All quizzes
            </button>
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="text-xl md:text-2xl font-semibold tracking-tight text-ink">
                {activeQuiz?.title || "Quiz"}
              </h1>
              {activeQuiz && (
                <span className="text-[11px] text-ink-3 tabular-nums">
                  {activeQuiz.question_count} question{activeQuiz.question_count === 1 ? "" : "s"}
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="max-w-5xl mx-auto px-6 py-6">
          <QuizEditor quizId={activeQuizId} />
        </div>
      </div>
    );
  }

  /* List view ───────────────────────────────────────────────── */
  const filtered = (quizzes || []).filter(
    (q) => !search.trim() || q.title.toLowerCase().includes(search.trim().toLowerCase())
  );

  return (
    <div className="bg-surface min-h-screen">
      <div className="max-w-5xl mx-auto px-6 py-8">
        <div className="flex items-start justify-between gap-3 flex-wrap mb-6">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-ink">Quizzes</h1>
            <p className="text-sm text-ink-2 mt-1">
              Create and edit quizzes. Quizzes are reusable across lessons.
            </p>
          </div>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
            New quiz
          </Button>
        </div>

        <div className="mb-4">
          <Input
            prefix={<SearchOutlined className="text-ink-3" />}
            placeholder="Search quizzes by title"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            allowClear
            style={{ maxWidth: 360 }}
          />
        </div>

        <div className="rounded-xl border border-line/70 overflow-hidden bg-surface">
          <Table<LmsQuizListItem>
            rowKey="id"
            loading={isLoading}
            dataSource={filtered}
            pagination={filtered.length > 25 ? { pageSize: 25, hideOnSinglePage: true } : false}
            locale={{
              emptyText: (
                <div className="py-12 text-center">
                  <h3 className="text-base font-semibold text-ink tracking-tight">
                    {search ? "No quizzes match" : "No quizzes yet"}
                  </h3>
                  <p className="text-sm text-ink-2 mt-1.5">
                    {search ? "Try a different search term." : "Create your first quiz to get started."}
                  </p>
                </div>
              ),
            }}
            onRow={(r) => ({
              onClick: () => setActiveQuizId(r.id),
              style: { cursor: "pointer" },
            })}
            columns={[
              {
                title: "Title", dataIndex: "title",
                render: (t, r) => (
                  <div className="min-w-0">
                    <div className="font-medium text-ink truncate">{t}</div>
                    {r.description && (
                      <div className="text-xs text-ink-2 truncate mt-0.5">{r.description}</div>
                    )}
                  </div>
                ),
              },
              {
                title: "Questions", dataIndex: "question_count", width: 110, align: "right",
                render: (n) => <span className="tabular-nums">{n}</span>,
                sorter: (a, b) => a.question_count - b.question_count,
              },
              {
                title: "Pass %", dataIndex: "pass_threshold_pct", width: 90, align: "right",
                render: (v) => <span className="tabular-nums">{v != null ? `${v}%` : <span className="text-ink-3">—</span>}</span>,
              },
              {
                title: "Time limit", dataIndex: "time_limit_minutes", width: 110, align: "right",
                render: (v) => <span className="tabular-nums">{v ? `${v} min` : <span className="text-ink-3">—</span>}</span>,
              },
              {
                title: "Updated", dataIndex: "updated_at", width: 130,
                render: (v) => <span className="text-sm text-ink-2 tabular-nums">{new Date(v).toLocaleDateString()}</span>,
                sorter: (a, b) => a.updated_at.localeCompare(b.updated_at),
                defaultSortOrder: "descend",
              },
              {
                title: "", key: "actions", width: 90,
                render: (_, r) => (
                  <div className="flex gap-1 justify-end" onClick={(e) => e.stopPropagation()}>
                    <button
                      onClick={() => setActiveQuizId(r.id)}
                      className="text-ink-3 hover:text-ink transition-colors p-1.5"
                      aria-label="Edit"
                    >
                      <EditOutlined />
                    </button>
                    <Popconfirm
                      title="Delete this quiz?"
                      description="Questions and attempts will be removed."
                      okText="Delete" okButtonProps={{ danger: true }}
                      onConfirm={() => deleteQuiz(r.id)}
                    >
                      <button
                        className="text-ink-3 hover:text-red-500 transition-colors p-1.5"
                        aria-label="Delete"
                      >
                        <DeleteOutlined />
                      </button>
                    </Popconfirm>
                  </div>
                ),
              },
            ]}
          />
        </div>
      </div>

      <Modal open={creating} title="New quiz" onCancel={() => setCreating(false)} footer={null} destroyOnHidden>
        <Form layout="vertical" onFinish={createQuiz}>
          <Form.Item name="title" label="Title" rules={[{ required: true }]}>
            <Input autoFocus placeholder="e.g. Chapter 1 review" />
          </Form.Item>
          <Form.Item name="description" label="Description (optional)">
            <Input.TextArea rows={3} placeholder="What does this quiz cover?" />
          </Form.Item>
          <div className="flex justify-end gap-2">
            <Button onClick={() => setCreating(false)}>Cancel</Button>
            <Button type="primary" htmlType="submit">Create quiz</Button>
          </div>
        </Form>
      </Modal>
    </div>
  );
}
