"use client";

/** Course landing for learners: metadata + module/lesson outline + start button. */
import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Card, Button, Tag, Empty, App } from "antd";
import { SkeletonRows, PAGE_SHELL } from "@/components/ui";
import {
  ArrowLeftOutlined, PlayCircleOutlined, FileTextOutlined, FileOutlined,
  LinkOutlined, QuestionCircleOutlined, CheckCircleOutlined,
} from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { lmsApi } from "@/lib/lms";
import { useRequirePermission } from "@/lib/permissions";

const TYPE_ICONS: Record<string, React.ReactNode> = {
  video: <PlayCircleOutlined />, document: <FileOutlined />,
  text: <FileTextOutlined />, link: <LinkOutlined />, quiz: <QuestionCircleOutlined />,
};

function CourseLandingInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const id = searchParams.get("id") || "";
  const { message } = App.useApp();
  const qc = useQueryClient();

  const { data: course, isLoading } = useQuery({
    queryKey: ["lms-course", id],
    queryFn: () => lmsApi.getCourse(id),
  });
  const { data: enrollments } = useQuery({
    queryKey: ["my-enrollments"],
    queryFn: () => lmsApi.listEnrollments({ user_id: "me", course_id: id }),
  });

  const myEnrollment = (enrollments || []).find((e) => e.course_id === id);

  async function enroll() {
    try {
      await lmsApi.selfEnroll(id);
      qc.invalidateQueries({ queryKey: ["my-enrollments"] });
    } catch (e) {
      message.error((e as Error).message);
    }
  }

  if (isLoading) return <SkeletonRows rows={5} cols={4} />;
  if (!course) return <div className={PAGE_SHELL}><Empty description="Course not found" /></div>;

  const firstLessonId = course.modules[0]?.lessons[0]?.id;

  return (
    <div className="p-4 md:p-6 max-w-4xl mx-auto">
      <Button type="link" icon={<ArrowLeftOutlined />} onClick={() => router.push("/admin/learn")} className="!pl-0 mb-2">
        Back to learning
      </Button>

      <Card className="mb-4">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <div className="text-xs uppercase text-ink-2">{course.code}{course.difficulty ? ` • ${course.difficulty}` : ""}</div>
            <h1 className="text-2xl font-semibold mt-1">{course.title}</h1>
            {course.description && <p className="text-ink-2 mt-2 max-w-2xl">{course.description}</p>}
            <div className="flex gap-2 mt-3 flex-wrap">
              {course.estimated_minutes && <Tag>{course.estimated_minutes} min</Tag>}
              {course.issues_certificate && <Tag color="gold">Issues certificate</Tag>}
              <Tag>Pass {course.pass_threshold_pct}%</Tag>
              <Tag>{course.max_attempts} attempts • {course.cooldown_hours}h cooldown</Tag>
            </div>
          </div>
          <div>
            {myEnrollment ? (
              firstLessonId ? (
                <Button type="primary" icon={<PlayCircleOutlined />} size="large"
                  onClick={() => router.push(`/admin/learn/play?enrollmentId=${myEnrollment.id}&lessonId=${myEnrollment.current_lesson_id || firstLessonId}`)}>
                  {myEnrollment.status === "not_started" ? "Start" : "Continue"}
                </Button>
              ) : null
            ) : (
              <Button type="primary" size="large" onClick={enroll}>Enroll</Button>
            )}
          </div>
        </div>
      </Card>

      <Card title="Course outline">
        {course.modules.length === 0 ? <Empty description="No modules yet." /> : (
          <ol className="space-y-3 list-decimal list-inside">
            {course.modules.map((m) => (
              <li key={m.id}>
                <div className="font-medium">{m.title}</div>
                {m.description && <div className="text-sm text-ink-2">{m.description}</div>}
                <ul className="ml-4 mt-1 space-y-1">
                  {m.lessons.map((l) => (
                    <li key={l.id} className="flex items-center gap-2 text-sm">
                      <span className="text-ink-3">{TYPE_ICONS[l.type]}</span>
                      <span>{l.title}</span>
                      <Tag>{l.type}</Tag>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        )}
      </Card>
    </div>
  );
}

export default function CourseLandingPage() {
  useRequirePermission("lms", "view");
  return (
    <Suspense fallback={<SkeletonRows rows={5} cols={4} />}>
      <CourseLandingInner />
    </Suspense>
  );
}
