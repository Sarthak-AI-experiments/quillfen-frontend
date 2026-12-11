/** Typed API helpers for the LMS module. */
import { api } from "./api";
import type {
  LmsCategory, LmsCourse, LmsCourseDetail, LmsModule, LmsLesson,
  LmsQuiz, LmsQuizListItem, LmsQuizQuestion, LmsQuizQuestionLearner, LmsEnrollment,
  LmsLessonProgress, LmsAttemptResult, LmsCertificate,
  LmsEnrollmentStatus, CourseVisibility,
} from "./types";

export const lmsApi = {
  // Categories
  listCategories: (includeInactive = false) =>
    api.get<LmsCategory[]>(`/lms/categories${includeInactive ? "?include_inactive=true" : ""}`),
  createCategory: (body: Partial<LmsCategory>) => api.post<LmsCategory>("/lms/categories", body),
  updateCategory: (id: string, body: Partial<LmsCategory>) => api.patch<LmsCategory>(`/lms/categories/${id}`, body),
  deleteCategory: (id: string) => api.delete(`/lms/categories/${id}`),

  // Courses
  listCourses: (params: { visibility?: CourseVisibility; category_id?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.visibility) qs.set("visibility", params.visibility);
    if (params.category_id) qs.set("category_id", params.category_id);
    return api.get<LmsCourse[]>(`/lms/courses${qs.toString() ? `?${qs}` : ""}`);
  },
  createCourse: (body: Partial<LmsCourse>) => api.post<LmsCourse>("/lms/courses", body),
  getCourse: (id: string) => api.get<LmsCourseDetail>(`/lms/courses/${id}`),
  updateCourse: (id: string, body: Partial<LmsCourse>) => api.patch<LmsCourse>(`/lms/courses/${id}`, body),
  deleteCourse: (id: string) => api.delete(`/lms/courses/${id}`),

  // Modules
  addModule: (courseId: string, body: Partial<LmsModule>) =>
    api.post<LmsModule>(`/lms/courses/${courseId}/modules`, body),
  updateModule: (moduleId: string, body: Partial<LmsModule>) =>
    api.patch<LmsModule>(`/lms/courses/modules/${moduleId}`, body),
  deleteModule: (moduleId: string) => api.delete(`/lms/courses/modules/${moduleId}`),

  // Lessons
  addLesson: (moduleId: string, body: Partial<LmsLesson>) =>
    api.post<LmsLesson>(`/lms/courses/modules/${moduleId}/lessons`, body),
  updateLesson: (lessonId: string, body: Partial<LmsLesson>) =>
    api.patch<LmsLesson>(`/lms/courses/lessons/${lessonId}`, body),
  deleteLesson: (lessonId: string) => api.delete(`/lms/courses/lessons/${lessonId}`),

  // Quizzes (admin)
  listQuizzes: () => api.get<LmsQuizListItem[]>("/lms/courses/quizzes"),
  createQuiz: (body: Partial<LmsQuiz>) => api.post<LmsQuiz>("/lms/courses/quizzes", body),
  getQuiz: (quizId: string) => api.get<LmsQuiz>(`/lms/courses/quizzes/${quizId}`),
  updateQuiz: (quizId: string, body: Partial<LmsQuiz>) => api.patch<LmsQuiz>(`/lms/courses/quizzes/${quizId}`, body),
  deleteQuiz: (quizId: string) => api.delete(`/lms/courses/quizzes/${quizId}`),
  addQuestion: (quizId: string, body: Partial<LmsQuizQuestion>) =>
    api.post<LmsQuizQuestion>(`/lms/courses/quizzes/${quizId}/questions`, body),
  updateQuestion: (qid: string, body: Partial<LmsQuizQuestion>) =>
    api.patch<LmsQuizQuestion>(`/lms/courses/quizzes/questions/${qid}`, body),
  deleteQuestion: (qid: string) => api.delete(`/lms/courses/quizzes/questions/${qid}`),

  // Enrollments
  assign: (body: { user_ids: string[]; course_id: string; due_date?: string }) =>
    api.post<{ created: number; skipped: number }>("/lms/enrollments/assign", body),
  selfEnroll: (course_id: string) =>
    api.post<LmsEnrollment>("/lms/enrollments/self-enroll", { course_id }),
  listEnrollments: (body: {
    user_id?: string; course_id?: string;
    status?: LmsEnrollmentStatus[]; team?: boolean; only_overdue?: boolean;
    limit?: number; offset?: number;
  }) => api.post<LmsEnrollment[]>("/lms/enrollments/list", body),
  removeEnrollment: (id: string) => api.delete(`/lms/enrollments/${id}`),

  // Lesson player
  listProgress: (enrollmentId: string) =>
    api.get<LmsLessonProgress[]>(`/lms/enrollments/${enrollmentId}/progress`),
  openLesson: (enrollmentId: string, lessonId: string) =>
    api.get<LmsLessonProgress>(`/lms/enrollments/${enrollmentId}/lessons/${lessonId}`),
  updateProgress: (enrollmentId: string, lessonId: string, body: {
    time_spent_seconds?: number; video_position_seconds?: number; mark_complete?: boolean;
  }) => api.patch<LmsLessonProgress>(`/lms/enrollments/${enrollmentId}/lessons/${lessonId}`, body),
  lessonAssetUrl: (lessonId: string) =>
    api.get<{ url: string; content_type: string }>(`/lms/lessons/${lessonId}/asset-url`),
  certificateDownloadUrl: (certId: string) =>
    api.get<{ url: string }>(`/lms/certificates/${certId}/download`),

  // Reorder
  reorderModules: (courseId: string, ids: string[]) =>
    api.post<{ ok: boolean; updated: number }>(`/lms/courses/${courseId}/modules/reorder`, { ids }),
  reorderLessons: (moduleId: string, ids: string[]) =>
    api.post<{ ok: boolean; updated: number }>(`/lms/courses/modules/${moduleId}/lessons/reorder`, { ids }),

  // Quiz attempts
  startAttempt: (body: { enrollment_id: string; quiz_id: string; lesson_id?: string }) =>
    api.post<{ attempt_id: string; questions: LmsQuizQuestionLearner[] }>("/lms/quiz-attempts/start", body),
  submitAttempt: (attemptId: string, answers: Record<string, unknown>) =>
    api.post<LmsAttemptResult>(`/lms/quiz-attempts/${attemptId}/submit`, { answers }),

  // Certificates
  myCertificates: () => api.get<LmsCertificate[]>("/lms/certificates/me"),
  verifyCertificate: (code: string) =>
    api.get<{ valid: boolean; user_name?: string; course_title?: string; issued_at?: string }>(
      `/lms/certificates/verify/${encodeURIComponent(code)}`,
    ),

  // Reports
  funnel: () => api.get<Array<{ status: string; count: number }>>("/lms/reports/funnel"),
  perCourse: () => api.get<Array<{ course_id: string; status: string; count: number }>>("/lms/reports/per-course"),
  overdue: () => api.get<LmsEnrollment[]>("/lms/reports/overdue"),
  courseDetail: (courseId: string) => api.get<LmsCourseDetailReport>(`/lms/reports/courses/${courseId}/detail`),
  learnerDetail: (userId: string) => api.get<LmsLearnerReport>(`/lms/reports/learner/${userId}`),
};

export interface LmsCourseDetailReport {
  course: { id: string; code: string; title: string; issues_certificate: boolean; pass_threshold_pct: number; max_attempts: number };
  lessons: Array<{ id: string; module_id: string; module_title: string; title: string; type: string; order: number }>;
  rows: Array<{
    enrollment_id: string;
    user_id: string;
    user_name: string | null;
    user_email: string | null;
    status: string;
    assigned_at: string | null;
    due_date: string | null;
    started_at: string | null;
    completed_at: string | null;
    score_pct: number | null;
    attempts_used: number;
    lessons_completed: number;
    lessons_total: number;
    completion_pct: number;
    time_spent_seconds: number;
    per_lesson: Array<{
      lesson_id: string;
      completed_at: string | null;
      time_spent_seconds: number;
      video_position_seconds: number;
      last_accessed_at: string | null;
      attempts: number;
      best_score_pct: number | null;
    }>;
  }>;
  summary: {
    enrolled: number;
    completed?: number;
    in_progress?: number;
    not_started?: number;
    failed?: number;
    avg_score_pct: number | null;
    avg_time_min: number | null;
  };
}

export interface LmsLearnerReport {
  user: { id: string; name: string; email: string };
  courses: Array<{
    enrollment_id: string;
    course_id: string;
    course_code: string | null;
    course_title: string | null;
    status: string;
    assigned_at: string | null;
    due_date: string | null;
    completed_at: string | null;
    score_pct: number | null;
    lessons_completed: number;
    lessons_total: number;
    completion_pct: number;
    time_spent_seconds: number;
  }>;
}
