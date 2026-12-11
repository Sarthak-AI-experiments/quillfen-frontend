"use client";

/** Inline quiz editor — used inside the course builder's right pane (when a
 *  lesson is type=quiz with an attached quiz_id) and on the standalone
 *  Quizzes page. Auto-saves quiz settings (debounced) and per-question edits.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { App, Button, Input, InputNumber, Select, Switch, Popconfirm, Tooltip } from "antd";
import {
  PlusOutlined, DeleteOutlined, HolderOutlined, CheckOutlined,
} from "@ant-design/icons";
import {
  DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { lmsApi } from "@/lib/lms";
import type { LmsQuiz, LmsQuizQuestion, QuestionType } from "@/lib/types";

/* ─── helpers ──────────────────────────────────────────────────────────── */

const QTYPE_LABELS: Record<QuestionType, string> = {
  single_choice: "Single choice",
  multi_choice: "Multi choice",
  true_false: "True / False",
  short_answer: "Short answer",
};
const QTYPE_HINTS: Record<QuestionType, string> = {
  single_choice: "One correct answer",
  multi_choice: "Multiple correct answers",
  true_false: "Yes/no question",
  short_answer: "Free-text response",
};

function newId() {
  return `c_${Math.random().toString(36).slice(2, 10)}`;
}

function isIncomplete(q: LmsQuizQuestion): boolean {
  if (!q.prompt || !q.prompt.trim()) return true;
  if (q.type === "single_choice" || q.type === "multi_choice" || q.type === "true_false") {
    const choices = q.choices || [];
    if (choices.length < 2) return true;
    if (!choices.some((c) => c.correct)) return true;
    if (choices.some((c) => !c.text?.trim())) return true;
  } else if (q.type === "short_answer") {
    if (!(q.correct_answers || []).length) return true;
  }
  return false;
}

/* ─── outer ────────────────────────────────────────────────────────────── */

export default function QuizEditor({ quizId }: { quizId: string }) {
  const qc = useQueryClient();
  const { data: quiz, isLoading } = useQuery({
    queryKey: ["lms-quiz", quizId],
    queryFn: () => lmsApi.getQuiz(quizId),
  });

  function refetch() {
    qc.invalidateQueries({ queryKey: ["lms-quiz", quizId] });
    qc.invalidateQueries({ queryKey: ["lms-quizzes"] });
  }

  if (isLoading || !quiz) {
    return (
      <div className="space-y-3">
        <div className="h-12 bg-surface-2 rounded-lg animate-pulse" />
        <div className="h-32 bg-surface-2 rounded-lg animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <QuizSettings quiz={quiz} onChanged={refetch} />
      <QuestionList quiz={quiz} onChanged={refetch} />
    </div>
  );
}

/* ─── settings (auto-save, debounced) ──────────────────────────────────── */

function QuizSettings({ quiz, onChanged }: { quiz: LmsQuiz; onChanged: () => void }) {
  const { message } = App.useApp();
  const [draft, setDraft] = useState<Partial<LmsQuiz>>({
    title: quiz.title,
    description: quiz.description || "",
    pass_threshold_pct: quiz.pass_threshold_pct ?? null,
    time_limit_minutes: quiz.time_limit_minutes ?? null,
    randomize_questions: quiz.randomize_questions,
    randomize_answers: quiz.randomize_answers,
    show_feedback: quiz.show_feedback,
  });
  const [savedState, setSavedState] = useState<"idle" | "saving" | "saved">("idle");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // When the quiz prop refreshes (e.g. after question add), refresh local fields too,
  // but only if user isn't currently editing (savedState idle && draft matches server).
  useEffect(() => {
    setDraft({
      title: quiz.title,
      description: quiz.description || "",
      pass_threshold_pct: quiz.pass_threshold_pct ?? null,
      time_limit_minutes: quiz.time_limit_minutes ?? null,
      randomize_questions: quiz.randomize_questions,
      randomize_answers: quiz.randomize_answers,
      show_feedback: quiz.show_feedback,
    });
  }, [quiz.id]);

  function patch(partial: Partial<LmsQuiz>) {
    const next = { ...draft, ...partial };
    setDraft(next);
    setSavedState("saving");
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(async () => {
      try {
        await lmsApi.updateQuiz(quiz.id, partial);
        setSavedState("saved");
        onChanged();
        setTimeout(() => setSavedState("idle"), 1500);
      } catch (e) {
        message.error((e as Error).message);
        setSavedState("idle");
      }
    }, 600);
  }

  return (
    <section className="rounded-xl border border-line/70 bg-surface">
      <div className="px-5 py-3.5 border-b border-line flex items-center justify-between gap-3">
        <div className="text-sm font-semibold text-ink tracking-tight">Quiz settings</div>
        <SaveBadge state={savedState} />
      </div>
      <div className="p-5 space-y-4">
        <Field label="Title">
          <Input
            value={draft.title || ""}
            onChange={(e) => patch({ title: e.target.value })}
            placeholder="e.g. Chapter 1 review"
          />
        </Field>
        <Field label="Description" hint="Shown to learners before they start.">
          <Input.TextArea
            rows={2}
            value={(draft.description as string) || ""}
            onChange={(e) => patch({ description: e.target.value })}
          />
        </Field>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Field label="Pass threshold %">
            <InputNumber
              min={0} max={100} className="!w-full"
              value={(draft.pass_threshold_pct as number | null) ?? undefined}
              onChange={(v) => patch({ pass_threshold_pct: (v ?? null) as number | null })}
              placeholder="Course default"
            />
          </Field>
          <Field label="Time limit (min)">
            <InputNumber
              min={0} className="!w-full"
              value={(draft.time_limit_minutes as number | null) ?? undefined}
              onChange={(v) => patch({ time_limit_minutes: (v ?? null) as number | null })}
              placeholder="No limit"
            />
          </Field>
          <Field label="Feedback">
            <Select
              value={draft.show_feedback}
              onChange={(v) => patch({ show_feedback: v })}
              className="!w-full"
              options={[
                { value: "immediate", label: "After each question" },
                { value: "end", label: "After submit" },
                { value: "never", label: "Never" },
              ]}
            />
          </Field>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <ToggleField
            label="Randomize question order"
            value={!!draft.randomize_questions}
            onChange={(v) => patch({ randomize_questions: v })}
          />
          <ToggleField
            label="Randomize answer order"
            value={!!draft.randomize_answers}
            onChange={(v) => patch({ randomize_answers: v })}
          />
        </div>
      </div>
    </section>
  );
}

function SaveBadge({ state }: { state: "idle" | "saving" | "saved" }) {
  if (state === "idle") return null;
  return (
    <span className="text-xs text-ink-3 inline-flex items-center gap-1.5">
      <span className={`h-1.5 w-1.5 rounded-full ${state === "saved" ? "bg-emerald-500" : "bg-amber-500 animate-pulse"}`} />
      {state === "saved" ? "Saved" : "Saving..."}
    </span>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-[11px] uppercase tracking-wider font-medium text-ink-2 mb-1.5">{label}</label>
      {children}
      {hint && <div className="text-[11px] text-ink-3 mt-1">{hint}</div>}
    </div>
  );
}

function ToggleField({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center justify-between gap-3 px-3 py-2 rounded-md border border-line/70 hover:border-line transition-colors cursor-pointer">
      <span className="text-sm text-ink">{label}</span>
      <Switch size="small" checked={value} onChange={onChange} />
    </label>
  );
}

/* ─── question list ────────────────────────────────────────────────────── */

function QuestionList({ quiz, onChanged }: { quiz: LmsQuiz; onChanged: () => void }) {
  const { message } = App.useApp();
  const [orderedQuestions, setOrderedQuestions] = useState(quiz.questions);
  const [adding, setAdding] = useState(false);

  useEffect(() => { setOrderedQuestions(quiz.questions); }, [quiz.questions]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // No reorder API for questions in the backend; we update each question's `order` field.
  async function onDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = orderedQuestions.findIndex((q) => q.id === active.id);
    const newIndex = orderedQuestions.findIndex((q) => q.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    const next = arrayMove(orderedQuestions, oldIndex, newIndex);
    setOrderedQuestions(next);
    try {
      await Promise.all(
        next.map((q, i) =>
          q.order === i
            ? Promise.resolve()
            : lmsApi.updateQuestion(q.id, { ...q, order: i })
        )
      );
      onChanged();
    } catch (e) {
      message.error((e as Error).message);
      setOrderedQuestions(quiz.questions);
    }
  }

  async function addQuestion(type: QuestionType) {
    try {
      const base: Partial<LmsQuizQuestion> = {
        type,
        prompt: "",
        points: 1,
        order: orderedQuestions.length,
      };
      if (type === "true_false") {
        base.choices = [
          { id: newId(), text: "True", correct: false },
          { id: newId(), text: "False", correct: false },
        ];
      } else if (type === "single_choice" || type === "multi_choice") {
        base.choices = [
          { id: newId(), text: "", correct: false },
          { id: newId(), text: "", correct: false },
        ];
      } else {
        base.correct_answers = [];
      }
      await lmsApi.addQuestion(quiz.id, base);
      onChanged();
      setAdding(false);
    } catch (e) {
      message.error((e as Error).message);
    }
  }

  const incompleteCount = orderedQuestions.filter(isIncomplete).length;
  return (
    <section>
      <div className="flex items-center justify-between mb-3 px-1">
        <div className="text-[11px] uppercase tracking-wider font-medium text-ink-3">
          Questions
        </div>
        <span className="text-[11px] text-ink-3 tabular-nums">
          {orderedQuestions.length} question{orderedQuestions.length === 1 ? "" : "s"}
        </span>
      </div>

      {incompleteCount > 0 && (
        <div className="mb-3 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50/60 dark:bg-amber-900/25 px-3 py-2 text-xs text-amber-800 dark:text-amber-200 inline-flex items-center gap-2">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
          {incompleteCount} question{incompleteCount === 1 ? "" : "s"} need{incompleteCount === 1 ? "s" : ""} a prompt, options, or a correct answer before learners can attempt.
        </div>
      )}

      {orderedQuestions.length === 0 && !adding && (
        <div className="rounded-xl border border-dashed border-line py-10 px-4 text-center bg-surface">
          <div className="text-sm text-ink-2">No questions yet</div>
          <div className="mt-3">
            <Button onClick={() => setAdding(true)} icon={<PlusOutlined />}>Add your first question</Button>
          </div>
        </div>
      )}

      {orderedQuestions.length > 0 && (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={orderedQuestions.map((q) => q.id)} strategy={verticalListSortingStrategy}>
            <div className="space-y-2.5">
              {orderedQuestions.map((q, i) => (
                <SortableQuestion
                  key={q.id}
                  question={q}
                  index={i}
                  onChanged={onChanged}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      )}

      {adding ? (
        <div className="mt-3 rounded-xl border border-line/70 bg-surface p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="text-sm font-semibold text-ink tracking-tight">Pick a question type</div>
            <button onClick={() => setAdding(false)} className="text-sm text-ink-2 hover:text-ink">Cancel</button>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
            {(Object.keys(QTYPE_LABELS) as QuestionType[]).map((t) => (
              <button
                key={t}
                onClick={() => addQuestion(t)}
                className="group border border-line rounded-lg px-4 py-3 text-left hover:border-gray-900 hover:shadow-sm transition-all duration-150"
              >
                <div className="font-medium text-sm text-ink">{QTYPE_LABELS[t]}</div>
                <div className="text-xs text-ink-2 mt-0.5">{QTYPE_HINTS[t]}</div>
              </button>
            ))}
          </div>
        </div>
      ) : orderedQuestions.length > 0 ? (
        <div className="mt-3">
          <button
            onClick={() => setAdding(true)}
            className="w-full text-sm text-ink-2 hover:text-ink hover:bg-surface-2 transition-colors rounded-md px-3 py-2 inline-flex items-center justify-center gap-1.5 border border-dashed border-line"
          >
            <PlusOutlined className="text-xs" /> Add question
          </button>
        </div>
      ) : null}
    </section>
  );
}

/* ─── one question (sortable, inline-editable, auto-save) ──────────────── */

function SortableQuestion({
  question, index, onChanged,
}: { question: LmsQuizQuestion; index: number; onChanged: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: question.id });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : 1,
  };
  return (
    <div ref={setNodeRef} style={style}>
      <QuestionEditor
        question={question}
        index={index}
        onChanged={onChanged}
        dragHandle={
          <span
            {...attributes} {...listeners}
            className="cursor-grab active:cursor-grabbing text-ink-3 hover:text-ink-2 transition-colors p-1"
            aria-label="Drag to reorder"
          >
            <HolderOutlined />
          </span>
        }
      />
    </div>
  );
}

function QuestionEditor({
  question, index, onChanged, dragHandle,
}: {
  question: LmsQuizQuestion;
  index: number;
  onChanged: () => void;
  dragHandle: React.ReactNode;
}) {
  const { message } = App.useApp();
  const [draft, setDraft] = useState<LmsQuizQuestion>(question);
  const [savedState, setSavedState] = useState<"idle" | "saving" | "saved">("idle");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Sync if the question id changes (a different question replaces this slot).
  useEffect(() => {
    setDraft(question);
  }, [question.id]);

  function save(next: LmsQuizQuestion) {
    setSavedState("saving");
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(async () => {
      try {
        await lmsApi.updateQuestion(next.id, next);
        setSavedState("saved");
        onChanged();
        setTimeout(() => setSavedState("idle"), 1200);
      } catch (e) {
        message.error((e as Error).message);
        setSavedState("idle");
      }
    }, 600);
  }

  function patch(partial: Partial<LmsQuizQuestion>) {
    const next = { ...draft, ...partial } as LmsQuizQuestion;
    setDraft(next);
    save(next);
  }

  async function deleteSelf() {
    try {
      await lmsApi.deleteQuestion(question.id);
      onChanged();
    } catch (e) {
      message.error((e as Error).message);
    }
  }

  return (
    <div className="rounded-xl border border-line/70 bg-surface">
      {/* Header */}
      <div className="flex items-center gap-2 px-3 py-2 border-b border-line">
        {dragHandle}
        <span className="text-[11px] uppercase tracking-wider font-medium text-ink-3">
          Q{index + 1} <span className="text-ink-3">·</span> {QTYPE_LABELS[draft.type]}
        </span>
        {isIncomplete(draft) && (
          <span className="text-[11px] text-amber-600 dark:text-amber-400 inline-flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
            Incomplete
          </span>
        )}
        <span className="flex-1" />
        <SaveBadge state={savedState} />
        <Tooltip title="Delete question" mouseEnterDelay={0.4}>
          <Popconfirm title="Delete this question?" okText="Delete" okButtonProps={{ danger: true }} onConfirm={deleteSelf}>
            <button className="text-ink-3 hover:text-red-500 transition-colors p-1">
              <DeleteOutlined />
            </button>
          </Popconfirm>
        </Tooltip>
      </div>

      {/* Body */}
      <div className="p-4 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-[1fr_100px] gap-4">
          <Input.TextArea
            value={draft.prompt}
            onChange={(e) => patch({ prompt: e.target.value })}
            placeholder="Question prompt..."
            autoSize={{ minRows: 1, maxRows: 6 }}
            className="!text-sm"
          />
          <div>
            <label className="block text-[11px] uppercase tracking-wider font-medium text-ink-2 mb-1.5">Points</label>
            <InputNumber
              min={1} className="!w-full"
              value={draft.points}
              onChange={(v) => patch({ points: (v as number) || 1 })}
            />
          </div>
        </div>

        {(draft.type === "single_choice" || draft.type === "true_false") && (
          <ChoicesEditor
            kind="single"
            choices={draft.choices || []}
            disableAdd={draft.type === "true_false"}
            disableRemove={draft.type === "true_false"}
            onChange={(choices) => patch({ choices })}
          />
        )}
        {draft.type === "multi_choice" && (
          <ChoicesEditor
            kind="multi"
            choices={draft.choices || []}
            onChange={(choices) => patch({ choices })}
          />
        )}
        {draft.type === "short_answer" && (
          <ShortAnswers
            answers={draft.correct_answers || []}
            onChange={(arr) => patch({ correct_answers: arr })}
          />
        )}

        <div>
          <label className="block text-[11px] uppercase tracking-wider font-medium text-ink-2 mb-1.5">Explanation (optional)</label>
          <Input.TextArea
            value={draft.explanation || ""}
            onChange={(e) => patch({ explanation: e.target.value })}
            placeholder="Shown to learners with their results."
            autoSize={{ minRows: 1, maxRows: 4 }}
            className="!text-sm"
          />
        </div>
      </div>
    </div>
  );
}

/* ─── choices (single/multi) inline editor ─────────────────────────────── */

type Choice = { id: string; text: string; correct?: boolean };

function ChoicesEditor({
  kind, choices, onChange, disableAdd, disableRemove,
}: {
  kind: "single" | "multi";
  choices: Choice[];
  onChange: (choices: Choice[]) => void;
  disableAdd?: boolean;
  disableRemove?: boolean;
}) {
  function setCorrect(idx: number) {
    const next = choices.map((c, i) =>
      kind === "single" ? { ...c, correct: i === idx } : i === idx ? { ...c, correct: !c.correct } : c
    );
    onChange(next);
  }
  function setText(idx: number, text: string) {
    onChange(choices.map((c, i) => i === idx ? { ...c, text } : c));
  }
  function addChoice() {
    onChange([...choices, { id: newId(), text: "", correct: false }]);
  }
  function removeChoice(idx: number) {
    onChange(choices.filter((_, i) => i !== idx));
  }

  return (
    <div>
      <label className="block text-[11px] uppercase tracking-wider font-medium text-ink-2 mb-1.5">
        {kind === "single" ? "Options" : "Options (multiple correct allowed)"}
      </label>
      <div className="space-y-1.5">
        {choices.map((c, i) => {
          const correct = !!c.correct;
          return (
            <div
              key={c.id}
              className={`group flex items-center gap-2.5 px-3 py-2 rounded-lg border transition-colors ${
                correct ? "border-emerald-300 dark:border-emerald-700 bg-emerald-50/40 dark:bg-emerald-900/25" : "border-line hover:border-line"
              }`}
            >
              <button
                type="button"
                onClick={() => setCorrect(i)}
                className={`relative shrink-0 h-5 w-5 flex items-center justify-center transition-all ${
                  kind === "single" ? "rounded-full" : "rounded"
                } ${correct
                  ? (kind === "single" ? "border-2 border-emerald-500" : "bg-emerald-500 border-2 border-emerald-500")
                  : "border-2 border-line hover:border-line"}`}
                aria-label={correct ? "Correct" : "Mark as correct"}
              >
                {correct && kind === "single" && <span className="h-2 w-2 rounded-full bg-emerald-500" />}
                {correct && kind === "multi" && <CheckOutlined className="text-white text-[11px]" />}
              </button>
              <input
                value={c.text}
                onChange={(e) => setText(i, e.target.value)}
                placeholder={`Option ${i + 1}`}
                className="flex-1 bg-transparent border-0 outline-none text-sm text-ink placeholder:text-gray-400"
              />
              {!disableRemove && choices.length > 2 && (
                <button
                  onClick={() => removeChoice(i)}
                  className="text-ink-3 hover:text-red-500 transition-colors opacity-0 group-hover:opacity-100 p-1"
                  aria-label="Remove option"
                >
                  <DeleteOutlined className="text-xs" />
                </button>
              )}
            </div>
          );
        })}
      </div>
      {!disableAdd && (
        <button
          onClick={addChoice}
          className="mt-2 text-sm text-ink-2 hover:text-ink transition-colors inline-flex items-center gap-1.5"
        >
          <PlusOutlined className="text-xs" /> Add option
        </button>
      )}
    </div>
  );
}

/* ─── short-answer accepted answers ────────────────────────────────────── */

function ShortAnswers({
  answers, onChange,
}: { answers: string[]; onChange: (arr: string[]) => void }) {
  const [input, setInput] = useState("");
  function add() {
    const v = input.trim();
    if (!v || answers.includes(v)) { setInput(""); return; }
    onChange([...answers, v]);
    setInput("");
  }
  function remove(i: number) {
    onChange(answers.filter((_, idx) => idx !== i));
  }
  return (
    <div>
      <label className="block text-[11px] uppercase tracking-wider font-medium text-ink-2 mb-1.5">
        Accepted answers
      </label>
      <div className="flex flex-wrap gap-1.5 items-center min-h-[36px] px-3 py-2 rounded-lg border border-line">
        {answers.map((a, i) => (
          <span key={i} className="inline-flex items-center gap-1.5 pl-2.5 pr-1 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-900/25 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 text-xs">
            {a}
            <button onClick={() => remove(i)} className="hover:bg-emerald-100 dark:hover:bg-emerald-900/40 dark:hover:bg-emerald-900/40 rounded-full p-0.5 transition-colors">
              <DeleteOutlined className="text-[10px]" />
            </button>
          </span>
        ))}
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") { e.preventDefault(); add(); }
            else if (e.key === "Backspace" && !input && answers.length) { remove(answers.length - 1); }
          }}
          placeholder={answers.length ? "Add another..." : "Type and press Enter"}
          className="flex-1 min-w-[120px] bg-transparent border-0 outline-none text-sm placeholder:text-gray-400"
        />
      </div>
      <div className="text-[11px] text-ink-3 mt-1">Case-insensitive exact match.</div>
    </div>
  );
}

/* ─── tiny helper for inline create ────────────────────────────────────── */

export function useCreateQuiz() {
  const { message } = App.useApp();
  return async function createQuiz(title: string): Promise<LmsQuiz | null> {
    try {
      const q = await lmsApi.createQuiz({ title: title || "Untitled quiz" });
      return q;
    } catch (e) {
      message.error((e as Error).message);
      return null;
    }
  };
}
