"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button, Input, Form, App } from "antd";
import { CheckCircleFilled } from "@ant-design/icons";
import { api } from "@/lib/api";

interface VerifyOut { email: string; name: string; expires_at: string }

function AcceptInner() {
  const router = useRouter();
  const params = useSearchParams();
  const { message } = App.useApp();
  const token = params.get("token") || "";

  const [verifying, setVerifying] = useState(true);
  const [info, setInfo] = useState<VerifyOut | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!token) { setError("Missing invite token."); setVerifying(false); return; }
    let cancelled = false;
    (async () => {
      try {
        const out = await api.post<VerifyOut>("/users/invite/verify", { token });
        if (!cancelled) setInfo(out);
      } catch (e) {
        if (!cancelled) setError((e as Error).message || "This invite link is no longer valid.");
      } finally {
        if (!cancelled) setVerifying(false);
      }
    })();
    return () => { cancelled = true; };
  }, [token]);

  async function onFinish(values: { password: string; confirm: string }) {
    if (values.password !== values.confirm) {
      message.error("Passwords don't match.");
      return;
    }
    setSubmitting(true);
    try {
      await api.post("/users/invite/accept", { token, new_password: values.password });
      setDone(true);
    } catch (e) {
      message.error((e as Error).message || "Couldn't set your password.");
    } finally {
      setSubmitting(false);
    }
  }

  if (verifying) {
    return (
      <Shell>
        <div className="space-y-3">
          <div className="skeleton h-4 w-1/2" />
          <div className="skeleton h-3 w-2/3" />
          <div className="skeleton h-10" />
          <div className="skeleton h-10" />
        </div>
      </Shell>
    );
  }

  if (error || !info) {
    return (
      <Shell>
        <div className="text-center py-2">
          <h1 className="text-xl font-semibold tracking-tight text-ink">Invite link issue</h1>
          <p className="text-sm text-ink-2 mt-2 leading-relaxed">{error || "This invite isn't valid."}</p>
          <div className="mt-5">
            <Button type="primary" onClick={() => router.push("/login")}>Go to sign in</Button>
          </div>
        </div>
      </Shell>
    );
  }

  if (done) {
    return (
      <Shell>
        <div className="text-center py-2">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400 mb-4">
            <CheckCircleFilled className="text-2xl" />
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">You're set up</h1>
          <p className="text-sm text-ink-2 mt-2">Sign in with your new password to get started.</p>
          <div className="mt-5">
            <Button type="primary" block onClick={() => router.push("/login")}>Sign in</Button>
          </div>
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="mb-5">
        <div className="text-[11px] uppercase tracking-wider text-ink-3 font-medium">Welcome</div>
        <h1 className="text-xl font-semibold tracking-tight text-ink mt-0.5">{info.name}</h1>
        <p className="text-sm text-ink-2 mt-1">
          You've been invited to <span className="text-ink font-medium">Acme One</span> as
          {" "}<span className="text-ink font-mono text-xs">{info.email}</span>.
          Set a password to finish setting up your account.
        </p>
      </div>
      <Form layout="vertical" onFinish={onFinish}>
        <Form.Item
          name="password" label="New password"
          rules={[{ required: true, min: 8, message: "At least 8 characters." }]}
        >
          <Input.Password autoFocus placeholder="Min 8 characters" />
        </Form.Item>
        <Form.Item
          name="confirm" label="Confirm password"
          dependencies={["password"]}
          rules={[
            { required: true, message: "Confirm your password." },
            ({ getFieldValue }) => ({
              validator(_, value) {
                if (!value || getFieldValue("password") === value) return Promise.resolve();
                return Promise.reject(new Error("Passwords don't match."));
              },
            }),
          ]}
        >
          <Input.Password placeholder="Repeat your password" />
        </Form.Item>
        <Button type="primary" htmlType="submit" block loading={submitting}>
          Set password &amp; continue
        </Button>
      </Form>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-sm bg-surface rounded-xl border border-line shadow-sm p-7">
        {children}
      </div>
    </div>
  );
}

export default function AcceptInvitePage() {
  return (
    <Suspense fallback={null}>
      <AcceptInner />
    </Suspense>
  );
}
