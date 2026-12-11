"use client";
/**
 * Activities an employee adds to their own month by hand. Listed apart from
 * module data and tagged "Added by employee" so a reviewer can always tell the
 * two apart. Add / edit / delete only while the month's report is with the
 * employee — the API enforces it; `editable` just hides the buttons.
 */
import { useState } from "react";
import { App, Button, DatePicker, Form, Input, Modal, Select, Upload } from "antd";
import { DeleteOutlined, EditOutlined, LinkOutlined, PaperClipOutlined, PlusOutlined, UploadOutlined } from "@ant-design/icons";
import dayjs, { type Dayjs } from "dayjs";
import { uploadFileToS3 } from "@/lib/uploads";
import { CATEGORY_LABEL, workReportsApi, type WRActivity, type WRActivityIn } from "@/lib/workReports";

export function AddedTag() {
  return <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[10.5px] font-medium uppercase tracking-wide bg-teal-500/10 text-teal-700 dark:text-teal-300 ring-1 ring-inset ring-teal-600/20 whitespace-nowrap">Added by employee</span>;
}

export function ManualActivities({ month, items, editable, onChanged, empty }: {
  month: string;              // YYYY-MM
  items: WRActivity[];
  editable: boolean;
  onChanged: () => void;
  empty?: string;
}) {
  const { message, modal } = App.useApp();
  const [editing, setEditing] = useState<WRActivity | "new" | null>(null);

  const remove = (a: WRActivity) => modal.confirm({
    title: `Delete “${a.title}”?`, okText: "Delete", okButtonProps: { danger: true },
    onOk: async () => {
      try { await workReportsApi.deleteActivity(a.id); message.success("Deleted"); onChanged(); }
      catch (e) { message.error((e as Error).message); }
    },
  });
  const openFile = async (a: WRActivity) => {
    try { window.open((await workReportsApi.attachmentUrl(a.id)).url, "_blank", "noopener"); }
    catch (e) { message.error((e as Error).message); }
  };

  return (
    <div>
      {items.length === 0 ? (
        <div className="px-4 py-3 text-[13px] text-ink-2">{empty ?? "Nothing added. Use Add activity for work the modules don't capture — a client call, research, a presentation."}</div>
      ) : (
        <ul className="divide-y divide-line">
          {items.map((a) => (
            <li key={a.id} className="px-4 py-2.5 flex gap-3">
              <span className="tabular-nums text-[13px] text-ink-2 w-[84px] shrink-0">{dayjs(a.date).format("ddd D MMM")}</span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-ink">{a.title}</span>
                  <span className="text-[12px] text-ink-2">{CATEGORY_LABEL[a.category] ?? a.category}{a.project_name ? ` · ${a.project_name}` : ""}</span>
                  <AddedTag />
                </div>
                <div className="text-[12.5px] text-ink-2 whitespace-pre-wrap mt-0.5">{a.description}</div>
                <div className="flex flex-wrap gap-3 mt-1 text-[12px]">
                  {a.link_url && <a href={a.link_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1"><LinkOutlined />{a.link_url.replace(/^https?:\/\//, "").slice(0, 60)}</a>}
                  {a.has_attachment && <button type="button" onClick={() => openFile(a)} className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400"><PaperClipOutlined />{a.attachment_name || "Attachment"}</button>}
                  <span className="text-ink-2 text-[12px]">added {dayjs(a.created_at).format("D MMM, HH:mm")}{a.updated_at && dayjs(a.updated_at).diff(dayjs(a.created_at), "second") > 5 ? ` · edited ${dayjs(a.updated_at).format("D MMM, HH:mm")}` : ""}</span>
                </div>
              </div>
              {editable && (
                <span className="flex items-start gap-1 shrink-0">
                  <Button size="small" type="text" icon={<EditOutlined />} aria-label="Edit" onClick={() => setEditing(a)} />
                  <Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label="Delete" onClick={() => remove(a)} />
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {editable && <div className="px-4 py-2.5 border-t border-line"><Button icon={<PlusOutlined />} onClick={() => setEditing("new")}>Add activity</Button></div>}
      {editing && <ActivityModal month={month} activity={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); onChanged(); }} />}
    </div>
  );
}

function ActivityModal({ month, activity, onClose, onSaved }: { month: string; activity: WRActivity | null; onClose: () => void; onSaved: () => void }) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const [file, setFile] = useState<{ key: string; name: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dropFile, setDropFile] = useState(false);
  const start = dayjs(`${month}-01`);
  // Default date: today when it falls in this month, otherwise the month's last day.
  const defaultDate = dayjs().isSame(start, "month") ? dayjs() : start.endOf("month");

  const save = async () => {
    const v = await form.validateFields();
    const body: WRActivityIn = {
      activity_date: (v.activity_date as Dayjs).format("YYYY-MM-DD"), title: v.title, description: v.description,
      category: v.category, project_name: v.project_name || null, link_url: v.link_url || null,
      attachment_key: file?.key ?? null, attachment_name: file?.name ?? null, remove_attachment: dropFile && !file,
    };
    setSaving(true);
    try {
      if (activity) await workReportsApi.editActivity(activity.id, body); else await workReportsApi.addActivity(body);
      message.success(activity ? "Activity updated" : "Activity added to your report");
      onSaved();
    } catch (e) { message.error((e as Error).message); } finally { setSaving(false); }
  };

  return (
    <Modal open title={activity ? "Edit activity" : "Add activity"} okText={activity ? "Save" : "Add"} onOk={save} confirmLoading={saving} onCancel={onClose} destroyOnClose width={560}>
      <div className="text-[12px] text-ink-3 -mt-1 mb-3">For work the modules don&apos;t capture. It shows on your {start.format("MMMM")} report marked “Added by employee”.</div>
      <Form form={form} layout="vertical" requiredMark="optional" initialValues={activity ? {
        title: activity.title, description: activity.description, category: activity.category, project_name: activity.project_name,
        link_url: activity.link_url, activity_date: dayjs(activity.date),
      } : { category: "development", activity_date: defaultDate }}>
        <Form.Item name="title" label="Activity title" rules={[{ required: true, whitespace: true, message: "Give it a short title" }, { max: 200 }]}>
          <Input placeholder="e.g. Client kickoff call with Nimbus" />
        </Form.Item>
        <Form.Item name="description" label="Work description" rules={[{ required: true, whitespace: true, message: "Describe the work" }, { max: 4000 }]}>
          <Input.TextArea autoSize={{ minRows: 3, maxRows: 8 }} placeholder="What you did, and anything a reviewer should know." />
        </Form.Item>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3">
          <Form.Item name="activity_date" label="Date" rules={[{ required: true }]}>
            <DatePicker className="w-full" format="D MMM YYYY" allowClear={false}
              disabledDate={(d) => d.isBefore(start, "day") || d.isAfter(start.endOf("month"), "day") || d.isAfter(dayjs(), "day")} />
          </Form.Item>
          <Form.Item name="category" label="Category" rules={[{ required: true }]}>
            <Select options={Object.entries(CATEGORY_LABEL).map(([value, label]) => ({ value, label }))} />
          </Form.Item>
        </div>
        <Form.Item name="project_name" label="Project" rules={[{ max: 200 }]}>
          <Input placeholder="Optional" />
        </Form.Item>
        <Form.Item name="link_url" label="Supporting link" rules={[{ type: "url", message: "Enter a full link starting with https://" }, { max: 1000 }]}>
          <Input placeholder="Optional — https://…" />
        </Form.Item>
        <Form.Item label="Attachment" className="!mb-0" extra={activity?.has_attachment && !file ? (dropFile
          ? <span>The current file will be removed. <button type="button" className="underline" onClick={() => setDropFile(false)}>Keep it</button></span>
          : <span>Current: {activity.attachment_name || "file"} — a new upload replaces it. <button type="button" className="underline" onClick={() => setDropFile(true)}>Remove</button></span>) : undefined}>
          <Upload maxCount={1} showUploadList={false} beforeUpload={async (f) => {
            setUploading(true);
            try { setFile({ key: await uploadFileToS3(f), name: f.name }); }
            catch { message.error("Couldn't upload the file — file storage isn't reachable. Add a link instead."); }
            finally { setUploading(false); }
            return false;
          }}>
            <Button icon={<UploadOutlined />} loading={uploading}>{file ? "Replace file" : "Attach a file"}</Button>
          </Upload>
          {file && <span className="ml-2 text-[12px] text-ink-2"><PaperClipOutlined /> {file.name}</span>}
        </Form.Item>
      </Form>
    </Modal>
  );
}
