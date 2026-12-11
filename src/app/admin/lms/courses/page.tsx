"use client";

/** Course author/builder: course details, modules, lessons, quiz builder. */
import { Suspense, useEffect, useMemo, useState } from "react";
import { Loading, PAGE_SHELL } from "@/components/ui";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Button, Input, Select, App, Form, InputNumber, Switch, Empty,
  Tabs, Upload, Tooltip, Popconfirm, Skeleton,
} from "antd";
import {
  PlusOutlined, DeleteOutlined, EditOutlined, UploadOutlined, ArrowLeftOutlined,
  PlayCircleOutlined, FileTextOutlined, FileOutlined, LinkOutlined, QuestionCircleOutlined,
  HolderOutlined, ClockCircleOutlined, BookOutlined, TeamOutlined, FileAddOutlined,
} from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { api } from "@/lib/api";
import { lmsApi } from "@/lib/lms";
import { useRequirePermission } from "@/lib/permissions";
import type {
  LmsCourseDetail, LmsLesson, LmsModule, LessonType, LmsQuizListItem,
} from "@/lib/types";
import QuizEditor, { useCreateQuiz } from "@/components/lms/QuizEditor";
import RichTextEditor from "@/components/RichTextEditor";
import { HUB_TABS } from "@/components/ui/PageShell";

const VIS_DOTS: Record<string, string> = {
  draft: "bg-gray-400",
  published: "bg-emerald-500",
  archived: "bg-gray-300",
};
const VIS_LABELS: Record<string, string> = {
  draft: "Draft", published: "Published", archived: "Archived",
};
const TYPE_ICONS: Record<string, React.ReactNode> = {
  video: <PlayCircleOutlined />, document: <FileOutlined />,
  text: <FileTextOutlined />, link: <LinkOutlined />, quiz: <QuestionCircleOutlined />,
};
const TYPE_LABELS: Record<LessonType, string> = {
  video: "Video", document: "Document", text: "Text", link: "Link", quiz: "Quiz",
};
const TYPE_HINTS: Record<LessonType, string> = {
  video: "MP4 hosted on S3",
  document: "PDF reading material",
  text: "Rich text content",
  link: "External URL",
  quiz: "Linked quiz",
};

function fmtDuration(totalSeconds: number): string {
  if (!totalSeconds) return "—";
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  return `${m}m`;
}

function CourseBuilderInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const id = searchParams.get("id") || "";
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [editingTitle, setEditingTitle] = useState(false);
  const [tempTitle, setTempTitle] = useState("");

  const { data: course, isLoading } = useQuery({
    queryKey: ["lms-course", id],
    queryFn: () => lmsApi.getCourse(id),
  });

  function refetch() { qc.invalidateQueries({ queryKey: ["lms-course", id] }); }

  async function saveTitle() {
    const next = tempTitle.trim();
    setEditingTitle(false);
    if (!course || !next || next === course.title) return;
    try {
      await lmsApi.updateCourse(course.id, { title: next });
      message.success("Renamed");
      refetch();
    } catch (e) {
      message.error((e as Error).message);
    }
  }

  function startRename() {
    if (course) { setTempTitle(course.title); setEditingTitle(true); }
  }

  async function setVisibility(v: "draft" | "published" | "archived") {
    if (!course) return;
    if (v === course.visibility) return;
    try {
      await lmsApi.updateCourse(id, { visibility: v });
      message.success(v === "published" ? "Published" : v === "draft" ? "Moved to draft" : "Archived");
      refetch();
    } catch (e) {
      message.error((e as Error).message);
    }
  }

  if (isLoading) {
    return (
      <div className={PAGE_SHELL}>
        <Skeleton active paragraph={{ rows: 1 }} />
        <Skeleton active className="mt-6" paragraph={{ rows: 6 }} />
      </div>
    );
  }
  if (!course) return <div className="p-6"><Empty description="Course not found" /></div>;

  const lessonCount = course.modules.reduce((n, m) => n + m.lessons.length, 0);
  const totalSeconds = course.modules.reduce(
    (n, m) => n + m.lessons.reduce((mm, l) => mm + (l.duration_seconds || 0), 0), 0,
  );

  return (
    <div className="bg-surface min-h-screen">
      {/* Sticky header */}
      <div className="sticky top-0 z-10 bg-surface/80 backdrop-blur supports-[backdrop-filter]:bg-surface/70 border-b border-line">
        <div className="max-w-6xl mx-auto px-6 py-5">
          <button
            onClick={() => router.push("/admin/lms")}
            className="text-xs font-medium text-ink-2 hover:text-ink transition-colors inline-flex items-center gap-1 mb-3"
          >
            <ArrowLeftOutlined /> All courses
          </button>
          <div className="flex items-start justify-between gap-6 flex-wrap">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-3 mb-2 text-xs">
                <span className="inline-flex items-center gap-1.5 text-ink-2">
                  <span className={`h-1.5 w-1.5 rounded-full ${VIS_DOTS[course.visibility]}`} />
                  {VIS_LABELS[course.visibility]}
                </span>
                <span className="text-ink-3">·</span>
                <span className="font-mono text-ink-3">{course.code}</span>
                <span className="text-ink-3">·</span>
                <span className="text-ink-3">
                  Updated {new Date(course.updated_at).toLocaleDateString()}
                </span>
              </div>
              {editingTitle ? (
                <Input
                  size="large" autoFocus value={tempTitle}
                  onChange={(e) => setTempTitle(e.target.value)}
                  onPressEnter={saveTitle} onBlur={saveTitle}
                  onKeyDown={(e) => { if (e.key === "Escape") setEditingTitle(false); }}
                  className="max-w-xl !text-2xl !font-semibold"
                />
              ) : (
                <div className="group/title flex items-center gap-2 min-w-0">
                  <h1
                    className="text-2xl font-semibold tracking-tight leading-tight text-ink truncate cursor-text"
                    onDoubleClick={startRename}
                    title="Double-click to rename"
                  >
                    {course.title}
                  </h1>
                  <Tooltip title="Rename course" mouseEnterDelay={0.5}>
                    <button
                      onClick={startRename}
                      className="opacity-0 group-hover/title:opacity-100 text-ink-3 hover:text-ink transition-all p-1 shrink-0"
                    >
                      <EditOutlined />
                    </button>
                  </Tooltip>
                </div>
              )}
            </div>
            <PillSwitch
              value={course.visibility}
              onChange={(v) => setVisibility(v as "draft" | "published" | "archived")}
              options={[
                { label: "Draft", value: "draft" },
                { label: "Published", value: "published" },
                { label: "Archived", value: "archived" },
              ]}
            />
          </div>

          {/* Inline stats — no boxes, hairline dividers */}
          <div className="flex items-center gap-8 mt-5 text-sm">
            <Stat icon={<BookOutlined />} label="Modules" value={course.modules.length} />
            <span className="h-8 w-px bg-surface-2" />
            <Stat icon={<FileTextOutlined />} label="Lessons" value={lessonCount} />
            <span className="h-8 w-px bg-surface-2" />
            <Stat icon={<ClockCircleOutlined />} label="Duration" value={fmtDuration(totalSeconds)} />
            <span className="h-8 w-px bg-surface-2" />
            <Stat icon={<TeamOutlined />} label="Enrolled" value={course.enrolled_count} />
          </div>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-6 py-6">
        <Tabs className={HUB_TABS}
          items={[
            { key: "content", label: "Content", children: <ContentTab course={course} onChanged={refetch} /> },
            { key: "settings", label: "Settings", children: <SettingsTab course={course} onChanged={refetch} /> },
          ]}
        />
      </div>
    </div>
  );
}

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: React.ReactNode }) {
  return (
    <div>
      <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-ink-3 font-medium">
        <span className="text-ink-3">{icon}</span><span>{label}</span>
      </div>
      <div className="text-xl font-semibold tracking-tight text-ink mt-0.5 tabular-nums">{value}</div>
    </div>
  );
}

function PillSwitch<T extends string>({
  value, onChange, options,
}: { value: T; onChange: (v: T) => void; options: { label: string; value: T }[] }) {
  return (
    <div className="inline-flex items-center bg-surface-2 rounded-full p-0.5 text-xs font-medium">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            onClick={() => onChange(o.value)}
            className={`px-3.5 h-7 rounded-full transition-all duration-150 ${
              active
                ? "bg-surface text-ink shadow-sm"
                : "text-ink-2 hover:text-ink"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export default function CourseBuilderPage() {
  useRequirePermission("lms", "view", "team");
  return (
    <Suspense fallback={<Loading />}>
      <CourseBuilderInner />
    </Suspense>
  );
}

/* ──────────────────────────────────────────────────────────────────────────
 * Content tab — two-pane layout:
 * Left: module/lesson tree with drag-reorder.
 * Right: editor for the selected lesson, or empty state, or new-lesson picker.
 * ────────────────────────────────────────────────────────────────────────── */

type Selection =
  | { kind: "lesson"; lesson: LmsLesson; moduleId: string }
  | { kind: "new"; moduleId: string }
  | null;

function ContentTab({ course, onChanged }: { course: LmsCourseDetail; onChanged: () => void }) {
  const [selection, setSelection] = useState<Selection>(null);

  // Default-select first lesson on load (if any), so the right pane isn't empty.
  useEffect(() => {
    if (selection) return;
    const firstModuleWithLessons = course.modules.find((m) => m.lessons.length > 0);
    if (firstModuleWithLessons) {
      setSelection({
        kind: "lesson",
        lesson: firstModuleWithLessons.lessons[0],
        moduleId: firstModuleWithLessons.id,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [course.id]);

  // Keep current selection in sync when course refetches (lesson edits change titles, etc.).
  useEffect(() => {
    if (selection?.kind !== "lesson") return;
    const mod = course.modules.find((m) => m.id === selection.moduleId);
    const fresh = mod?.lessons.find((l) => l.id === selection.lesson.id);
    if (fresh && fresh !== selection.lesson) {
      setSelection({ kind: "lesson", lesson: fresh, moduleId: selection.moduleId });
    } else if (!fresh) {
      setSelection(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [course]);

  return (
    <div className="grid grid-cols-1 md:grid-cols-[340px_1fr] gap-4">
      <CourseTree course={course} onChanged={onChanged} selection={selection} setSelection={setSelection} />
      <div className="min-w-0">
        <RightPane course={course} selection={selection} setSelection={setSelection} onChanged={onChanged} />
      </div>
    </div>
  );
}

function RightPane({
  course, selection, setSelection, onChanged,
}: {
  course: LmsCourseDetail;
  selection: Selection;
  setSelection: (s: Selection) => void;
  onChanged: () => void;
}) {
  if (!selection) {
    return (
      <div className="bg-surface border border-line/70 rounded-xl">
        <div className="py-16 text-center px-6">
          <BookOutlined className="text-3xl text-ink-3" />
          <h3 className="text-sm font-semibold text-ink mt-4 tracking-tight">Select a lesson to edit</h3>
          <p className="text-sm text-ink-2 mt-1">
            {course.modules.length === 0
              ? "Add a module from the outline to get started."
              : "Pick a lesson from the outline, or add a new one."}
          </p>
        </div>
      </div>
    );
  }
  if (selection.kind === "new") {
    return <NewLessonPanel
      moduleId={selection.moduleId}
      // Append after the module's existing lessons. Without this every lesson
      // is created with order 0 and the outline (and the learner's linear
      // gating) falls back to an arbitrary sequence.
      nextOrder={course.modules.find((m) => m.id === selection.moduleId)?.lessons.length ?? 0}
      onCancel={() => setSelection(null)}
      onSaved={(lesson) => {
        onChanged();
        setSelection({ kind: "lesson", lesson, moduleId: selection.moduleId });
      }}
    />;
  }
  if (selection.lesson.type === "quiz") {
    return (
      <QuizLessonView
        key={selection.lesson.id}
        lesson={selection.lesson}
        onSaved={() => onChanged()}
        onDeleted={() => { setSelection(null); onChanged(); }}
      />
    );
  }
  return (
    <LessonEditor
      key={selection.lesson.id}
      lesson={selection.lesson}
      onSaved={() => onChanged()}
      onDeleted={() => { setSelection(null); onChanged(); }}
    />
  );
}

/* ─── Course tree (left pane) ──────────────────────────────────────────── */

function CourseTree({
  course, onChanged, selection, setSelection,
}: {
  course: LmsCourseDetail;
  onChanged: () => void;
  selection: Selection;
  setSelection: (s: Selection) => void;
}) {
  const { message } = App.useApp();
  const [addingModule, setAddingModule] = useState(false);
  const [moduleForm] = Form.useForm();
  const [orderedModules, setOrderedModules] = useState(course.modules);
  useEffect(() => { setOrderedModules(course.modules); }, [course.modules]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  async function addModule() {
    try {
      const v = await moduleForm.validateFields();
      await lmsApi.addModule(course.id, { ...v, order: course.modules.length });
      onChanged();
      moduleForm.resetFields();
      setAddingModule(false);
      message.success("Module added");
    } catch (e) {
      const err = e as { errorFields?: unknown; message?: string };
      if (!err.errorFields) message.error(err.message || "Failed");
    }
  }

  async function onDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = orderedModules.findIndex((m) => m.id === active.id);
    const newIndex = orderedModules.findIndex((m) => m.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    const next = arrayMove(orderedModules, oldIndex, newIndex);
    setOrderedModules(next);
    try {
      await lmsApi.reorderModules(course.id, next.map((m) => m.id));
      onChanged();
    } catch (e) {
      message.error((e as Error).message);
      setOrderedModules(course.modules);
    }
  }

  return (
    <div className="md:sticky md:top-48 self-start">
      <div className="flex items-center justify-between mb-3 px-1">
        <span className="text-[11px] uppercase tracking-wider font-medium text-ink-3">Outline</span>
        <span className="text-[11px] text-ink-3 tabular-nums">{orderedModules.length} module{orderedModules.length === 1 ? "" : "s"}</span>
      </div>

      {orderedModules.length === 0 && !addingModule && (
        <div className="rounded-lg border border-dashed border-line py-10 px-4 text-center">
          <FileAddOutlined className="text-2xl text-ink-3" />
          <p className="text-sm text-ink-2 mt-2">No modules yet</p>
        </div>
      )}

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={orderedModules.map((m) => m.id)} strategy={verticalListSortingStrategy}>
          <div className="space-y-0.5">
            {orderedModules.map((m) => (
              <SortableModule
                key={m.id} module={m}
                onChanged={onChanged}
                selection={selection}
                setSelection={setSelection}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>

      <div className="mt-3 px-1">
        {addingModule ? (
          <Form form={moduleForm} className="flex gap-1.5 items-center" onFinish={addModule}>
            <Form.Item name="title" rules={[{ required: true }]} className="!mb-0 flex-1">
              <Input size="small" placeholder="Module title" autoFocus />
            </Form.Item>
            <Button size="small" type="primary" htmlType="submit">Add</Button>
            <Button size="small" type="text" onClick={() => { setAddingModule(false); moduleForm.resetFields(); }}>Cancel</Button>
          </Form>
        ) : (
          <button
            onClick={() => setAddingModule(true)}
            className="w-full text-left text-sm text-ink-2 hover:text-ink hover:bg-surface-2 transition-colors rounded-md px-2 py-1.5 inline-flex items-center gap-1.5"
          >
            <PlusOutlined className="text-xs" /> Add module
          </button>
        )}
      </div>
    </div>
  );
}

function SortableModule({
  module: mod, onChanged, selection, setSelection,
}: {
  module: LmsModule;
  onChanged: () => void;
  selection: Selection;
  setSelection: (s: Selection) => void;
}) {
  const { message } = App.useApp();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: mod.id });
  const [open, setOpen] = useState(true);
  const [renaming, setRenaming] = useState(false);
  const [tempTitle, setTempTitle] = useState(mod.title);
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : 1,
  };

  async function saveRename() {
    const next = tempTitle.trim();
    if (!next || next === mod.title) { setRenaming(false); setTempTitle(mod.title); return; }
    try {
      await lmsApi.updateModule(mod.id, { title: next });
      onChanged();
      setRenaming(false);
    } catch (e) {
      message.error((e as Error).message);
      setTempTitle(mod.title);
      setRenaming(false);
    }
  }

  return (
    <div ref={setNodeRef} style={style}>
      <div className="flex items-center gap-1.5 pl-1 pr-1.5 py-1.5 rounded-md hover:bg-surface-2 transition-colors group">
        <span {...attributes} {...listeners} className="cursor-grab active:cursor-grabbing text-ink-3 group-hover:text-ink-2 transition-colors">
          <HolderOutlined />
        </span>
        {renaming ? (
          <Input
            size="small" autoFocus value={tempTitle}
            onChange={(e) => setTempTitle(e.target.value)}
            onPressEnter={saveRename} onBlur={saveRename}
            onKeyDown={(e) => { if (e.key === "Escape") { setRenaming(false); setTempTitle(mod.title); } }}
            className="flex-1"
          />
        ) : (
          <button
            className="text-sm font-semibold text-ink flex-1 text-left truncate tracking-tight"
            onClick={() => setOpen((v) => !v)}
            onDoubleClick={() => setRenaming(true)}
            title="Click to expand • Double-click to rename"
          >
            {mod.title}
          </button>
        )}
        <span className="text-[11px] text-ink-3 tabular-nums">{mod.lessons.length}</span>
        {!renaming && (
          <Tooltip title="Rename" mouseEnterDelay={0.5}>
            <button
              onClick={() => setRenaming(true)}
              className="opacity-0 group-hover:opacity-100 text-ink-3 hover:text-ink transition-all p-0.5"
            >
              <EditOutlined className="text-xs" />
            </button>
          </Tooltip>
        )}
        <Popconfirm
          title="Delete module?"
          description="Lessons inside will also be deleted."
          okText="Delete" okButtonProps={{ danger: true }}
          onConfirm={async () => {
            try { await lmsApi.deleteModule(mod.id); onChanged(); }
            catch (err) { message.error((err as Error).message); }
          }}>
          <button className="opacity-0 group-hover:opacity-100 text-ink-3 hover:text-red-500 transition-all p-0.5">
            <DeleteOutlined className="text-xs" />
          </button>
        </Popconfirm>
      </div>
      {open && (
        <ModuleLessons module={mod} onChanged={onChanged} selection={selection} setSelection={setSelection} />
      )}
    </div>
  );
}

function ModuleLessons({
  module: mod, onChanged, selection, setSelection,
}: {
  module: LmsModule;
  onChanged: () => void;
  selection: Selection;
  setSelection: (s: Selection) => void;
}) {
  const { message } = App.useApp();
  const [orderedLessons, setOrderedLessons] = useState(mod.lessons);
  useEffect(() => { setOrderedLessons(mod.lessons); }, [mod.lessons]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  async function onDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = orderedLessons.findIndex((l) => l.id === active.id);
    const newIndex = orderedLessons.findIndex((l) => l.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    const next = arrayMove(orderedLessons, oldIndex, newIndex);
    setOrderedLessons(next);
    try {
      await lmsApi.reorderLessons(mod.id, next.map((l) => l.id));
      onChanged();
    } catch (e) {
      message.error((e as Error).message);
      setOrderedLessons(mod.lessons);
    }
  }

  const newSelected = selection?.kind === "new" && selection.moduleId === mod.id;
  return (
    <div className="ml-3 pl-3 border-l border-line mt-0.5">
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={orderedLessons.map((l) => l.id)} strategy={verticalListSortingStrategy}>
          <div className="space-y-0.5">
            {orderedLessons.map((l) => (
              <SortableLesson
                key={l.id} lesson={l}
                selected={selection?.kind === "lesson" && selection.lesson.id === l.id}
                onSelect={() => setSelection({ kind: "lesson", lesson: l, moduleId: mod.id })}
                onDelete={async () => {
                  try {
                    await lmsApi.deleteLesson(l.id);
                    if (selection?.kind === "lesson" && selection.lesson.id === l.id) setSelection(null);
                    onChanged();
                  } catch (e) { message.error((e as Error).message); }
                }}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>
      <button
        onClick={() => setSelection({ kind: "new", moduleId: mod.id })}
        className={`w-full text-left text-xs mt-1 px-2 py-1 rounded-md transition-colors inline-flex items-center gap-1.5 ${
          newSelected
            ? "text-blue-600 dark:text-blue-400 bg-blue-50/60 dark:bg-blue-900/25"
            : "text-ink-3 hover:text-ink hover:bg-surface-2"
        }`}
      >
        <PlusOutlined className="text-[10px]" /> Add lesson
      </button>
    </div>
  );
}

function SortableLesson({
  lesson, selected, onSelect, onDelete,
}: {
  lesson: LmsLesson; selected: boolean; onSelect: () => void; onDelete: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: lesson.id });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : 1,
  };
  const dur = lesson.duration_seconds ? fmtDuration(lesson.duration_seconds) : null;
  return (
    <div
      ref={setNodeRef} style={style}
      onClick={onSelect}
      className={`relative flex items-center gap-1.5 pl-2 pr-1.5 py-1.5 rounded-md group cursor-pointer transition-colors ${
        selected
          ? "bg-blue-50/60 dark:bg-blue-900/25 text-blue-700 dark:text-blue-400"
          : "text-ink hover:bg-surface-2"
      }`}
    >
      {selected && <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-r bg-blue-500" />}
      <span
        {...attributes} {...listeners}
        className="cursor-grab active:cursor-grabbing text-ink-3 hover:text-ink-2 transition-colors"
        onClick={(e) => e.stopPropagation()}
      >
        <HolderOutlined />
      </span>
      <span className={`shrink-0 ${selected ? "text-blue-600 dark:text-blue-400" : "text-ink-3"}`}>{TYPE_ICONS[lesson.type]}</span>
      <span className="text-sm flex-1 truncate">{lesson.title}</span>
      {dur && <span className="text-[11px] text-ink-3 tabular-nums">{dur}</span>}
      <Popconfirm title="Delete lesson?" onConfirm={(e) => { e?.stopPropagation(); onDelete(); }}>
        <button
          onClick={(e) => e.stopPropagation()}
          className="opacity-0 group-hover:opacity-100 text-ink-3 hover:text-red-500 transition-all p-0.5"
        >
          <DeleteOutlined className="text-xs" />
        </button>
      </Popconfirm>
    </div>
  );
}

/* ─── New-lesson type picker (right pane when adding) ──────────────────── */

function NewLessonPanel({
  moduleId, nextOrder, onCancel, onSaved,
}: {
  moduleId: string; nextOrder: number;
  onCancel: () => void; onSaved: (lesson: LmsLesson) => void;
}) {
  const [type, setType] = useState<LessonType | null>(null);
  if (!type) {
    return (
      <Surface
        title="Pick a lesson type"
        action={<button onClick={onCancel} className="text-sm text-ink-2 hover:text-ink transition-colors">Cancel</button>}
      >
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
          {(Object.keys(TYPE_LABELS) as LessonType[]).map((t) => (
            <button
              key={t}
              onClick={() => setType(t)}
              className="group border border-line rounded-lg px-4 py-3.5 text-left hover:border-gray-900 hover:shadow-sm transition-all duration-150"
            >
              <div className="text-xl text-ink-3 group-hover:text-ink transition-colors">{TYPE_ICONS[t]}</div>
              <div className="font-medium text-sm text-ink mt-2.5">{TYPE_LABELS[t]}</div>
              <div className="text-xs text-ink-2 mt-0.5">{TYPE_HINTS[t]}</div>
            </button>
          ))}
        </div>
      </Surface>
    );
  }
  return (
    <LessonForm
      mode="create" moduleId={moduleId} initialType={type} nextOrder={nextOrder}
      onCancel={() => setType(null)}
      onSaved={onSaved}
    />
  );
}

/** Card replacement: clean white surface, hairline header divider, no nested borders. */
function Surface({
  title, action, children,
}: { title: React.ReactNode; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="bg-surface border border-line/70 rounded-xl">
      <div className="flex items-center justify-between px-5 py-3.5 border-b border-line">
        <div className="text-sm font-semibold text-ink tracking-tight">{title}</div>
        {action}
      </div>
      <div className="p-5">{children}</div>
    </div>
  );
}

/* ─── Lesson editor (right pane, existing lesson) ──────────────────────── */

function LessonEditor({
  lesson, onSaved, onDeleted,
}: {
  lesson: LmsLesson;
  onSaved: () => void;
  onDeleted: () => void;
}) {
  const { message } = App.useApp();
  return (
    <LessonForm
      mode="edit" lesson={lesson}
      onSaved={onSaved}
      extraActions={
        <Popconfirm title="Delete this lesson?" okText="Delete" okButtonProps={{ danger: true }} onConfirm={async () => {
          try { await lmsApi.deleteLesson(lesson.id); onDeleted(); }
          catch (e) { message.error((e as Error).message); }
        }}>
          <Button danger icon={<DeleteOutlined />}>Delete</Button>
        </Popconfirm>
      }
    />
  );
}

/* ─── Shared lesson form (used by create + edit) ───────────────────────── */

type LessonFormProps =
  | {
      mode: "create"; moduleId: string; initialType: LessonType; nextOrder: number;
      onCancel: () => void; onSaved: (lesson: LmsLesson) => void;
      extraActions?: never; lesson?: never;
    }
  | {
      mode: "edit"; lesson: LmsLesson;
      onSaved: () => void; extraActions?: React.ReactNode;
      onCancel?: never; moduleId?: never; initialType?: never; nextOrder?: never;
    };

function LessonForm(props: LessonFormProps) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);
  const [dirty, setDirty] = useState(false);
  const initialType = props.mode === "edit" ? props.lesson.type : props.initialType;
  const [type] = useState<LessonType>(initialType);

  // Quizzes (only fetched if/when needed)
  const { data: quizzes } = useQuery({
    queryKey: ["lms-quizzes"],
    queryFn: () => lmsApi.listQuizzes(),
    enabled: type === "quiz",
    staleTime: 30_000,
  });

  const initialValues = useMemo(() => {
    if (props.mode === "edit") return { ...props.lesson };
    return { type: initialType, order: props.nextOrder };
  }, [props.mode, props.mode === "edit" ? props.lesson?.id : null]); // eslint-disable-line react-hooks/exhaustive-deps

  // Reset form when lesson changes (switching between lessons in the tree).
  useEffect(() => { form.resetFields(); setDirty(false); }, [initialValues, form]);

  async function submit() {
    try {
      const v = await form.validateFields();
      setSubmitting(true);
      const body: Partial<LmsLesson> = { ...v, type };
      if (props.mode === "edit") {
        await lmsApi.updateLesson(props.lesson.id, body);
        message.success("Saved");
        props.onSaved();
        setDirty(false);
      } else {
        const created = await lmsApi.addLesson(props.moduleId, body);
        message.success("Lesson added");
        props.onSaved(created);
      }
    } catch (e) {
      const err = e as { errorFields?: unknown; message?: string };
      if (!err.errorFields) message.error(err.message || "Failed");
    } finally {
      setSubmitting(false);
    }
  }

  async function uploadFile(file: File, fieldName: string): Promise<boolean> {
    try {
      const presign = await api.post<{ upload_url: string; s3_key: string; headers: Record<string, string> }>(
        "/uploads/presign", { filename: file.name, content_type: file.type },
      );
      const r = await fetch(presign.upload_url, { method: "PUT", headers: presign.headers, body: file });
      if (!r.ok) throw new Error("Upload failed");
      form.setFieldValue(fieldName, presign.s3_key);
      setDirty(true);
      message.success("Uploaded");
    } catch (e) {
      message.error((e as Error).message);
    }
    return false;
  }

  const title = props.mode === "edit"
    ? <span className="inline-flex items-center gap-2"><span className="text-ink-3">{TYPE_ICONS[type]}</span> {props.lesson.title || "Lesson"}</span>
    : <span className="inline-flex items-center gap-2"><span className="text-ink-3">{TYPE_ICONS[type]}</span> New {TYPE_LABELS[type].toLowerCase()} lesson</span>;

  return (
    <Surface
      title={title}
      action={props.mode === "create"
        ? <button onClick={props.onCancel} className="text-sm text-ink-2 hover:text-ink transition-colors">Back</button>
        : undefined}
    >
      <Form
        form={form} layout="vertical" initialValues={initialValues}
        onValuesChange={() => setDirty(true)}
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Form.Item name="title" label="Title" rules={[{ required: true }]} className="md:col-span-2 !mb-0">
            <Input placeholder="e.g. Welcome and overview" />
          </Form.Item>
          <Form.Item name="duration_seconds" label="Duration (sec)" className="!mb-0">
            <InputNumber min={0} className="w-full" placeholder="optional" />
          </Form.Item>
        </div>

        <div className="border-t border-line my-5" />

        {type === "video" && (
          <>
            <Form.Item name="video_s3_key" label="Video file" extra="Upload an MP4. Compress before uploading.">
              <Input placeholder="auto-filled after upload" readOnly />
            </Form.Item>
            <Upload beforeUpload={(f) => uploadFile(f, "video_s3_key")} showUploadList={false} maxCount={1} accept="video/*">
              <Button icon={<UploadOutlined />}>Upload video</Button>
            </Upload>
          </>
        )}
        {type === "document" && (
          <>
            <Form.Item name="document_s3_key" label="PDF file">
              <Input placeholder="auto-filled after upload" readOnly />
            </Form.Item>
            <Upload beforeUpload={(f) => uploadFile(f, "document_s3_key")} showUploadList={false} maxCount={1} accept="application/pdf">
              <Button icon={<UploadOutlined />}>Upload PDF</Button>
            </Upload>
          </>
        )}
        {type === "link" && (
          <Form.Item name="external_url" label="URL" rules={[{ required: true, type: "url" }]}>
            <Input placeholder="https://..." />
          </Form.Item>
        )}
        {type === "text" && (
          <Form.Item name="body" label="Content" extra="Rich text — headings, lists, quotes, links, tables, and images.">
            <RichTextEditor placeholder="Write the lesson content…" />
          </Form.Item>
        )}
        {type === "quiz" && (
          <QuizPickerField
            form={form}
            quizzes={quizzes || []}
            mode={props.mode}
            onAttach={(quizId) => {
              // For "create" mode, just set form value and let the user click Create lesson.
              // For "edit" mode, persist the quiz_id immediately + mark dirty.
              form.setFieldValue("quiz_id", quizId);
              setDirty(true);
              if (props.mode === "edit") {
                lmsApi.updateLesson(props.lesson.id, { quiz_id: quizId }).then(() => {
                  message.success("Quiz attached");
                  props.onSaved();
                  setDirty(false);
                }).catch((e) => message.error((e as Error).message));
              }
            }}
          />
        )}

        <div className="border-t border-line my-5" />

        <div className="flex items-center gap-3">
          <Button type="primary" loading={submitting} onClick={submit} disabled={props.mode === "edit" && !dirty}>
            {props.mode === "edit" ? "Save changes" : "Create lesson"}
          </Button>
          {props.mode === "edit" && (
            <span className="text-xs text-ink-3 inline-flex items-center gap-1.5">
              <span className={`h-1.5 w-1.5 rounded-full ${dirty ? "bg-amber-500" : "bg-emerald-500"}`} />
              {dirty ? "Unsaved changes" : "Saved"}
            </span>
          )}
          <span className="flex-1" />
          {props.mode === "edit" && props.extraActions}
        </div>
      </Form>
    </Surface>
  );
}

/* ─── Quiz lesson view: small tabs (Quiz · Lesson) for focused editing ── */

function QuizLessonView({
  lesson, onSaved, onDeleted,
}: { lesson: LmsLesson; onSaved: () => void; onDeleted: () => void }) {
  const [tab, setTab] = useState<"quiz" | "lesson">("quiz");

  if (!lesson.quiz_id) {
    // No quiz attached yet — fall through to the regular LessonForm so user can pick/create one.
    return <LessonEditor key={lesson.id} lesson={lesson} onSaved={onSaved} onDeleted={onDeleted} />;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="inline-flex items-center bg-surface-2 rounded-full p-0.5 text-xs font-medium">
          {(["quiz", "lesson"] as const).map((k) => {
            const active = tab === k;
            return (
              <button
                key={k}
                onClick={() => setTab(k)}
                className={`px-3.5 h-7 rounded-full transition-all duration-150 ${
                  active ? "bg-surface text-ink shadow-sm" : "text-ink-2 hover:text-ink"
                }`}
              >
                {k === "quiz" ? "Quiz" : "Lesson settings"}
              </button>
            );
          })}
        </div>
        <span className="text-[11px] text-ink-3 truncate max-w-[40%]">
          {lesson.title}
        </span>
      </div>

      {tab === "quiz" && <QuizEditor quizId={lesson.quiz_id} />}
      {tab === "lesson" && <LessonEditor key={lesson.id} lesson={lesson} onSaved={onSaved} onDeleted={onDeleted} />}
    </div>
  );
}

/* ─── Quiz picker field — pick existing or create new inline ───────────── */

function QuizPickerField({
  form, quizzes, mode, onAttach,
}: {
  form: ReturnType<typeof Form.useForm>[0];
  quizzes: LmsQuizListItem[];
  mode: "create" | "edit";
  onAttach: (quizId: string) => void;
}) {
  const createQuiz = useCreateQuiz();
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState("");

  async function doCreate() {
    const title = newTitle.trim();
    if (!title) return;
    setCreating(true);
    const q = await createQuiz(title);
    setCreating(false);
    setNewTitle("");
    if (q) onAttach(q.id);
  }

  return (
    <div>
      {/* Hidden field that the form actually validates against. */}
      <Form.Item name="quiz_id" rules={[{ required: true, message: "Pick a quiz or create a new one" }]} hidden>
        <Input />
      </Form.Item>
      <label className="block text-sm font-medium text-ink mb-1.5">Quiz</label>
      <div className="space-y-2">
        <Select<string>
          showSearch
          placeholder="Search quizzes by title..."
          optionFilterProp="label"
          value={form.getFieldValue("quiz_id") || undefined}
          onChange={(v) => onAttach(v)}
          options={(quizzes || []).map((q) => ({
            value: q.id,
            label: q.title,
            qcount: q.question_count,
          }))}
          optionRender={(o) => (
            <div className="flex items-center justify-between gap-2">
              <span className="truncate">{o.label}</span>
              <span className="text-xs text-ink-3 tabular-nums shrink-0">{(o.data as { qcount: number }).qcount} Q</span>
            </div>
          )}
          notFoundContent={(quizzes || []).length === 0 ? "No quizzes yet — create one below" : "No matches"}
          className="!w-full"
        />
        <div className="flex items-center gap-2">
          <Input
            placeholder="Create a new quiz — type a title"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            onPressEnter={doCreate}
            className="flex-1"
          />
          <Button type="default" loading={creating} disabled={!newTitle.trim()} onClick={doCreate} icon={<PlusOutlined />}>
            New quiz
          </Button>
        </div>
        <div className="text-[11px] text-ink-3">
          {mode === "create"
            ? "Pick or create a quiz, then save the lesson. You'll edit questions inline."
            : "Edits to the quiz are shared with any other lesson that links to it."}
        </div>
      </div>
    </div>
  );
}

/* ─── Settings tab ─────────────────────────────────────────────────────── */

function SettingsTab({ course, onChanged }: { course: LmsCourseDetail; onChanged: () => void }) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const { data: categories } = useQuery({
    queryKey: ["lms-categories"],
    queryFn: () => lmsApi.listCategories(),
    staleTime: 5 * 60_000,
  });

  // Cmd+S / Ctrl+S to save
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (dirty) save();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirty]);

  async function save() {
    try {
      const v = await form.validateFields();
      setSaving(true);
      await lmsApi.updateCourse(course.id, v);
      message.success("Saved");
      setDirty(false);
      onChanged();
    } catch (e) {
      const err = e as { errorFields?: unknown; message?: string };
      if (!err.errorFields) message.error(err.message || "Failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div className="bg-surface border border-line/70 rounded-xl pb-4">
        <Form
          form={form} layout="vertical" initialValues={course}
          onValuesChange={() => setDirty(true)}
        >
          <SettingsSection
            title="Basics"
            description="The essentials learners will see in the catalog."
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Form.Item name="title" label="Title" rules={[{ required: true }]} className="!mb-0"><Input /></Form.Item>
              <Form.Item name="category_id" label="Category" className="!mb-0">
                <Select allowClear options={(categories || []).map((c) => ({ value: c.id, label: c.name }))} placeholder="Uncategorized" />
              </Form.Item>
            </div>
            <Form.Item name="description" label="Description" className="!mb-0 !mt-4">
              <Input.TextArea rows={4} placeholder="What will learners take away from this course?" />
            </Form.Item>
          </SettingsSection>

          <SettingsSection
            title="Difficulty & duration"
            description="Help learners gauge what they're signing up for."
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Form.Item name="difficulty" label="Difficulty" className="!mb-0">
                <Select allowClear options={["beginner", "intermediate", "advanced"].map((d) => ({ value: d, label: d.charAt(0).toUpperCase() + d.slice(1) }))} placeholder="Unspecified" />
              </Form.Item>
              <Form.Item name="estimated_minutes" label="Estimated minutes" className="!mb-0">
                <InputNumber min={0} className="w-full" placeholder="e.g. 90" />
              </Form.Item>
            </div>
          </SettingsSection>

          <SettingsSection
            title="Grading & attempts"
            description="Quiz scoring rules and retry policy."
          >
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Form.Item name="pass_threshold_pct" label="Pass threshold %" className="!mb-0">
                <InputNumber min={0} max={100} className="w-full" />
              </Form.Item>
              <Form.Item name="max_attempts" label="Max attempts" className="!mb-0">
                <InputNumber min={1} max={20} className="w-full" />
              </Form.Item>
              <Form.Item name="cooldown_hours" label="Cooldown (hours)" className="!mb-0">
                <InputNumber min={0} className="w-full" />
              </Form.Item>
            </div>
          </SettingsSection>

          <SettingsSection
            title="Certificate"
            description="Auto-issue a completion certificate when a learner passes."
            last
          >
            <Form.Item name="issues_certificate" valuePropName="checked" className="!mb-0">
              <Switch />
            </Form.Item>
          </SettingsSection>
        </Form>
      </div>

      {/* Sticky bottom save bar */}
      <div
        className={`fixed bottom-0 inset-x-0 z-20 transition-all duration-200 ${
          dirty ? "translate-y-0 opacity-100" : "translate-y-4 opacity-0 pointer-events-none"
        }`}
      >
        <div className="max-w-6xl mx-auto px-6 pb-5">
          <div className="bg-gray-900 text-white dark:bg-surface-2 dark:text-ink dark:border dark:border-line rounded-xl shadow-lg flex items-center justify-between px-4 py-2.5">
            <span className="text-sm inline-flex items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
              You have unsaved changes
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={() => { form.resetFields(); setDirty(false); }}
                className="text-sm text-ink-3 hover:text-white px-3 py-1 rounded-md transition-colors"
              >
                Discard
              </button>
              <Button type="primary" loading={saving} onClick={save}>Save changes</Button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

function SettingsSection({
  title, description, children, last,
}: { title: string; description?: string; children: React.ReactNode; last?: boolean }) {
  return (
    <div className={`px-6 py-5 ${last ? "" : "border-b border-line"}`}>
      <div className="grid grid-cols-1 md:grid-cols-[220px_1fr] gap-6">
        <div>
          <h3 className="text-sm font-semibold text-ink tracking-tight">{title}</h3>
          {description && <p className="text-xs text-ink-2 mt-1 leading-relaxed">{description}</p>}
        </div>
        <div>{children}</div>
      </div>
    </div>
  );
}
