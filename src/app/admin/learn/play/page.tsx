"use client";

/** Lesson player — production-grade.
 *  Linear: only the current lesson is playable; previous show as completed,
 *  later show as locked. Server enforces gating; UI mirrors it.
 *  Layout: sticky top bar + sidebar outline + content + sticky footer actions.
 */
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { App, Button } from "antd";
import {
  ArrowLeftOutlined, ArrowRightOutlined, CheckOutlined,
  PlayCircleOutlined, FileTextOutlined, FileOutlined, LinkOutlined,
  QuestionCircleOutlined, LockOutlined, CheckCircleFilled, ReloadOutlined,
  TrophyOutlined,
} from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { lmsApi } from "@/lib/lms";
import { useRequirePermission } from "@/lib/permissions";
import RichTextContent from "@/components/RichTextContent";
import TextQuizView from "@/components/lms/TextQuiz";
import DOMPurify from "dompurify";
import { htmlToQuizLines, parseTextQuiz, type TextQuiz } from "@/lib/textQuiz";
import { toRichHtml } from "@/lib/richtext";
import type {
  LmsLesson, LmsLessonProgress, LmsQuizQuestionLearner, LmsAttemptResult,
  LmsCourseDetail, LmsEnrollment,
} from "@/lib/types";
import { ProgressBar } from "@/components/ui";

/* ─── helpers ──────────────────────────────────────────────────────────── */

const TYPE_ICONS: Record<string, React.ReactNode> = {
  video: <PlayCircleOutlined />, document: <FileOutlined />,
  text: <FileTextOutlined />, link: <LinkOutlined />, quiz: <QuestionCircleOutlined />,
};

function fmtDuration(secs?: number | null): string | null {
  if (!secs) return null;
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  return `${m}m`;
}

function formatCountdown(ms: number): string {
  if (ms <= 0) return "0s";
  const total = Math.ceil(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m ${String(s).padStart(2, "0")}s`;
  if (m > 0) return `${m}m ${String(s).padStart(2, "0")}s`;
  return `${s}s`;
}

function hostOf(url: string | null | undefined): string {
  if (!url) return "";
  try { return new URL(url).host; } catch { return url; }
}

/* ─── outer page ───────────────────────────────────────────────────────── */

function PlayInner() {
  const searchParams = useSearchParams();
  const enrollmentId = searchParams.get("enrollmentId") || "";
  const lessonId = searchParams.get("lessonId") || "";
  const router = useRouter();
  const { message } = App.useApp();
  const qc = useQueryClient();

  const { data: meEnrollments } = useQuery({
    queryKey: ["my-enrollments"],
    queryFn: () => lmsApi.listEnrollments({ user_id: "me", limit: 200 }),
  });
  const enrollment = (meEnrollments || []).find((e) => e.id === enrollmentId) || null;

  const { data: course } = useQuery({
    queryKey: ["lms-course", enrollment?.course_id],
    queryFn: () => lmsApi.getCourse(enrollment!.course_id),
    enabled: !!enrollment?.course_id,
  });

  const { data: progressList, refetch: refetchProgress } = useQuery({
    queryKey: ["lms-progress", enrollmentId],
    queryFn: () => lmsApi.listProgress(enrollmentId),
    enabled: !!enrollmentId,
  });

  const flatLessons: LmsLesson[] = useMemo(() => {
    if (!course) return [];
    const out: LmsLesson[] = [];
    for (const m of course.modules) for (const l of m.lessons) out.push(l);
    return out;
  }, [course]);

  const progressByLesson = useMemo(() => {
    const m = new Map<string, LmsLessonProgress>();
    for (const p of progressList || []) m.set(p.lesson_id, p);
    return m;
  }, [progressList]);

  // The learner's frontier: the first lesson not yet completed. Everything up
  // to it is open (the server's gate is the same rule); only lessons after it
  // are locked — not "everything after the lesson on screen", which locked the
  // way forward whenever someone went back to review.
  const frontierIndex = useMemo(() => {
    const i = flatLessons.findIndex((l) => !progressByLesson.get(l.id)?.completed_at);
    return i === -1 ? flatLessons.length : i;
  }, [flatLessons, progressByLesson]);

  const currentLesson = flatLessons.find((l) => l.id === lessonId) || null;
  const currentIndex = flatLessons.findIndex((l) => l.id === lessonId);
  const prevLesson = currentIndex > 0 ? flatLessons[currentIndex - 1] : null;
  const nextLesson = currentIndex >= 0 && currentIndex < flatLessons.length - 1 ? flatLessons[currentIndex + 1] : null;

  // Open the lesson (creates progress + checks gating) on lesson change
  const [progress, setProgress] = useState<LmsLessonProgress | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  // Set once the learner chooses to revisit a finished course, so the wrap-up
  // screen steps aside and the lessons become browsable again.
  const [reviewing, setReviewing] = useState(false);
  // A text lesson that holds an assessment: "Mark complete" waits for a submit.
  const [textQuizPending, setTextQuizPending] = useState(false);
  useEffect(() => { setTextQuizPending(false); }, [lessonId]);

  useEffect(() => {
    setOpenError(null);
    setProgress(null);
    if (!enrollmentId || !lessonId) return;
    lmsApi.openLesson(enrollmentId, lessonId)
      .then((p) => setProgress(p))
      .catch((e: Error) => setOpenError(e.message));
  }, [enrollmentId, lessonId]);

  const navigate = useCallback((targetLessonId: string) => {
    router.push(`/admin/learn/play?enrollmentId=${enrollmentId}&lessonId=${targetLessonId}`);
  }, [router, enrollmentId]);

  const completedCount = useMemo(
    () => (progressList || []).filter((p) => !!p.completed_at).length,
    [progressList],
  );
  const totalCount = flatLessons.length;
  const progressPct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  async function markComplete() {
    try {
      await lmsApi.updateProgress(enrollmentId, lessonId, { mark_complete: true });
      qc.invalidateQueries({ queryKey: ["my-enrollments"] });
      refetchProgress();
      if (nextLesson) {
        navigate(nextLesson.id);
      } else {
        // Stay on this lesson so the "course complete" view can render via progress refresh.
        // The progress refetch above will mark this lesson completed.
      }
    } catch (e) {
      message.error((e as Error).message);
    }
  }

  // Keyboard shortcuts: ←/→ for prev/next (only when not in an input).
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.key === "ArrowLeft" && prevLesson) { e.preventDefault(); navigate(prevLesson.id); }
      else if (e.key === "ArrowRight" && nextLesson) { e.preventDefault(); navigate(nextLesson.id); }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate, prevLesson, nextLesson]);

  /* Loading + edge states */
  if (!enrollment || !course) {
    return <PlayerSkeleton />;
  }

  // Course completed. Show the wrap-up screen, but let the learner drop back
  // into the material — finishing a course shouldn't lock its lessons away.
  const allDone = totalCount > 0 && completedCount === totalCount;
  if (allDone && !reviewing && (!currentLesson || progressByLesson.get(currentLesson.id)?.completed_at)) {
    return (
      <CourseFinished
        courseTitle={course.title}
        completedAt={enrollment.completed_at || new Date().toISOString()}
        scorePct={enrollment.score_pct}
        onBack={() => router.push("/admin/learn")}
        onReview={() => setReviewing(true)}
      />
    );
  }

  if (!currentLesson) {
    return (
      <Shell topBar={<TopBar courseTitle={course.title} courseCode={course.code} progressPct={progressPct} completed={completedCount} total={totalCount} onBack={() => router.push(`/admin/learn/courses?id=${course.id}`)} />}>
        <EmptyPanel title="Lesson not found" subtitle="This lesson may have been removed from the course." />
      </Shell>
    );
  }

  const lessonProgress = progressByLesson.get(currentLesson.id) || progress;
  const isCompleted = !!lessonProgress?.completed_at;

  return (
    <Shell
      topBar={
        <TopBar
          courseTitle={course.title}
          courseCode={course.code}
          progressPct={progressPct}
          completed={completedCount}
          total={totalCount}
          onBack={() => router.push(`/admin/learn/courses?id=${course.id}`)}
        />
      }
      sidebar={
        <Sidebar
          modules={course.modules}
          currentLessonId={currentLesson.id}
          frontierIndex={frontierIndex}
          progressByLesson={progressByLesson}
          onSelect={(l) => {
            // Completed lessons and the next one to do are open; later ones wait.
            const idx = flatLessons.findIndex((x) => x.id === l.id);
            const isLocked = idx > frontierIndex && !progressByLesson.get(l.id)?.completed_at;
            if (isLocked) {
              message.info("Complete previous lessons to unlock this one.");
              return;
            }
            navigate(l.id);
          }}
        />
      }
      footer={
        <FooterBar
          onPrev={prevLesson ? () => navigate(prevLesson.id) : undefined}
          onNext={isCompleted && nextLesson ? () => navigate(nextLesson.id) : undefined}
          onComplete={
            !isCompleted && !textQuizPending && (currentLesson.type !== "quiz" || progress?.quiz_available === false)
              ? markComplete : undefined
          }
          isLast={!nextLesson}
          isCompleted={isCompleted}
        />
      }
    >
      <LessonHeader lesson={currentLesson} isCompleted={isCompleted} />
      {openError ? (
        <LockedPanel message={openError} />
      ) : !progress ? (
        <PlayerLoadingSkeleton />
      ) : (
        <LessonContent
          key={currentLesson.id}
          lesson={currentLesson}
          progress={progress}
          enrollmentId={enrollmentId}
          enrollment={enrollment}
          course={course}
          onProgress={(pos) => {
            setProgress((cur) => cur ? { ...cur, video_position_seconds: pos } : cur);
          }}
          onComplete={markComplete}
          onTextQuizPending={setTextQuizPending}
        />
      )}
    </Shell>
  );
}

export default function PlayPage() {
  useRequirePermission("lms", "view");
  return (
    <Suspense fallback={<PlayerSkeleton />}>
      <PlayInner />
    </Suspense>
  );
}

/* ─── Shell / chrome ───────────────────────────────────────────────────── */

function Shell({
  topBar, sidebar, footer, children,
}: { topBar: React.ReactNode; sidebar?: React.ReactNode; footer?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-surface text-ink flex flex-col">
      <div className="sticky top-0 z-20 bg-surface/85 backdrop-blur supports-[backdrop-filter]:bg-surface/70 border-b border-line">
        {topBar}
      </div>
      <div className="flex flex-1 min-h-0">
        {sidebar && (
          <aside className="hidden md:block w-[320px] shrink-0 border-r border-line bg-surface-2/40">
            <div className="sticky top-14 max-h-[calc(100vh-3.5rem)] overflow-y-auto">{sidebar}</div>
          </aside>
        )}
        <main className="flex-1 min-w-0 flex flex-col">
          <div className="flex-1 px-6 py-8 max-w-4xl mx-auto w-full">
            {children}
          </div>
          {footer && (
            <div className="sticky bottom-0 bg-surface border-t border-line">
              <div className="max-w-4xl mx-auto px-6">{footer}</div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

function TopBar({
  courseTitle, courseCode, progressPct, completed, total, onBack,
}: { courseTitle: string; courseCode: string; progressPct: number; completed: number; total: number; onBack: () => void }) {
  return (
    <div className="h-14 flex items-center px-6 gap-6">
      <button
        onClick={onBack}
        className="text-sm text-ink hover:text-ink transition-colors inline-flex items-center gap-1.5 min-w-0"
      >
        <ArrowLeftOutlined className="text-xs text-ink-3" />
        <span className="font-medium truncate max-w-[260px]">{courseTitle}</span>
        <span className="font-mono text-[11px] text-ink-3 hidden sm:inline">{courseCode}</span>
      </button>
      <div className="flex-1 flex items-center gap-3 min-w-0">
        <ProgressBar pct={progressPct} size="sm" tone="complete" className="flex-1" ariaLabel="Course progress" />
        <span className="text-xs text-ink-2 tabular-nums shrink-0">
          {completed} / {total} <span className="text-ink-3 mx-1">·</span> {progressPct}%
        </span>
      </div>
    </div>
  );
}

/* ─── Sidebar outline ──────────────────────────────────────────────────── */

type FlatStatus = "completed" | "current" | "available" | "locked";

function Sidebar({
  modules, currentLessonId, frontierIndex, progressByLesson, onSelect,
}: {
  modules: { id: string; title: string; lessons: LmsLesson[] }[];
  currentLessonId: string;
  frontierIndex: number;
  progressByLesson: Map<string, LmsLessonProgress>;
  onSelect: (l: LmsLesson) => void;
}) {
  // Build a flat index map so we can decide locked/current per lesson.
  const flat: { lesson: LmsLesson; idx: number }[] = [];
  for (const m of modules) for (const l of m.lessons) flat.push({ lesson: l, idx: flat.length });

  function statusFor(lesson: LmsLesson, idx: number): FlatStatus {
    if (progressByLesson.get(lesson.id)?.completed_at) return "completed";
    if (lesson.id === currentLessonId) return "current";
    if (idx > frontierIndex) return "locked";
    return "available";
  }

  return (
    <nav className="py-4 px-3">
      <div className="px-2 mb-3 text-[11px] uppercase tracking-wider font-medium text-ink-3">
        Course outline
      </div>
      <div className="space-y-5">
        {modules.map((m, mIdx) => {
          const moduleLessons = m.lessons;
          const completedInModule = moduleLessons.filter((l) => progressByLesson.get(l.id)?.completed_at).length;
          return (
            <div key={m.id}>
              <div className="px-2 flex items-center justify-between mb-1.5">
                <div className="text-[11px] uppercase tracking-wider font-semibold text-ink-2">
                  Module {mIdx + 1} <span className="text-ink-3">·</span> <span className="normal-case font-medium text-ink tracking-normal">{m.title}</span>
                </div>
                <span className="text-[11px] text-ink-3 tabular-nums">
                  {completedInModule}/{moduleLessons.length}
                </span>
              </div>
              <div className="space-y-0.5">
                {moduleLessons.map((l) => {
                  const flatIdx = flat.findIndex((f) => f.lesson.id === l.id);
                  const status = statusFor(l, flatIdx);
                  return (
                    <SidebarLesson
                      key={l.id}
                      lesson={l}
                      status={status}
                      onClick={() => onSelect(l)}
                    />
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </nav>
  );
}

function SidebarLesson({
  lesson, status, onClick,
}: { lesson: LmsLesson; status: FlatStatus; onClick: () => void }) {
  const dur = fmtDuration(lesson.duration_seconds);
  const isCurrent = status === "current";
  const isLocked = status === "locked";
  const isCompleted = status === "completed";

  return (
    <button
      onClick={onClick}
      disabled={isLocked}
      className={`relative w-full flex items-center gap-2.5 pl-3 pr-2 py-2 rounded-md text-left transition-colors group ${
        isCurrent
          ? "bg-blue-50/60 dark:bg-blue-900/25"
          : isLocked
            ? "opacity-60 cursor-not-allowed"
            : "hover:bg-surface"
      }`}
    >
      {isCurrent && <span className="absolute left-0 top-2 bottom-2 w-0.5 rounded-r bg-blue-500" />}
      <StatusIcon status={status} />
      <span className={`text-ink-3 text-sm shrink-0 ${isCurrent ? "text-blue-500" : ""}`}>
        {TYPE_ICONS[lesson.type]}
      </span>
      <span className={`flex-1 text-sm truncate ${
        isCurrent ? "text-blue-700 dark:text-blue-400 font-medium" :
        isCompleted ? "text-ink-2" :
        isLocked ? "text-ink-3" :
        "text-ink"
      }`}>
        {lesson.title}
      </span>
      {dur && <span className="text-[11px] text-ink-3 tabular-nums shrink-0">{dur}</span>}
    </button>
  );
}

function StatusIcon({ status }: { status: FlatStatus }) {
  if (status === "completed") {
    return <CheckCircleFilled className="text-emerald-500 text-base shrink-0" />;
  }
  if (status === "current") {
    return (
      <span className="relative flex shrink-0 h-4 w-4 items-center justify-center">
        <span className="absolute inset-0 rounded-full bg-blue-500/20 animate-pulse" />
        <span className="relative h-2 w-2 rounded-full bg-blue-500" />
      </span>
    );
  }
  if (status === "locked") {
    return <LockOutlined className="text-ink-3 text-sm shrink-0" />;
  }
  return <span className="h-3.5 w-3.5 rounded-full border-2 border-line shrink-0" />;
}

/* ─── Lesson header + content ──────────────────────────────────────────── */

function LessonHeader({ lesson, isCompleted }: { lesson: LmsLesson; isCompleted: boolean }) {
  const dur = fmtDuration(lesson.duration_seconds);
  return (
    <header className="mb-6">
      <div className="flex items-center gap-2 text-xs mb-2">
        <span className="inline-flex items-center gap-1.5 text-ink-2">
          <span className="text-ink-3">{TYPE_ICONS[lesson.type]}</span>
          {lesson.type.charAt(0).toUpperCase() + lesson.type.slice(1)}
        </span>
        {dur && (
          <>
            <span className="text-ink-3">·</span>
            <span className="text-ink-2 tabular-nums">{dur}</span>
          </>
        )}
        {isCompleted && (
          <>
            <span className="text-ink-3">·</span>
            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
              <CheckCircleFilled className="text-xs" /> Completed
            </span>
          </>
        )}
      </div>
      <h1 className="text-2xl font-semibold tracking-tight leading-tight">{lesson.title}</h1>
    </header>
  );
}

function LessonContent({
  lesson, progress, enrollmentId, enrollment, course, onProgress, onComplete, onTextQuizPending,
}: {
  lesson: LmsLesson;
  progress: LmsLessonProgress;
  enrollmentId: string;
  enrollment: LmsEnrollment;
  course: LmsCourseDetail;
  onProgress: (seconds: number) => void;
  onComplete: () => void;
  onTextQuizPending: (pending: boolean) => void;
}) {
  const [assetUrl, setAssetUrl] = useState<string | null>(null);
  const [assetError, setAssetError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);

  // Fetch a presigned URL for video / document lessons that have an S3 key.
  useEffect(() => {
    setAssetUrl(null);
    setAssetError(null);
    const needsPresign =
      (lesson.type === "video" && lesson.video_s3_key && !lesson.external_url) ||
      (lesson.type === "document" && lesson.document_s3_key && !lesson.external_url);
    if (!needsPresign) {
      setAssetUrl(lesson.external_url || null);
      return;
    }
    lmsApi.lessonAssetUrl(lesson.id)
      .then((r) => setAssetUrl(r.url))
      .catch((e: Error) => setAssetError(e.message));
  }, [lesson.id, lesson.type, lesson.video_s3_key, lesson.document_s3_key, lesson.external_url, retryNonce]);

  if (lesson.type === "video") {
    if (assetError) return <ErrorPanel message={assetError} onRetry={() => setRetryNonce((n) => n + 1)} />;
    if (!assetUrl) return <PlayerLoadingSkeleton />;
    return (
      <VideoPlayer
        url={assetUrl}
        startAt={progress.video_position_seconds || 0}
        enrollmentId={enrollmentId}
        lessonId={lesson.id}
        onProgress={onProgress}
        onComplete={onComplete}
      />
    );
  }

  if (lesson.type === "document") {
    if (assetError) return <ErrorPanel message={assetError} onRetry={() => setRetryNonce((n) => n + 1)} />;
    if (!assetUrl) return <PlayerLoadingSkeleton />;
    return (
      <div className="rounded-xl border border-line/70 overflow-hidden bg-gray-900">
        <iframe src={assetUrl} className="w-full h-[72vh] bg-surface" title={lesson.title} />
      </div>
    );
  }

  if (lesson.type === "text") {
    return (
      <TextLesson
        body={lesson.body || ""}
        alreadyCompleted={!!progress.completed_at}
        onQuizPending={onTextQuizPending}
      />
    );
  }

  if (lesson.type === "link") {
    return <LinkLesson url={lesson.external_url || ""} />;
  }

  if (lesson.type === "quiz" && progress.quiz_available === false) {
    // The quiz was removed or has no questions — nothing to pass, so the
    // footer's "Mark complete" moves the learner on.
    return <EmptyPanel title="No questions in this assessment" subtitle="Mark it complete to continue." />;
  }

  if (lesson.type === "quiz") {
    return (
      <QuizRunner
        enrollmentId={enrollmentId}
        lessonId={lesson.id}
        quizId={lesson.quiz_id || ""}
        // This quiz's own attempts — limits and cooldown apply per quiz.
        attemptsUsed={progress.quiz_attempts_used ?? 0}
        maxAttempts={course.max_attempts}
        cooldownHours={course.cooldown_hours}
        nextAttemptAt={progress.quiz_next_attempt_at || null}
        onPassed={onComplete}
      />
    );
  }

  return <EmptyPanel title="Unsupported lesson type" />;
}

/* ─── Video player ─────────────────────────────────────────────────────── */

function VideoPlayer({
  url, startAt, enrollmentId, lessonId, onProgress, onComplete,
}: {
  url: string; startAt: number; enrollmentId: string; lessonId: string;
  onProgress: (seconds: number) => void; onComplete: () => void;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);
  const lastSavedRef = useRef<number>(startAt);
  const SAVE_EVERY = 5; // seconds

  // Restore position once metadata loads.
  function onLoadedMetadata() {
    const el = ref.current;
    if (el && startAt > 0 && Math.abs(el.currentTime - startAt) > 1) {
      el.currentTime = startAt;
    }
  }

  // Throttled progress save: only persist when we've advanced ≥ SAVE_EVERY since last save.
  function onTimeUpdate() {
    const el = ref.current;
    if (!el) return;
    const pos = Math.floor(el.currentTime);
    if (pos > lastSavedRef.current + SAVE_EVERY) {
      lastSavedRef.current = pos;
      onProgress(pos);
      lmsApi.updateProgress(enrollmentId, lessonId, { video_position_seconds: pos }).catch(() => {});
    }
  }

  // Save on pause + on unmount.
  function onPause() {
    const el = ref.current;
    if (!el) return;
    const pos = Math.floor(el.currentTime);
    if (pos > 0 && pos !== lastSavedRef.current) {
      lastSavedRef.current = pos;
      lmsApi.updateProgress(enrollmentId, lessonId, { video_position_seconds: pos }).catch(() => {});
    }
  }

  useEffect(() => {
    return () => {
      const el = ref.current;
      if (!el) return;
      const pos = Math.floor(el.currentTime);
      if (pos > 0 && pos !== lastSavedRef.current) {
        lmsApi.updateProgress(enrollmentId, lessonId, { video_position_seconds: pos }).catch(() => {});
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enrollmentId, lessonId]);

  return (
    <div className="rounded-xl overflow-hidden border border-line/70 bg-black">
      <video
        ref={ref}
        src={url}
        controls
        playsInline
        className="w-full aspect-video bg-black"
        onLoadedMetadata={onLoadedMetadata}
        onTimeUpdate={onTimeUpdate}
        onPause={onPause}
        onEnded={onComplete}
      />
    </div>
  );
}

/* ─── Text lesson ──────────────────────────────────────────────────────── */

function TextLesson({
  body, alreadyCompleted, onQuizPending,
}: { body: string; alreadyCompleted: boolean; onQuizPending: (pending: boolean) => void }) {
  // An assessment typed into the lesson (numbered questions, options, answer
  // key) becomes an interactive quiz; anything else renders as before.
  const [quiz, setQuiz] = useState<TextQuiz | null | undefined>(undefined);
  useEffect(() => {
    const q = parseTextQuiz(htmlToQuizLines(DOMPurify.sanitize(toRichHtml(body))));
    setQuiz(q);
    onQuizPending(!!q && !alreadyCompleted);
  }, [body]); // eslint-disable-line react-hooks/exhaustive-deps

  if (quiz) {
    return (
      <div className="space-y-4">
        {quiz.intro.length > 0 && (
          <article className="rounded-xl border border-line/70 bg-surface px-8 py-6 space-y-2">
            {quiz.intro.map((t, i) => <p key={i} className="text-sm text-ink-2 leading-relaxed">{t}</p>)}
          </article>
        )}
        <TextQuizView
          quiz={quiz}
          onSubmitted={() => onQuizPending(false)}
          onRetake={() => onQuizPending(!alreadyCompleted)}
        />
      </div>
    );
  }

  // Rich text authored in the course builder, stored as HTML and rendered
  // sanitized. Legacy plain-text bodies are handled inside RichTextContent.
  return (
    <article className="rounded-xl border border-line/70 bg-surface px-8 py-7">
      <RichTextContent html={body} />
    </article>
  );
}

/* ─── Link lesson ──────────────────────────────────────────────────────── */

function LinkLesson({ url }: { url: string }) {
  return (
    <div className="rounded-xl border border-line/70 bg-surface px-8 py-12 text-center">
      <div className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-surface-2 text-ink-2 mb-4">
        <LinkOutlined className="text-xl" />
      </div>
      <h3 className="text-base font-semibold text-ink tracking-tight">External resource</h3>
      <p className="text-sm text-ink-2 mt-1.5">
        Opens <span className="font-mono text-ink">{hostOf(url) || "—"}</span> in a new tab. Come back here and click <em>Mark complete</em>.
      </p>
      <div className="mt-5">
        <Button type="primary" href={url || "#"} target="_blank" rel="noreferrer" icon={<LinkOutlined />}>
          Open link
        </Button>
      </div>
    </div>
  );
}

/* ─── Quiz runner: pre-attempt → one-question-at-a-time → results ──────── */

type QAnswers = Record<string, unknown>;

function QuizRunner({
  enrollmentId, lessonId, quizId, attemptsUsed: initialUsed, maxAttempts, cooldownHours, nextAttemptAt, onPassed,
}: {
  enrollmentId: string; lessonId: string; quizId: string;
  attemptsUsed: number; maxAttempts: number; cooldownHours: number;
  nextAttemptAt: string | null;
  onPassed: () => void;
}) {
  const { message } = App.useApp();
  const [questions, setQuestions] = useState<LmsQuizQuestionLearner[] | null>(null);
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [answers, setAnswers] = useState<QAnswers>({});
  const [step, setStep] = useState(0);
  const [result, setResult] = useState<LmsAttemptResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  // Seeded from the server when the lesson opens; kept current locally after
  // each start / failed submit so the screen never shows a stale allowance.
  const [attemptsUsed, setAttemptsUsed] = useState(initialUsed);
  const [nextAllowedAt, setNextAllowedAt] = useState(() => (nextAttemptAt ? new Date(nextAttemptAt).getTime() : 0));

  const attemptsLeft = Math.max(0, maxAttempts - attemptsUsed);
  const cooldownActive = nextAllowedAt > now;
  const exhausted = attemptsLeft <= 0;
  const locked = !questions && (cooldownActive || exhausted);

  // Tick every second only while a cooldown countdown is visible.
  useEffect(() => {
    if (!cooldownActive) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [cooldownActive]);

  // Warn before unload while attempt in progress + unsubmitted.
  useEffect(() => {
    if (!attemptId || result) return;
    function onBefore(e: BeforeUnloadEvent) { e.preventDefault(); e.returnValue = ""; }
    window.addEventListener("beforeunload", onBefore);
    return () => window.removeEventListener("beforeunload", onBefore);
  }, [attemptId, result]);

  async function start() {
    setLoading(true);
    try {
      const r = await lmsApi.startAttempt({ enrollment_id: enrollmentId, lesson_id: lessonId, quiz_id: quizId });
      setQuestions(r.questions);
      setAttemptId(r.attempt_id);
      setAttemptsUsed((n) => n + 1);
      setAnswers({});
      setStep(0);
      setResult(null);
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function submit() {
    if (!attemptId) return;
    setSubmitting(true);
    try {
      const r = await lmsApi.submitAttempt(attemptId, answers);
      setResult(r);
      if (r.passed) onPassed();
      else if (cooldownHours > 0) setNextAllowedAt(Date.now() + cooldownHours * 3600_000);
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  function retry() {
    setQuestions(null);
    setAttemptId(null);
    setAnswers({});
    setResult(null);
    setStep(0);
  }

  /* Pre-attempt screen */
  if (!questions) {
    const remainingMs = Math.max(0, nextAllowedAt - now);
    return (
      <div className="rounded-xl border border-line/70 bg-surface px-8 py-10 text-center">
        <div className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-surface-2 text-ink-2 mb-4">
          <QuestionCircleOutlined className="text-xl" />
        </div>
        <h3 className="text-base font-semibold text-ink tracking-tight">
          {exhausted ? "No attempts remaining" : cooldownActive ? "Next attempt available soon" : "Ready when you are"}
        </h3>
        <p className="text-sm text-ink-2 mt-1.5 max-w-md mx-auto">
          {exhausted
            ? `You've used all ${maxAttempts} attempt${maxAttempts === 1 ? "" : "s"} for this quiz.`
            : cooldownActive
              ? <>Next attempt in <span className="font-mono tabular-nums text-ink">{formatCountdown(remainingMs)}</span>. Attempts left: {attemptsLeft} of {maxAttempts}.</>
              : <>Once you start, the timer (if any) begins. You can navigate between questions before submitting.{maxAttempts > 1 ? ` Attempts left: ${attemptsLeft} of ${maxAttempts}.` : ""}</>}
        </p>
        <div className="mt-5">
          <Button type="primary" loading={loading} disabled={locked} onClick={start}>Start attempt</Button>
        </div>
      </div>
    );
  }

  /* Result screen */
  if (result) {
    return <QuizResult result={result} onRetry={retry} />;
  }

  /* In-attempt: one question at a time */
  const q = questions[step];
  const total = questions.length;
  const answered = (id: string) => {
    const a = answers[id];
    if (Array.isArray(a)) return a.length > 0;
    return a !== undefined && a !== null && a !== "";
  };
  const allAnswered = questions.every((qq) => answered(qq.id));

  return (
    <div className="space-y-4">
      {/* Question dots */}
      <div className="flex items-center justify-between gap-3">
        <div className="text-xs text-ink-2 tabular-nums">Question {step + 1} of {total}</div>
        <div className="flex items-center gap-1.5">
          {questions.map((qq, i) => (
            <button
              key={qq.id}
              onClick={() => setStep(i)}
              className={`h-1.5 rounded-full transition-all ${
                i === step ? "w-6 bg-blue-500"
                  : answered(qq.id) ? "w-1.5 bg-emerald-500"
                    : "w-1.5 bg-surface-2 hover:bg-gray-300"
              }`}
              aria-label={`Question ${i + 1}`}
            />
          ))}
        </div>
      </div>

      <div className="rounded-xl border border-line/70 bg-surface px-8 py-7 min-h-[280px]">
        <div className="text-[11px] uppercase tracking-wider text-ink-3 font-medium mb-2">
          {q.type === "single_choice" ? "Choose one"
            : q.type === "multi_choice" ? "Choose all that apply"
              : q.type === "true_false" ? "True or false"
                : "Short answer"}
        </div>
        <div className="text-base font-medium text-ink mb-5 leading-relaxed">{q.prompt}</div>

        <QuestionInput
          question={q}
          value={answers[q.id]}
          onChange={(v) => setAnswers({ ...answers, [q.id]: v })}
        />
      </div>

      {/* Navigation */}
      <div className="flex items-center justify-between">
        <Button
          icon={<ArrowLeftOutlined />}
          disabled={step === 0}
          onClick={() => setStep((s) => Math.max(0, s - 1))}
        >
          Previous
        </Button>
        {step < total - 1 ? (
          <Button
            type="primary"
            onClick={() => setStep((s) => Math.min(total - 1, s + 1))}
          >
            Next <ArrowRightOutlined />
          </Button>
        ) : (
          <Button
            type="primary"
            loading={submitting}
            disabled={!allAnswered}
            onClick={submit}
          >
            Submit attempt
          </Button>
        )}
      </div>
    </div>
  );
}

function QuestionInput({
  question, value, onChange,
}: {
  question: LmsQuizQuestionLearner;
  value: unknown;
  onChange: (v: unknown) => void;
}) {
  if (question.type === "single_choice" || question.type === "true_false") {
    return (
      <div className="space-y-2">
        {(question.choices || []).map((c) => {
          const selected = value === c.id;
          return (
            <label
              key={c.id}
              className={`flex items-center gap-3 px-4 py-3 rounded-lg border cursor-pointer transition-all ${
                selected
                  ? "border-blue-500 bg-blue-50/40 dark:bg-blue-900/25"
                  : "border-line hover:border-line hover:bg-surface-2"
              }`}
            >
              <span className={`relative h-4 w-4 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                selected ? "border-blue-500" : "border-line"
              }`}>
                {selected && <span className="h-2 w-2 rounded-full bg-blue-500" />}
              </span>
              <input
                type="radio"
                name={question.id}
                checked={selected}
                onChange={() => onChange(c.id)}
                className="sr-only"
              />
              <span className="text-sm text-ink">{c.text}</span>
            </label>
          );
        })}
      </div>
    );
  }

  if (question.type === "multi_choice") {
    const arr = Array.isArray(value) ? (value as string[]) : [];
    return (
      <div className="space-y-2">
        {(question.choices || []).map((c) => {
          const selected = arr.includes(c.id);
          return (
            <label
              key={c.id}
              className={`flex items-center gap-3 px-4 py-3 rounded-lg border cursor-pointer transition-all ${
                selected
                  ? "border-blue-500 bg-blue-50/40 dark:bg-blue-900/25"
                  : "border-line hover:border-line hover:bg-surface-2"
              }`}
            >
              <span className={`relative h-4 w-4 rounded border-2 flex items-center justify-center shrink-0 transition-colors ${
                selected ? "border-blue-500 bg-blue-500" : "border-line"
              }`}>
                {selected && <CheckOutlined className="text-white text-[10px]" />}
              </span>
              <input
                type="checkbox"
                checked={selected}
                onChange={(e) => {
                  const next = e.target.checked ? [...arr, c.id] : arr.filter((x) => x !== c.id);
                  onChange(next);
                }}
                className="sr-only"
              />
              <span className="text-sm text-ink">{c.text}</span>
            </label>
          );
        })}
      </div>
    );
  }

  // short_answer
  return (
    <input
      type="text"
      value={(value as string) || ""}
      onChange={(e) => onChange(e.target.value)}
      placeholder="Type your answer..."
      className="w-full border border-line rounded-lg px-4 py-3 text-sm focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-800 dark:focus:ring-blue-800 transition-colors"
    />
  );
}

function QuizResult({
  result, onRetry,
}: { result: LmsAttemptResult; onRetry: () => void }) {
  const passed = result.passed;
  return (
    <div className="space-y-4">
      <div className={`rounded-xl border px-8 py-8 text-center ${
        passed ? "bg-emerald-50/40 dark:bg-emerald-900/25 border-emerald-200 dark:border-emerald-800" : "bg-red-50/40 dark:bg-red-900/25 border-red-200 dark:border-red-800"
      }`}>
        <div className={`inline-flex h-14 w-14 items-center justify-center rounded-full ${
          passed ? "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400" : "bg-red-100 dark:bg-red-900/40 text-red-600 dark:text-red-400"
        }`}>
          {passed ? <CheckCircleFilled className="text-2xl" /> : <ReloadOutlined className="text-2xl" />}
        </div>
        <h3 className="mt-4 text-lg font-semibold tracking-tight text-ink">
          {passed ? "You passed" : "Not quite"}
        </h3>
        <div className="mt-1 text-4xl font-bold tabular-nums tracking-tight text-ink">
          {result.score_pct}%
        </div>
        <p className="text-sm text-ink-2 mt-1">
          {passed ? "Great work — moving to the next lesson." : "Review your answers below and try again."}
        </p>
        {!passed && (
          <div className="mt-5">
            <Button type="primary" icon={<ReloadOutlined />} onClick={onRetry}>Try again</Button>
          </div>
        )}
      </div>

      {result.per_question.length > 0 && (
        <div className="rounded-xl border border-line/70 bg-surface">
          <div className="px-5 py-3 border-b border-line text-sm font-semibold text-ink tracking-tight">
            Review
          </div>
          <ul className="divide-y divide-line">
            {result.per_question.map((p, i) => (
              <li key={p.question_id} className="px-5 py-4">
                <div className="flex items-start gap-3">
                  <span className={`mt-0.5 inline-flex h-5 w-5 items-center justify-center rounded-full shrink-0 ${
                    p.correct ? "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400" : "bg-red-100 dark:bg-red-900/40 text-red-600 dark:text-red-400"
                  }`}>
                    {p.correct ? <CheckOutlined className="text-[11px]" /> : "✕"}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs uppercase tracking-wider text-ink-3 font-medium">
                      Question {i + 1} <span className="text-ink-3">·</span> {p.points} pt
                    </div>
                    {p.explanation && (
                      <div className="text-sm text-ink mt-1.5 leading-relaxed">{p.explanation}</div>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/* ─── Footer / nav bar ─────────────────────────────────────────────────── */

function FooterBar({
  onPrev, onNext, onComplete, isLast, isCompleted,
}: {
  onPrev?: () => void;
  onNext?: () => void;
  onComplete?: () => void;
  isLast: boolean;
  isCompleted: boolean;
}) {
  return (
    <div className="h-16 flex items-center justify-between gap-3">
      <Button
        icon={<ArrowLeftOutlined />}
        disabled={!onPrev}
        onClick={onPrev}
        type="text"
        className="!text-ink"
      >
        Previous
      </Button>
      <div>
        {onComplete && (
          <Button type="primary" icon={<CheckOutlined />} onClick={onComplete}>
            {isLast ? "Mark complete & finish" : "Mark complete & continue"}
          </Button>
        )}
        {!onComplete && onNext && (
          <Button type="primary" onClick={onNext}>
            Continue <ArrowRightOutlined />
          </Button>
        )}
        {!onComplete && !onNext && isCompleted && isLast && (
          <span className="text-sm text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1.5">
            <CheckCircleFilled /> Course complete
          </span>
        )}
      </div>
    </div>
  );
}

/* ─── States: locked / error / empty / skeleton / finished ─────────────── */

function LockedPanel({ message }: { message: string }) {
  return (
    <div className="rounded-xl border border-line/70 bg-surface px-8 py-12 text-center">
      <div className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-surface-2 text-ink-2 mb-4">
        <LockOutlined className="text-xl" />
      </div>
      <h3 className="text-base font-semibold text-ink tracking-tight">This lesson is locked</h3>
      <p className="text-sm text-ink-2 mt-1.5 max-w-md mx-auto">{message}</p>
    </div>
  );
}

function ErrorPanel({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="rounded-xl border border-line/70 bg-surface px-8 py-10 text-center">
      <div className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-red-50 dark:bg-red-900/25 text-red-500 mb-4">
        ⚠
      </div>
      <h3 className="text-base font-semibold text-ink tracking-tight">Couldn't load this lesson</h3>
      <p className="text-sm text-ink-2 mt-1.5 max-w-md mx-auto break-words">{message}</p>
      <div className="mt-5">
        <Button icon={<ReloadOutlined />} onClick={onRetry}>Retry</Button>
      </div>
    </div>
  );
}

function EmptyPanel({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="rounded-xl border border-line/70 bg-surface px-8 py-12 text-center">
      <h3 className="text-base font-semibold text-ink tracking-tight">{title}</h3>
      {subtitle && <p className="text-sm text-ink-2 mt-1.5 max-w-md mx-auto">{subtitle}</p>}
    </div>
  );
}

function PlayerLoadingSkeleton() {
  return (
    <div className="rounded-xl border border-line/70 bg-surface-2 aspect-video animate-pulse" />
  );
}

function PlayerSkeleton() {
  return (
    <div className="min-h-screen bg-surface">
      <div className="h-14 border-b border-line flex items-center px-6 gap-6">
        <div className="h-4 w-40 bg-surface-2 rounded animate-pulse" />
        <div className="flex-1 h-1 bg-surface-2 rounded-full" />
        <div className="h-3 w-16 bg-surface-2 rounded animate-pulse" />
      </div>
      <div className="flex">
        <div className="hidden md:block w-[320px] border-r border-line p-4 space-y-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="space-y-2">
              <div className="h-3 w-32 bg-surface-2 rounded animate-pulse" />
              <div className="h-8 bg-surface-2 rounded animate-pulse" />
              <div className="h-8 bg-surface-2 rounded animate-pulse" />
            </div>
          ))}
        </div>
        <div className="flex-1 px-6 py-8 max-w-4xl mx-auto w-full">
          <div className="h-3 w-32 bg-surface-2 rounded animate-pulse mb-3" />
          <div className="h-7 w-2/3 bg-surface-2 rounded animate-pulse mb-6" />
          <div className="rounded-xl border border-line/70 bg-surface-2 aspect-video animate-pulse" />
        </div>
      </div>
    </div>
  );
}

function CourseFinished({
  courseTitle, completedAt, scorePct, onBack, onReview,
}: {
  courseTitle: string; completedAt: string; scorePct?: number | null;
  onBack: () => void; onReview: () => void;
}) {
  return (
    <div className="min-h-screen bg-surface flex items-center justify-center px-6">
      <div className="max-w-md w-full text-center">
        <div className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-emerald-50 dark:bg-emerald-900/25 text-emerald-600 dark:text-emerald-400 mb-6">
          <TrophyOutlined className="text-3xl" />
        </div>
        <div className="text-[11px] uppercase tracking-wider text-emerald-600 dark:text-emerald-400 font-semibold mb-2">
          Course complete
        </div>
        <h1 className="text-3xl font-semibold tracking-tight text-ink leading-tight">
          {courseTitle}
        </h1>
        <p className="text-sm text-ink-2 mt-3">
          Finished on {new Date(completedAt).toLocaleDateString(undefined, { dateStyle: "long" })}
        </p>
        {typeof scorePct === "number" && (
          <div className="mt-6 inline-flex items-center gap-3 px-5 py-3 rounded-full bg-surface-2 border border-line/70">
            <span className="text-xs uppercase tracking-wider text-ink-2 font-medium">Final score</span>
            <span className="text-2xl font-bold tabular-nums tracking-tight text-ink">{scorePct}%</span>
          </div>
        )}
        <div className="mt-8 flex items-center justify-center gap-3">
          <Button type="primary" size="large" onClick={onBack}>Back to my courses</Button>
          <Button size="large" icon={<ReloadOutlined />} onClick={onReview}>
            Review lessons
          </Button>
        </div>
        <p className="text-xs text-ink-3 mt-4">
          All lessons stay open — revisit any of them any time.
        </p>
      </div>
    </div>
  );
}
