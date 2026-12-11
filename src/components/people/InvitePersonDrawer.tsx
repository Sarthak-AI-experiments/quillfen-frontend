"use client";

/**
 * Unified "Invite person" drawer.
 *
 * Wraps POST /people. Replaces the bare-bones onboarding-invite modal which
 * collected only name + email + role. Adds structured fields HR has been
 * asking for: designation, phone, DOB, Aadhaar, PAN, plus the four education
 * slots (10th / 12th / UG / PG).
 *
 * Designed as a drawer rather than a modal because the form is long enough
 * to deserve its own surface — and the side-drawer pattern matches the
 * candidate-detail drawer already used on /admin/onboarding.
 */
import { useEffect, useMemo, useState } from "react";
import {
  Drawer,
  Form,
  Input,
  Select,
  DatePicker,
  Button,
  Switch,
  App,
  Divider,
  Collapse,
  Tooltip,
} from "antd";
import { InfoCircleOutlined } from "@ant-design/icons";
import dayjs, { Dayjs } from "dayjs";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { peopleApi, EDUCATION_SLOT_LABELS } from "@/lib/people";
import { projectApi } from "@/lib/timesheets";
import type { EducationIn, EducationSlot } from "@/lib/people";
import type { ProfileSummary } from "@/lib/types";
import { orgApi } from "@/lib/org";

type EducationFormSlot = {
  institution?: string;
  board_or_university?: string;
  degree?: string;
  field_of_study?: string;
  start_year?: number;
  end_year?: number;
  grade?: string;
};

type FormValues = {
  email: string;
  name: string;
  project_ids?: string[];
  designation?: string;
  department?: string;
  phone?: string;
  date_of_birth?: Dayjs;
  gender?: "male" | "female" | "other";
  hire_date?: Dayjs;
  manager_id?: string;
  secondary_manager_id?: string;
  aadhaar?: string;
  pan?: string;
  skip_onboarding?: boolean;
  send_invite?: boolean;
  role_title?: string;
  profile_id?: string;
  ssc?: EducationFormSlot;
  hsc?: EducationFormSlot;
  ug?: EducationFormSlot;
  pg?: EducationFormSlot;
};

interface Props {
  open: boolean;
  onClose: () => void;
  onCreated?: (personId: string) => void;
  /** Optional: pass the current user list so manager dropdowns work without
   *  a separate fetch. If omitted, the drawer hides the manager pickers. */
  managers?: { id: string; name: string; email: string }[];
}

const EDU_SLOTS: EducationSlot[] = ["ssc", "hsc", "ug", "pg"];

function pickEducation(v: EducationFormSlot | undefined): EducationIn | null {
  if (!v) return null;
  // Skip empty slots so we don't create rows that have no information.
  const hasAnything =
    v.institution || v.board_or_university || v.degree || v.field_of_study ||
    v.start_year != null || v.end_year != null || v.grade;
  if (!hasAnything) return null;
  return {
    institution: v.institution ?? null,
    board_or_university: v.board_or_university ?? null,
    degree: v.degree ?? null,
    field_of_study: v.field_of_study ?? null,
    start_year: v.start_year ?? null,
    end_year: v.end_year ?? null,
    grade: v.grade ?? null,
  };
}

export function InvitePersonDrawer({ open, onClose, onCreated, managers }: Props) {
  const { message } = App.useApp();
  const [form] = Form.useForm<FormValues>();
  const projects = useQuery({ queryKey: ["projects", "active"], queryFn: () => projectApi.list({ status: "active" }), enabled: open, staleTime: 60_000 });
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) form.resetFields();
  }, [open, form]);

  const orgDepts = useQuery({ queryKey: ["org-depts"], queryFn: orgApi.departments, staleTime: 60_000 });
  const desigs = useQuery({ queryKey: ["org-desigs"], queryFn: orgApi.designations, staleTime: 60_000 });

  // Profiles (roles) to assign at invite time — e.g. Administrator, Manager.
  const { data: profiles } = useQuery({
    queryKey: ["profiles"],
    queryFn: () => api.get<ProfileSummary[]>("/permissions/profiles"),
    enabled: open,
    staleTime: 5 * 60_000,
  });

  const managerOptions = useMemo(
    () =>
      (managers || []).map((u) => ({
        value: u.id,
        label: `${u.name} · ${u.email}`,
      })),
    [managers],
  );

  async function submit() {
    let values: FormValues;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    setSubmitting(true);
    try {
      const person = await peopleApi.create({
        email: values.email.trim().toLowerCase(),
        name: values.name.trim(),
        designation: values.designation ?? null,
        department: values.department ?? null,
        department_id: (orgDepts.data || []).find((d) => d.name === values.department)?.id || null,
        designation_id: (desigs.data || []).find((g) => g.name === values.designation)?.id || null,
        phone: values.phone ?? null,
        date_of_birth: values.date_of_birth
          ? values.date_of_birth.format("YYYY-MM-DD")
          : null,
        gender: values.gender ?? null,
        hire_date: values.hire_date
          ? values.hire_date.format("YYYY-MM-DD")
          : null,
        manager_id: values.manager_id ?? null,
        secondary_manager_id: values.secondary_manager_id ?? null,
        aadhaar: values.aadhaar?.trim() || null,
        pan: values.pan?.trim().toUpperCase() || null,
        role_title: values.role_title || values.designation || null,
        profile_id: values.profile_id ?? null,
        skip_onboarding: !!values.skip_onboarding,
        project_ids: values.project_ids ?? [],
        send_invite: values.send_invite ?? true,
        ssc: pickEducation(values.ssc),
        hsc: pickEducation(values.hsc),
        ug: pickEducation(values.ug),
        pg: pickEducation(values.pg),
      });
      message.success(`Created ${person.name}`);
      onCreated?.(person.id);
      onClose();
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={720}
      title="Invite person"
      footer={
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="primary" loading={submitting} onClick={submit}>
            Send invite
          </Button>
        </div>
      }
    >
      <Form
        form={form}
        layout="vertical"
        initialValues={{ send_invite: true, skip_onboarding: false }}
      >
        <div className="grid grid-cols-2 gap-3">
          <Form.Item
            name="name"
            label="Full name"
            rules={[{ required: true, message: "Name is required" }]}
          >
            <Input placeholder="Nikita Sharma" />
          </Form.Item>
          <Form.Item
            name="email"
            label="Work email"
            rules={[
              { required: true, message: "Email is required" },
              { type: "email", message: "Invalid email" },
            ]}
          >
            <Input placeholder="nikita@example.com" />
          </Form.Item>

          <Form.Item name="designation" label="Designation">
            {/* replaced input below */}
            <Input placeholder="SDE 2" />
          </Form.Item>
          <Form.Item name="department" label="Department">
            <Input placeholder="Engineering" />
          </Form.Item>

          <Form.Item name="phone" label="Phone">
            <Input placeholder="+91 98XXXXXXXX" />
          </Form.Item>
          <Form.Item name="date_of_birth" label="Date of birth">
            <DatePicker style={{ width: "100%" }} />
          </Form.Item>

          <Form.Item name="gender" label="Gender">
            <Select
              allowClear
              options={[
                { value: "male", label: "Male" },
                { value: "female", label: "Female" },
                { value: "other", label: "Other" },
              ]}
            />
          </Form.Item>
          <Form.Item name="hire_date" label="Hire date">
            <DatePicker style={{ width: "100%" }} />
          </Form.Item>
          <Form.Item name="project_ids" label="Projects" extra="Placed on these projects now, so their first timesheet is not empty. Projects can be changed later from the Projects page.">
            <Select mode="multiple" allowClear showSearch optionFilterProp="label" placeholder="Pick the projects they will log time to"
              options={(projects.data || []).map((p) => ({ value: p.id, label: `${p.name} (${p.code})` }))} />
          </Form.Item>

          {managerOptions.length > 0 && (
            <>
              <Form.Item name="manager_id" label="Reporting manager">
                <Select
                  allowClear
                  showSearch
                  filterOption={(input, opt) =>
                    (opt?.label as string).toLowerCase().includes(input.toLowerCase())
                  }
                  options={managerOptions}
                />
              </Form.Item>
              <Form.Item name="secondary_manager_id" label="Secondary manager">
                <Select
                  allowClear
                  showSearch
                  filterOption={(input, opt) =>
                    (opt?.label as string).toLowerCase().includes(input.toLowerCase())
                  }
                  options={managerOptions}
                />
              </Form.Item>
            </>
          )}

          <Form.Item
            name="profile_id"
            label="Role / Profile"
            tooltip="Permission profile this person gets — e.g. Administrator, Manager. Controls what they can access."
          >
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder="Select a role (e.g. Administrator)"
              // "Candidate" is the candidate-portal login profile — recruiting
              // candidates are a separate module, never invited as People.
              options={(profiles ?? []).filter((p) => p.name !== "Candidate").map((p) => ({ value: p.id, label: p.name }))}
            />
          </Form.Item>
          <Form.Item name="role_title" label="Role title (for invite letter)">
            <Input placeholder="Defaults to Designation" />
          </Form.Item>
          <Form.Item name="skip_onboarding" label="Skip onboarding flow" valuePropName="checked">
            <span data-tour="invite-skip"><Switch /></span>
          </Form.Item>
        </div>

        <Divider orientation="left" style={{ marginTop: 8 }}>
          Identity
          <Tooltip title="Stored encrypted. Last 4 digits visible by default; full number requires elevated access.">
            <InfoCircleOutlined style={{ marginLeft: 6, color: "#888" }} />
          </Tooltip>
        </Divider>

        <div data-tour="invite-identity" className="grid grid-cols-2 gap-3">
          <Form.Item
            name="aadhaar"
            label="Aadhaar number"
            tooltip="12 digits. Spaces or hyphens are stripped."
            rules={[
              {
                pattern: /^[\s\-0-9]*$/,
                message: "Aadhaar should be digits only",
              },
            ]}
          >
            <Input placeholder="XXXX XXXX XXXX" />
          </Form.Item>
          <Form.Item
            name="pan"
            label="PAN"
            tooltip="Format: 5 letters + 4 digits + 1 letter, e.g. ABCDE1234F."
            rules={[
              {
                pattern: /^[a-zA-Z0-9]*$/,
                message: "PAN: letters + digits only",
              },
            ]}
          >
            <Input placeholder="ABCDE1234F" />
          </Form.Item>
        </div>

        <Divider orientation="left">Education</Divider>

        <div data-tour="invite-education">
          <Collapse
            ghost
            items={EDU_SLOTS.map((slot) => ({
              key: slot,
              label: EDUCATION_SLOT_LABELS[slot],
              children: <EducationSlotFields slot={slot} />,
            }))}
          />
        </div>

        <Divider />

        <Form.Item
          name="send_invite"
          valuePropName="checked"
          tooltip="When checked, the person gets an email with a link to set their password and start uploading documents."
        >
          <Switch /> <span className="ml-2">Send welcome email</span>
        </Form.Item>
      </Form>
    </Drawer>
  );
}

function EducationSlotFields({ slot }: { slot: EducationSlot }) {
  const isHigherEd = slot === "ug" || slot === "pg";
  return (
    <div className="grid grid-cols-2 gap-3">
      <Form.Item name={[slot, "institution"]} label="Institution / school">
        <Input placeholder={isHigherEd ? "IIT Delhi" : "DPS R.K. Puram"} />
      </Form.Item>
      <Form.Item
        name={[slot, "board_or_university"]}
        label={isHigherEd ? "University" : "Board"}
      >
        <Input placeholder={isHigherEd ? "Delhi University" : "CBSE"} />
      </Form.Item>
      {isHigherEd && (
        <>
          <Form.Item name={[slot, "degree"]} label="Degree">
            <Input placeholder={slot === "ug" ? "B.Tech" : "M.Tech"} />
          </Form.Item>
          <Form.Item name={[slot, "field_of_study"]} label="Field of study">
            <Input placeholder="Computer Science" />
          </Form.Item>
        </>
      )}
      <Form.Item name={[slot, "start_year"]} label="Start year">
        <Input type="number" placeholder="2018" min={1900} max={2100} />
      </Form.Item>
      <Form.Item name={[slot, "end_year"]} label="End year">
        <Input type="number" placeholder="2022" min={1900} max={2100} />
      </Form.Item>
      <Form.Item name={[slot, "grade"]} label="Grade / %">
        <Input placeholder={isHigherEd ? "8.5 CGPA" : "92 %"} />
      </Form.Item>
    </div>
  );
}
