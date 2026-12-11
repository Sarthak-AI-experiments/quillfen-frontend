"use client";

/** Interactive view of an assessment typed into a text lesson (lib/textQuiz):
 *  the learner picks an answer per question, submits once, and sees the score
 *  worked out from the lesson's own answer key. */
import { useEffect, useRef, useState } from "react";
import { App, Button } from "antd";
import { CheckCircleFilled, CheckOutlined, CloseOutlined, ReloadOutlined } from "@ant-design/icons";
import { gradeTextQuiz, type TextQuiz, type TextQuizResult } from "@/lib/textQuiz";

export default function TextQuizView({
  quiz, onSubmitted, onRetake,
}: {
  quiz: TextQuiz;
  onSubmitted: (result: TextQuizResult) => void;
  onRetake: () => void;
}) {
  const { modal } = App.useApp();
  const [chosen, setChosen] = useState<Record<string, string | undefined>>({});
  const [result, setResult] = useState<TextQuizResult | null>(null);
  const answeredCount = quiz.questions.filter((q) => chosen[q.id]).length;
  const topRef = useRef<HTMLDivElement>(null);
  // Submit sits below the last question; bring the score into view.
  useEffect(() => {
    if (result) topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [result]);

  function submit() {
    if (result) return;   // one submission per attempt
    const finish = () => {
      const r = gradeTextQuiz(quiz, chosen);
      setResult(r);
      onSubmitted(r);
    };
    const missing = quiz.questions.length - answeredCount;
    if (missing > 0) {
      modal.confirm({
        title: `${missing} question${missing === 1 ? "" : "s"} unanswered`,
        content: "Unanswered questions score no marks. Submit anyway?",
        okText: "Submit quiz",
        cancelText: "Keep answering",
        onOk: finish,
      });
    } else {
      finish();
    }
  }

  function retake() {
    setChosen({});
    setResult(null);
    onRetake();
  }

  const per = result ? new Map(result.perQuestion.map((p) => [p.id, p])) : null;

  return (
    <div ref={topRef} className="space-y-4 scroll-mt-20">
      {result && <ScoreCard result={result} onRetake={retake} />}

      {quiz.questions.map((q, i) => {
        const r = per?.get(q.id);
        return (
          <section key={q.id} className="rounded-xl border border-line/70 bg-surface px-6 py-5">
            <div className="flex items-start justify-between gap-3 mb-3">
              <div className="text-[11px] uppercase tracking-wider text-ink-3 font-medium">
                Question {i + 1} of {quiz.questions.length}
              </div>
              {r && q.answer && (
                <span className={`inline-flex items-center gap-1 text-xs font-medium ${
                  r.correct ? "text-emerald-600 dark:text-emerald-400"
                    : r.chosen ? "text-red-600 dark:text-red-400" : "text-amber-600 dark:text-amber-400"
                }`}>
                  {r.correct ? <><CheckOutlined /> Correct</> : r.chosen ? <><CloseOutlined /> Incorrect</> : "Not answered"}
                </span>
              )}
            </div>
            <div className="text-base font-medium text-ink mb-4 leading-relaxed">{q.prompt}</div>

            <div className="space-y-2" role="radiogroup" aria-label={`Question ${i + 1}`}>
              {q.options.map((o) => {
                const selected = chosen[q.id] === o.key;
                const isAnswer = !!result && q.answer === o.key;
                const wrongPick = !!result && selected && !isAnswer;
                return (
                  <label
                    key={o.key}
                    className={`flex items-center gap-3 px-4 py-3 rounded-lg border transition-all ${
                      result ? "cursor-default" : "cursor-pointer"
                    } ${
                      isAnswer ? "border-emerald-400 bg-emerald-50/50 dark:bg-emerald-900/25"
                        : wrongPick ? "border-red-400 bg-red-50/50 dark:bg-red-900/25"
                          : selected ? "border-blue-500 bg-blue-50/40 dark:bg-blue-900/25"
                            : "border-line hover:bg-surface-2"
                    }`}
                  >
                    <span className={`relative h-4 w-4 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                      selected ? (wrongPick ? "border-red-500" : isAnswer ? "border-emerald-500" : "border-blue-500") : "border-line"
                    }`}>
                      {selected && <span className={`h-2 w-2 rounded-full ${wrongPick ? "bg-red-500" : isAnswer ? "bg-emerald-500" : "bg-blue-500"}`} />}
                    </span>
                    <input
                      type="radio"
                      name={q.id}
                      checked={selected}
                      disabled={!!result}
                      onChange={() => setChosen((c) => ({ ...c, [q.id]: o.key }))}
                      className="sr-only"
                    />
                    <span className="text-xs font-semibold text-ink-3 w-4 shrink-0">{o.key}</span>
                    <span className="text-sm text-ink flex-1">{o.text}</span>
                    {isAnswer && <span className="text-xs text-emerald-600 dark:text-emerald-400 shrink-0">Correct answer</span>}
                    {wrongPick && <span className="text-xs text-red-600 dark:text-red-400 shrink-0">Your answer</span>}
                  </label>
                );
              })}
            </div>

            {r && !r.correct && q.answer && (
              <div className="mt-3 text-sm text-ink-2">
                Correct answer: <span className="text-ink font-medium">{q.answer}. {q.options.find((o) => o.key === q.answer)?.text}</span>
              </div>
            )}
            {r && q.explanation && (
              <div className="mt-2 text-sm text-ink-2 leading-relaxed">{q.explanation}</div>
            )}
            {!q.answer && result && (
              <div className="mt-3 text-xs text-ink-3">Not scored — this question has no answer in the lesson.</div>
            )}
          </section>
        );
      })}

      {!result && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-line/70 bg-surface px-6 py-4">
          <span className="text-sm text-ink-2 tabular-nums">
            {answeredCount} of {quiz.questions.length} answered
          </span>
          <Button type="primary" onClick={submit}>Submit Quiz</Button>
        </div>
      )}
    </div>
  );
}

function ScoreCard({ result, onRetake }: { result: TextQuizResult; onRetake: () => void }) {
  return (
    <div className="rounded-xl border border-line/70 bg-surface px-6 py-6">
      <div className="flex flex-wrap items-center gap-6">
        <div className="flex items-center gap-3">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-300">
            <CheckCircleFilled className="text-xl" />
          </div>
          <div>
            <div className="text-xs uppercase tracking-wider text-ink-3 font-medium">Your score</div>
            <div className="text-3xl font-bold tabular-nums tracking-tight text-ink">{result.pct}%</div>
          </div>
        </div>
        <div className="flex gap-5 text-sm tabular-nums">
          <Stat label="Correct" value={result.correct} tone="text-emerald-600 dark:text-emerald-400" />
          <Stat label="Incorrect" value={result.incorrect} tone="text-red-600 dark:text-red-400" />
          <Stat label="Unanswered" value={result.unanswered} tone="text-amber-600 dark:text-amber-400" />
          <Stat label="Questions" value={result.total} tone="text-ink" />
        </div>
        <div className="flex-1" />
        <Button icon={<ReloadOutlined />} onClick={onRetake}>Retake quiz</Button>
      </div>
      <p className="text-sm text-ink-2 mt-4">
        {result.correct} of {result.total} correct. Review the answers below, then continue to the next lesson.
      </p>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div>
      <div className={`text-xl font-semibold ${tone}`}>{value}</div>
      <div className="text-xs text-ink-3">{label}</div>
    </div>
  );
}
