"use client";

import { useState } from "react";
import Link from "next/link";
import { Button, Input, Form, App } from "antd";
import { MailOutlined } from "@ant-design/icons";
import { api } from "@/lib/api";

export default function ForgotPasswordPage() {
  const { message } = App.useApp();
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  async function onFinish(values: { email: string }) {
    setSending(true);
    try {
      await api.post("/auth/forgot-password", { email: values.email.trim() });
      setSentTo(values.email.trim());
    } catch (e) {
      message.error((e as Error).message || "Couldn't send the reset link. Please try again.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4">
      <div className="w-full max-w-sm bg-surface border border-line rounded-lg shadow-sm p-8">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand-lockup.png" alt="Acme One" className="h-7 mb-6 dark:hidden" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand-lockup-dark.png" alt="Acme One" className="h-7 mb-6 hidden dark:block" />

        {sentTo ? (
          <div>
            <div className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-300 mb-4">
              <MailOutlined className="text-xl" />
            </div>
            <h1 className="text-xl font-semibold text-ink">Check your email</h1>
            <p className="text-sm text-ink-2 mt-2 leading-relaxed">
              If an account exists for <span className="text-ink font-medium break-all">{sentTo}</span>,
              we&apos;ve sent a link to reset the password. It expires in 60 minutes.
            </p>
            <p className="text-xs text-ink-3 mt-3">
              Nothing arrived? Check spam, or{" "}
              <button type="button" className="text-blue-600 dark:text-blue-400 hover:underline bg-transparent border-0 p-0 cursor-pointer"
                onClick={() => setSentTo(null)}>
                try again
              </button>.
            </p>
            <Link href="/login" className="block mt-6 text-sm text-blue-600 dark:text-blue-400 hover:underline">
              ← Back to sign in
            </Link>
          </div>
        ) : (
          <>
            <h1 className="text-xl font-semibold text-ink">Forgot password?</h1>
            <p className="text-sm text-ink-2 mt-1 mb-6">
              Enter your work email and we&apos;ll send you a link to choose a new password.
            </p>
            <Form layout="vertical" onFinish={onFinish}>
              <Form.Item
                name="email"
                label="Email"
                rules={[
                  { required: true, message: "Enter your email" },
                  { type: "email", message: "Enter a valid email" },
                ]}
              >
                <Input autoFocus autoComplete="email" />
              </Form.Item>
              <Button type="primary" htmlType="submit" block loading={sending}>
                Send reset link
              </Button>
            </Form>
            <Link href="/login" className="block mt-5 text-center text-sm text-blue-600 dark:text-blue-400 hover:underline">
              Back to sign in
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
