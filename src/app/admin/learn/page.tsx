"use client";

/** Learner home: catalogue + my learning. */
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Card, Button, Tag, App, Empty, Tabs, Input, Progress, Tooltip } from "antd";
import {
  PlayCircleOutlined, BookOutlined, TrophyOutlined, CheckCircleFilled,
  ClockCircleOutlined, RightOutlined,
} from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { lmsApi } from "@/lib/lms";
import { useRequirePermission, usePermissions } from "@/lib/permissions";
import { QuizzesManager } from "@/components/lms/QuizzesManager";
import type { LmsCourse, LmsEnrollment, LmsCertificate, LmsCategory } from "@/lib/types";
import { ProgressBar, StatusChip, PageHeader, PAGE_SHELL, HUB_TABS } from "@/components/ui";

function gradientFor(seed: string) {
  const palettes = [
    "from-indigo-500 to-violet-600",
    "from-emerald-500 to-teal-600",
    "from-amber-500 to-orange-600",
    "from-rose-500 to-pink-600",
    "from-sky-500 to-cyan-600",
    "from-fuchsia-500 to-purple-600",
  ];
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return palettes[Math.abs(h) % palettes.length];
}

const ENROLL_COLORS: Record<string, string> = {
  not_started: "default", in_progress: "blue", completed: "green", failed: "red",
};

export default function LearnPage() {
  useRequirePermission("lms", "view");
  const { can } = usePermissions();
  const canManageQuizzes = can("lms", "view", "team");
  const router = useRouter();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState<string | undefined>();

  const { data: courses } = useQuery({
    queryKey: ["lms-published"],
    queryFn: () => lmsApi.listCourses({ visibility: "published" }),
  });
  const { data: enrollments } = useQuery({
    queryKey: ["my-enrollments"],
    queryFn: () => lmsApi.listEnrollments({ user_id: "me", limit: 200 }),
  });
  const { data: certs } = useQuery({
    queryKey: ["my-certs"],
    queryFn: () => lmsApi.myCertificates(),
  });
  const { data: categories } = useQuery({
    queryKey: ["lms-categories"],
    queryFn: () => lmsApi.listCategories(),
    staleTime: 5 * 60_000,
  });

  const enrolledIds = new Set((enrollments || []).map((e) => e.course_id));
  const filteredCourses = useMemo(() => {
    let list = courses || [];
    if (categoryId) list = list.filter((c) => c.category_id === categoryId);
    if (search) {
      const s = search.toLowerCase();
      list = list.filter((c) => c.title.toLowerCase().includes(s) || (c.description || "").toLowerCase().includes(s));
    }
    return list;
  }, [courses, categoryId, search]);

  function openCourse(courseId: string) {
    router.push(`/admin/learn/courses?id=${courseId}`);
  }

  async function enroll(courseId: string) {
    try {
      await lmsApi.selfEnroll(courseId);
      message.success("Enrolled");
      qc.invalidateQueries({ queryKey: ["my-enrollments"] });
      // Auto-jump to the course landing — feels like a real LMS now.
      openCourse(courseId);
    } catch (e) {
      message.error((e as Error).message);
    }
  }

  return (
    <div>
      <PageHeader title="Learning" subtitle="Browse courses, track your progress, view certificates." />
      <div className={PAGE_SHELL}>
      <Tabs className={HUB_TABS} defaultActiveKey="my" items={[
        {
          key: "my", label: <><BookOutlined /> My Learning ({(enrollments || []).length})</>,
          children: (
            <MyLearning
              enrollments={enrollments || []}
              courses={courses || []}
              onOpenCourse={openCourse}
              onContinue={(eid, lid) => router.push(`/admin/learn/play?enrollmentId=${eid}&lessonId=${lid}`)}
            />
          ),
        },
        {
          key: "browse", label: "Catalogue",
          children: (
            <>
              <div className="flex gap-2 mb-3 flex-wrap">
                <Input.Search style={{ maxWidth: 300 }} placeholder="Search courses" allowClear value={search} onChange={(e) => setSearch(e.target.value)} />
                <CategoryFilter categories={categories || []} value={categoryId} onChange={setCategoryId} />
              </div>
              <CourseGrid
                courses={filteredCourses}
                enrolledIds={enrolledIds}
                onEnroll={enroll}
                onOpen={openCourse}
              />
            </>
          ),
        },
        {
          key: "certs", label: <><TrophyOutlined /> Certificates ({(certs || []).length})</>,
          children: (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(certs || []).map((c) => <CertificateCard key={c.id} cert={c} />)}
              {(!certs || certs.length === 0) && (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No certificates yet — they appear here once you complete a course." />
              )}
            </div>
          ),
        },
        // Quiz authoring, folded in from its old standalone page. Team scope
        // only, so learners never see this tab.
        ...(canManageQuizzes ? [{
          key: "quizzes", label: <><TrophyOutlined /> Quizzes</>,
          children: <QuizzesManager />,
        }] : []),
      ]} />
      </div>
    </div>
  );
}

function CategoryFilter({ categories, value, onChange }: {
  categories: LmsCategory[]; value?: string; onChange: (v?: string) => void;
}) {
  if (categories.length === 0) return null;
  return (
    <div className="flex gap-1 flex-wrap">
      <Button size="small" type={!value ? "primary" : "default"} onClick={() => onChange(undefined)}>All</Button>
      {categories.map((c) => (
        <Button key={c.id} size="small" type={value === c.id ? "primary" : "default"} onClick={() => onChange(c.id)}>
          {c.name}
        </Button>
      ))}
    </div>
  );
}

function MyLearning({
  enrollments, courses, onOpenCourse, onContinue,
}: {
  enrollments: LmsEnrollment[]; courses: LmsCourse[];
  onOpenCourse: (courseId: string) => void;
  onContinue: (enrollmentId: string, lessonId: string) => void;
}) {
  if (enrollments.length === 0) return <Empty description="No courses yet — browse the catalogue and enroll." />;
  const courseById = new Map(courses.map((c) => [c.id, c]));
  return (
    <div className="space-y-2">
      {enrollments.map((e) => (
        <EnrollmentRow key={e.id} enrollment={e} course={courseById.get(e.course_id)}
          onOpenCourse={onOpenCourse} onContinue={onContinue} />
      ))}
    </div>
  );
}

function EnrollmentRow({
  enrollment, course, onOpenCourse, onContinue,
}: {
  enrollment: LmsEnrollment;
  course: LmsCourse | undefined;
  onOpenCourse: (courseId: string) => void;
  onContinue: (enrollmentId: string, lessonId: string) => void;
}) {
  // Pull progress to compute completion ratio. Cheap; cached per-enrollment.
  const { data: progress } = useQuery({
    queryKey: ["lms-progress", enrollment.id],
    queryFn: () => lmsApi.listProgress(enrollment.id),
    staleTime: 30_000,
  });
  const { data: detail } = useQuery({
    queryKey: ["lms-course", enrollment.course_id],
    queryFn: () => lmsApi.getCourse(enrollment.course_id),
    staleTime: 60_000,
  });

  const totalLessons = (detail?.modules || []).reduce((n, m) => n + (m.lessons?.length || 0), 0);
  const completedLessons = (progress || []).filter((p) => !!p.completed_at).length;
  const pct = totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 0;

  // Resume target: explicit current_lesson_id, else first lesson of the course.
  const resumeLessonId = enrollment.current_lesson_id || detail?.modules[0]?.lessons[0]?.id;
  const isCompleted = enrollment.status === "completed";
  const isFailed = enrollment.status === "failed";

  function handleResume(e: React.MouseEvent) {
    e.stopPropagation();
    if (resumeLessonId) onContinue(enrollment.id, resumeLessonId);
  }

  const overdue = enrollment.due_date && !isCompleted && dayjs(enrollment.due_date).isBefore(dayjs(), "day");

  return (
    <Card
      size="small" hoverable
      onClick={() => onOpenCourse(enrollment.course_id)}
      className="!cursor-pointer"
    >
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <Tag color={ENROLL_COLORS[enrollment.status]}>{enrollment.status.replace(/_/g, " ")}</Tag>
            <span className="font-medium">{enrollment.course_title || course?.title}</span>
            {course?.code && <span className="text-xs text-ink-2 font-mono">{course.code}</span>}
            {overdue && <Tag color="red">Overdue</Tag>}
          </div>
          <div className="text-xs text-ink-2 mt-1 flex items-center gap-3 flex-wrap">
            {enrollment.due_date && (
              <span>
                <ClockCircleOutlined className="mr-1" />
                Due {dayjs(enrollment.due_date).format("MMM D")}
              </span>
            )}
            {totalLessons > 0 && (
              <span>{completedLessons}/{totalLessons} lessons</span>
            )}
            {enrollment.score_pct != null && <span>Score {enrollment.score_pct}%</span>}
            {enrollment.attempts_used > 0 && course && (
              <span>Attempts {enrollment.attempts_used}/{course.max_attempts}</span>
            )}
          </div>
          {totalLessons > 0 && (
            <ProgressBar pct={pct} size="sm" className="!mt-2" label={`${pct}%`}
              tone={isCompleted ? "complete" : isFailed ? "critical" : "progress"}
              ariaLabel="Course progress" />
          )}
        </div>
        <div className="flex items-center gap-2">
          {resumeLessonId ? (
            <Button type="primary" icon={<PlayCircleOutlined />} onClick={handleResume}>
              {isCompleted ? "Revisit" : enrollment.status === "not_started" ? "Start" : "Continue"}
            </Button>
          ) : (
            <Tooltip title="Course has no lessons yet — open it for details">
              <Button disabled icon={<PlayCircleOutlined />}>Start</Button>
            </Tooltip>
          )}
          <RightOutlined className="text-ink-3" />
        </div>
      </div>
    </Card>
  );
}

function CourseGrid({ courses, enrolledIds, onEnroll, onOpen }: {
  courses: LmsCourse[]; enrolledIds: Set<string>; onEnroll: (id: string) => void; onOpen: (id: string) => void;
}) {
  if (courses.length === 0) return <Empty description="No courses match." />;
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {courses.map((c) => {
        const enrolled = enrolledIds.has(c.id);
        return (
          <div
            key={c.id}
            onClick={() => onOpen(c.id)}
            className="group cursor-pointer rounded-xl overflow-hidden bg-surface border border-line hover:shadow-md hover:border-indigo-200 dark:hover:border-indigo-800 transition flex flex-col"
          >
            {/* 16:9 cover */}
            <div className={`relative aspect-[16/9] bg-gradient-to-br ${gradientFor(c.code || c.id)} flex items-center justify-center`}>
              <div className="absolute inset-0 opacity-15" style={{ backgroundImage: "radial-gradient(circle at 1px 1px, white 1px, transparent 0)", backgroundSize: "14px 14px" }} />
              <BookOutlined className="!text-white !text-5xl opacity-80" />
              {enrolled && (
                <span className="absolute top-2 right-2 text-[10px] uppercase tracking-wide font-semibold px-2 py-0.5 rounded-full bg-surface/90 text-indigo-700 dark:text-indigo-400">
                  Enrolled
                </span>
              )}
              {c.difficulty && (
                <span className="absolute bottom-2 left-2 text-[10px] uppercase tracking-wide font-medium px-1.5 py-0.5 rounded-md bg-black/30 text-white backdrop-blur-sm">
                  {c.difficulty}
                </span>
              )}
            </div>
            <div className="p-4 flex flex-col flex-1">
              <div className="text-[10px] uppercase tracking-wider text-ink-3 font-mono">{c.code}</div>
              <h3 className="font-semibold mt-0.5 line-clamp-2 text-ink group-hover:text-indigo-700 dark:group-hover:text-indigo-400 transition">{c.title}</h3>
              {c.description && <p className="text-xs text-ink-2 mt-1 line-clamp-2">{c.description}</p>}
              <div className="flex flex-wrap gap-1.5 mt-3 mb-3">
                {c.estimated_minutes && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-surface-2 text-ink ring-1 ring-inset ring-gray-200">
                    <ClockCircleOutlined className="mr-1" />{c.estimated_minutes}m
                  </span>
                )}
                {c.issues_certificate && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-amber-50 dark:bg-amber-900/25 text-amber-700 dark:text-amber-400 ring-1 ring-inset ring-amber-200 dark:ring-amber-800">
                    <TrophyOutlined className="mr-1" />Cert
                  </span>
                )}
                <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-900/25 text-indigo-700 dark:text-indigo-400 ring-1 ring-inset ring-indigo-100 dark:ring-indigo-800">
                  Pass {c.pass_threshold_pct}%
                </span>
              </div>
              <div className="mt-auto pt-2 border-t border-line">
                {enrolled ? (
                  <Button block size="small" type="primary" icon={<PlayCircleOutlined />}
                    onClick={(e) => { e.stopPropagation(); onOpen(c.id); }}>
                    Open
                  </Button>
                ) : (
                  <Button block size="small" type="primary"
                    onClick={(e) => { e.stopPropagation(); onEnroll(c.id); }}>
                    Enroll
                  </Button>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function CertificateCard({ cert }: { cert: LmsCertificate }) {
  const { message } = App.useApp();
  async function download() {
    try {
      const r = await lmsApi.certificateDownloadUrl(cert.id);
      window.open(r.url, "_blank");
    } catch (e) {
      message.error((e as Error).message);
    }
  }
  return (
    <div className={`relative overflow-hidden rounded-xl bg-gradient-to-br ${gradientFor(cert.course_title || cert.id)} text-white p-5 shadow-sm`}>
      <div className="absolute inset-0 opacity-10" style={{ backgroundImage: "radial-gradient(circle at 1px 1px, white 1px, transparent 0)", backgroundSize: "16px 16px" }} />
      <div className="relative">
        <div className="flex items-center gap-2 mb-3">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-surface/20 backdrop-blur ring-1 ring-white/30">
            <TrophyOutlined className="text-white text-lg" />
          </span>
          <div className="text-[10px] uppercase tracking-widest text-white/80 font-semibold">Certificate of Completion</div>
        </div>
        <div className="text-lg font-bold leading-tight">{cert.course_title}</div>
        <div className="text-xs text-white/80 mt-1">Issued {dayjs(cert.issued_at).format("MMMM D, YYYY")}</div>
        <div className="mt-4 flex items-center gap-2">
          <Button size="small" type="primary" ghost className="!text-white !border-white/40 hover:!bg-white/10" onClick={download}>
            Download PDF
          </Button>
          <a
            className="text-xs text-white/90 hover:text-white underline underline-offset-2"
            href={`/cert/verify?code=${cert.verification_code}`}
            target="_blank" rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
          >Verify</a>
        </div>
        <div className="mt-3 text-[10px] text-white/60 font-mono tracking-wider">#{cert.verification_code}</div>
      </div>
    </div>
  );
}
