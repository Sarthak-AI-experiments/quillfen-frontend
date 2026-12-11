"use client";

/** Holidays — the one piece of leave configuration that survived the Phase 2
 *  rebuild. The 19-field type editor, the L1/L2 workflow engine and the CSV
 *  import are gone: the policy is a constant now (1 PL/month, manager-or-HR
 *  approval), encoded in code, not in knobs. */
import { useState } from "react";
import {
  App, Button, Card, DatePicker, Form, Input, Modal, Popconfirm, Select, Switch, Table, Tag,
} from "antd";
import { PlusOutlined, DeleteOutlined } from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";

import { useRequirePermission, Can } from "@/lib/permissions";
import { leaveApi } from "@/lib/leave";
import type { Holiday } from "@/lib/types";

export default function HolidaysSettingsPage() {
  useRequirePermission("leaves", "view");
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [form] = Form.useForm();
  const [year, setYear] = useState(new Date().getFullYear());
  const { data, isLoading } = useQuery({
    queryKey: ["holidays-admin", year],
    queryFn: () => leaveApi.listHolidays(year),
  });

  async function submit() {
    try {
      const v = await form.validateFields();
      await leaveApi.createHoliday({
        name: v.name,
        date: (v.date as dayjs.Dayjs).format("YYYY-MM-DD"),
        optional: !!v.optional,
      });
      message.success("Saved");
      form.resetFields();
      setCreating(false);
      qc.invalidateQueries({ queryKey: ["holidays-admin", year] });
      qc.invalidateQueries({ queryKey: ["holidays", year] });
    } catch (e) {
      const err = e as { errorFields?: unknown; message?: string };
      if (!err.errorFields) message.error(err.message || "Failed");
    }
  }

  async function del(h: Holiday) {
    await leaveApi.deleteHoliday(h.id);
    qc.invalidateQueries({ queryKey: ["holidays-admin", year] });
    qc.invalidateQueries({ queryKey: ["holidays", year] });
  }

  return (
    <div className="p-4 md:p-6 max-w-4xl mx-auto">
      <Card
        title={<div className="flex items-center gap-2"><span>Holidays</span><Select size="small" value={year} onChange={setYear} options={[year - 1, year, year + 1].map((y) => ({ value: y, label: String(y) }))} className="!w-[90px]" /></div>}
        extra={
          <Can module="settings" action="edit">
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
              Add holiday
            </Button>
          </Can>
        }
      >
        <Table<Holiday>
          rowKey="id"
          loading={isLoading}
          dataSource={data || []}
          pagination={false}
          columns={[
            { title: "Date", dataIndex: "date", render: (d) => dayjs(d).format("ddd, MMM D, YYYY") },
            { title: "Name", dataIndex: "name" },
            {
              title: "Optional", dataIndex: "optional", width: 100,
              render: (b) => (b ? <Tag>Optional</Tag> : null),
            },
            {
              title: "", width: 60,
              render: (_, h) => (
                <Can module="settings" action="edit">
                  <Popconfirm title="Delete holiday?" onConfirm={() => del(h)}>
                    <Button type="text" danger icon={<DeleteOutlined />} />
                  </Popconfirm>
                </Can>
              ),
            },
          ]}
        />
        <div className="mt-2 text-[12px] text-ink-3">
          Only weekday holidays are listed — the rest fall on weekends. Non-optional holidays count as off days everywhere: attendance, leave day counts, and the sandwich rule. Optional holidays are informational.
        </div>
      </Card>
      <Modal open={creating} title="Add holiday" onCancel={() => setCreating(false)} onOk={submit} destroyOnHidden centered>
        <Form form={form} layout="vertical">
          <Form.Item name="name" label="Name" rules={[{ required: true }]}><Input /></Form.Item>
          <Form.Item name="date" label="Date" rules={[{ required: true }]}><DatePicker className="w-full" /></Form.Item>
          <Form.Item name="optional" label="Optional" valuePropName="checked"><Switch /></Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
