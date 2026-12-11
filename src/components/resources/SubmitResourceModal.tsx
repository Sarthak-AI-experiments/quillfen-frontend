"use client";

/** One modal, two doors (frozen plan): submit a resource to a Requirement.
 *  Door one fixes the resource (roster's Submit button) and picks the JD;
 *  door two fixes the JD ("From bench" on the Requirement) and picks a
 *  bench-ready resource. Either way it creates the identical submission the
 *  vendor flow creates — tailored CV included via resume_run_id. */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { App, Form, Modal, Radio, Select } from "antd";
import dayjs from "dayjs";

import { jdApi } from "@/lib/jds";
import { resourcesApi, type ResourceRow } from "@/lib/resources";

export function SubmitResourceModal({ resource, jdId, jdLabel, open, onClose, onDone }: {
  /** Door one: the resource is fixed, pick the Requirement. */
  resource?: ResourceRow | null;
  /** Door two: the Requirement is fixed, pick a resource. */
  jdId?: string | null;
  jdLabel?: string;
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [jdSearch, setJdSearch] = useState("");
  const pickedResourceId = Form.useWatch("resource_id", form);

  const jds = useQuery({
    queryKey: ["open-jds", jdSearch],
    queryFn: () => jdApi.search({ q: jdSearch || undefined, status: ["open"], limit: 20 }),
    enabled: open && !jdId,
  });
  const roster = useQuery({
    queryKey: ["resources", false],
    queryFn: () => resourcesApi.roster(false),
    enabled: open && !resource,
  });
  // Door two offers bench-ready people first, training after (labelled).
  const pickable = (roster.data || []).filter((r) => r.state === "bench" || r.state === "training");

  const effectiveResource = resource
    || pickable.find((r) => r.id === pickedResourceId)
    || null;
  const profile = useQuery({
    queryKey: ["resource-profile", effectiveResource?.id],
    queryFn: () => resourcesApi.profile(effectiveResource!.id),
    enabled: open && !!effectiveResource,
  });
  const runs = profile.data?.cv_runs || [];

  return (
    <Modal
      open={open}
      centered
      title={resource
        ? `Pitch ${resource.name} to a requirement`
        : `Add from bench${jdLabel ? ` — ${jdLabel}` : ""}`}
      okText="Send"
      onCancel={onClose}
      destroyOnHidden
      onOk={async () => {
        try {
          const v = await form.validateFields();
          const candidateId = resource?.candidate_id
            || pickable.find((r) => r.id === v.resource_id)?.candidate_id;
          await jdApi.createSubmission(jdId || v.jd_id, {
            candidate_id: candidateId!,
            resume_run_id: v.cv === "base" ? undefined : v.cv,
          });
          message.success("Submitted — it's in the Requirement's pipeline now");
          onDone();
        } catch (e) {
          const err = e as { errorFields?: unknown; message?: string };
          if (!err.errorFields) message.error(err.message || "Failed");
        }
      }}
    >
      <Form form={form} layout="vertical" preserve={false} initialValues={{ cv: "base" }}>
        {!jdId && (
          <Form.Item name="jd_id" label="Requirement" rules={[{ required: true }]}>
            <Select
              showSearch
              filterOption={false}
              onSearch={setJdSearch}
              placeholder="Search open requirements"
              options={(jds.data || []).map((j) => ({ value: j.id, label: `${j.code} — ${j.title}` }))}
            />
          </Form.Item>
        )}
        {!resource && (
          <Form.Item name="resource_id" label="Resource" rules={[{ required: true }]}>
            <Select
              showSearch
              optionFilterProp="label"
              placeholder="Bench-ready people first"
              options={pickable
                .sort((a, b) => (a.state === "bench" ? -1 : 1) - (b.state === "bench" ? -1 : 1))
                .map((r) => ({
                  value: r.id,
                  label: `${r.name}${r.tech_stack ? ` — ${r.tech_stack}` : ""}${r.state === "training" ? " · still in training" : ""}`,
                }))}
            />
          </Form.Item>
        )}
        <Form.Item name="cv" label="CV" rules={[{ required: true }]}>
          <Radio.Group className="flex flex-col gap-1.5">
            <Radio value="base">Base CV on file</Radio>
            {runs.map((r) => (
              <Radio key={r.id} value={r.id}>
                Tailored run · {dayjs(r.created_at).format("MMM D")}
                {r.score_pct != null ? ` · ${r.score_pct}%` : ""}
              </Radio>
            ))}
          </Radio.Group>
        </Form.Item>
        <div className="text-[12px] text-ink-3 -mt-2">
          Need a fresh one? <a href={effectiveResource ? `/admin/resume-analyzer?candidate=${effectiveResource.candidate_id}` : "/admin/resume-analyzer"}>Run the analyser</a> first, then submit.
        </div>
      </Form>
    </Modal>
  );
}
