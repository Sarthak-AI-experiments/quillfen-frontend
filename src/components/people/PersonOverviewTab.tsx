"use client";

/**
 * Overview tab — contact, employment, identity (masked), education.
 *
 * Edit-in-place is intentionally limited to common fields; deeper edits
 * (password reset, profile change) live on the Access tab to keep this
 * surface focused on "the human facts about this person."
 */
import { useMemo, useState } from "react";
import { App, Button, Card, DatePicker, Dropdown, Form, Input, Select, Tag, Tooltip } from "antd";
import { api } from "@/lib/api";
import { EditOutlined, EyeOutlined, SaveOutlined, CloseOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { useQuery } from "@tanstack/react-query";
import { orgApi } from "@/lib/org";
import { peopleApi, EDUCATION_SLOT_LABELS, type EducationSlot, type PersonOut } from "@/lib/people";

interface Props {
  person: PersonOut;
  onChanged: () => void;
}

export function PersonOverviewTab({ person, onChanged }: Props) {
  const { message } = App.useApp();
  const [editing, setEditing] = useState(false);
  const [revealing, setRevealing] = useState(false);
  const [identityRevealed, setIdentityRevealed] = useState<{
    aadhaar?: string | null;
    pan?: string | null;
  } | null>(null);
  const [form] = Form.useForm();

  async function saveOverview() {
    let values: any;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    try {
      // Predefined lists: names resolve to ids; the server writes the
      // display text through, so every reader sees the canonical spelling.
      const deptId = (orgDepts.data || []).find((d) => d.name === values.department)?.id || "";
      const desigId = (desigs.data || []).find((g) => g.name === values.designation)?.id || "";
      await peopleApi.patch(person.id, {
        name: values.name,
        department_id: deptId,
        designation_id: desigId,
        phone: values.phone ?? null,
        date_of_birth: values.date_of_birth
          ? values.date_of_birth.format("YYYY-MM-DD")
          : null,
        gender: values.gender ?? null,
        hire_date: values.hire_date ? values.hire_date.format("YYYY-MM-DD") : null,
      });
      message.success("Saved");
      setEditing(false);
      onChanged();
    } catch (e) {
      message.error((e as Error).message);
    }
  }

  async function revealIdentity() {
    setRevealing(true);
    try {
      const result = await peopleApi.revealIdentity(person.id);
      setIdentityRevealed({ aadhaar: result.aadhaar, pan: result.pan });
      message.success("Identity revealed (logged for compliance)");
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setRevealing(false);
    }
  }

  const orgDepts = useQuery({ queryKey: ["org-depts"], queryFn: orgApi.departments, staleTime: 60_000 });
  const desigs = useQuery({ queryKey: ["org-desigs"], queryFn: orgApi.designations, staleTime: 60_000 });

  const initial = useMemo(
    () => ({
      name: person.name,
      designation: person.designation ?? undefined,
      department: person.department ?? undefined,
      phone: person.phone ?? undefined,
      date_of_birth: person.date_of_birth ? dayjs(person.date_of_birth) : undefined,
      gender: person.gender ?? undefined,
      hire_date: person.hire_date ? dayjs(person.hire_date) : undefined,
    }),
    [person],
  );

  if (editing) {
    return (
      <Card
        title="Edit overview"
        extra={
          <div className="flex gap-2">
            <Button icon={<CloseOutlined />} onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button type="primary" icon={<SaveOutlined />} onClick={saveOverview}>
              Save
            </Button>
          </div>
        }
      >
        <Form form={form} layout="vertical" initialValues={initial}>
          <div className="grid grid-cols-2 gap-3">
            <Form.Item name="name" label="Name" rules={[{ required: true }]}>
              <Input />
            </Form.Item>
            <Form.Item name="designation" label="Designation">
              <Select allowClear showSearch optionFilterProp="label"
                options={(desigs.data || []).filter((g) => g.active).map((g) => ({ value: g.name, label: g.name }))} />
            </Form.Item>
            <Form.Item name="department" label="Department">
              <Select allowClear showSearch optionFilterProp="label"
                options={(orgDepts.data || []).filter((d) => d.active).map((d) => ({ value: d.name, label: d.name }))} />
            </Form.Item>
            <Form.Item name="phone" label="Phone">
              <Input />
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
          </div>
        </Form>
      </Card>
    );
  }

  const aadhaarDisplay = identityRevealed?.aadhaar ?? person.aadhaar;
  const panDisplay = identityRevealed?.pan ?? person.pan;

  // People -> Resources: pre-fill the bench entry instead of retyping
  // someone we already employ. Idempotent server-side (409 when cloned).
  async function addToResources(state: "training" | "bench") {
    try {
      const chk = await api.get<{ already: { state: string } | null;
        matches: { id: string; name: string }[] }>(`/resources/clone-check?user_id=${person.id}`);
      if (chk.already) {
        message.info(`Already in Resources (${chk.already.state})`);
        return;
      }
      const link = chk.matches[0]?.id;   // hired through the pipeline — link, don't twin
      const r = await api.post<{ state: string; linked: boolean }>("/resources/clone-from-person", {
        user_id: person.id, state, link_candidate_id: link,
      });
      message.success(`${person.name} added to Resources — ${r.state}${r.linked ? " (linked to their candidate record)" : ""}`);
    } catch (e) { message.error((e as Error).message); }
  }

  return (
    <div className="space-y-3">
      <div className="flex justify-end gap-2">
        <Dropdown
          menu={{
            items: [
              { key: "training", label: "Start in Training" },
              { key: "bench", label: "Straight to Bench" },
            ],
            onClick: ({ key }) => void addToResources(key as "training" | "bench"),
          }}
        >
          <Button>Add to Resources</Button>
        </Dropdown>
        <Button icon={<EditOutlined />} onClick={() => setEditing(true)}>
          Edit overview
        </Button>
      </div>

      <Card title="Contact">
        <DefList
          items={[
            ["Phone", person.phone],
            ["Email", person.email],
            ["Date of birth", person.date_of_birth ? new Date(person.date_of_birth).toLocaleDateString() : null],
            ["Gender", person.gender ?? null],
          ]}
        />
      </Card>

      <Card title="Employment">
        <DefList
          items={[
            ["Designation", person.designation],
            ["Department", person.department],
            ["Hire date", person.hire_date ? new Date(person.hire_date).toLocaleDateString() : null],
            ["Onboarding completed", person.onboarding_completed_at ? new Date(person.onboarding_completed_at).toLocaleString() : null],
            ["Exit date", person.exit_date ? new Date(person.exit_date).toLocaleDateString() : null],
            ["Exit reason", person.exit_reason ?? null],
          ]}
        />
      </Card>

      <Card
        title={
          <span className="inline-flex items-center gap-2">
            Identity
            <Tooltip title="Stored encrypted at rest. Default view is masked; full numbers are admin-only and audit-logged.">
              <span className="text-ink-3 text-xs">(masked)</span>
            </Tooltip>
          </span>
        }
        extra={
          (person.aadhaar_present || person.pan_present) ? (
            <Button
              size="small"
              icon={<EyeOutlined />}
              onClick={revealIdentity}
              loading={revealing}
              disabled={!!identityRevealed}
            >
              {identityRevealed ? "Revealed" : "Reveal full"}
            </Button>
          ) : null
        }
      >
        <DefList
          items={[
            ["Aadhaar", aadhaarDisplay],
            ["PAN", panDisplay],
          ]}
          mono
        />
        {!person.aadhaar_present && !person.pan_present && (
          <div className="text-xs text-ink-3 mt-2">
            No identity documents on file yet.
          </div>
        )}
      </Card>

      <Card title="Education">
        <div className="space-y-2">
          {(["ssc", "hsc", "ug", "pg"] as EducationSlot[]).map((slot) => {
            const r = person.education[slot];
            if (!r || (!r.institution && !r.degree && !r.field_of_study && !r.grade)) {
              return (
                <div key={slot} className="flex items-center justify-between text-sm">
                  <span className="font-medium text-ink-2">
                    {EDUCATION_SLOT_LABELS[slot]}
                  </span>
                  <span className="text-ink-3">—</span>
                </div>
              );
            }
            return (
              <div key={slot} className="text-sm">
                <div className="font-medium text-ink">
                  {EDUCATION_SLOT_LABELS[slot]}
                </div>
                <div className="text-ink-2">
                  {[r.degree, r.field_of_study].filter(Boolean).join(" · ")}
                </div>
                <div className="text-ink-2 text-xs">
                  {[
                    r.institution,
                    r.board_or_university,
                    (r.start_year || r.end_year) && `${r.start_year ?? "?"}–${r.end_year ?? "?"}`,
                    r.grade,
                  ].filter(Boolean).join(" · ")}
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}

function DefList({ items, mono }: { items: [string, React.ReactNode][]; mono?: boolean }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2">
      {items.map(([k, v]) => (
        <div key={k} className="flex items-center justify-between sm:justify-start sm:gap-3 text-sm">
          <span className="text-ink-2 min-w-[120px]">{k}</span>
          <span className={mono ? "font-mono text-ink" : "text-ink"}>
            {v || <span className="text-ink-3">—</span>}
          </span>
        </div>
      ))}
    </div>
  );
}
