"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Button, Input, Form, App } from "antd";
import { CheckCircleFilled } from "@ant-design/icons";
import { api } from "@/lib/api";

function ResetInner() {
  const router = useRouter();
  const params = useSearchParams();
  const { message } = App.useApp();
  const token = params.get("token") || "";

  const [verifying, setVerifying] = useState(true);
  const [email, setEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!token) { setError("This reset link is incomplete. Request a new one."); setVerifying(false); return; }
    let cancelled = false;
    (async () => {
      try {
        const out = await api.post<{ email: string }>("/auth/reset-password/verify", { token });
        if (!cancelled) setEmail(out.email);
      } catch (e) {
        if (!cancelled) setError((e as Error).message || "This reset link is invalid or has expired.");
      } finally {
        if (!cancelled) setVerifying(false);
      }
    })();
    return () => { cancelled = true; };
  }, [token]);

  async function onFinish(values: { password: string }) {
    setSubmitting(true);
    try {
      await api.post("/auth/reset-password", { token, new_password: values.password });
      setDone(true);
    } catch (e) {
      const msg = (e as Error).message || "Couldn't reset your password.";
      // A link that died in the meantime: show the expired state, not a toast.
      if (msg.includes("expired")) setError(msg);
      else message.error(msg);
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

  if (done) {
    return (
      <Shell>
        <div className="text-center py-2">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400 mb-4">
            <CheckCircleFilled className="text-2xl" />
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Password changed</h1>
          <p className="text-sm text-ink-2 mt-2">
            Sign in with your new password. You&apos;ve been signed out on your other devices.
          </p>
          <div className="mt-5">
            <Button type="primary" block onClick={() => router.push("/login")}>Sign in</Button>
          </div>
        </div>
      </Shell>
    );
  }

  if (error || !email) {
    return (
      <Shell>
        <div className="text-center py-2">
          <h1 className="text-xl font-semibold tracking-tight text-ink">Link expired</h1>
          <p className="text-sm text-ink-2 mt-2 leading-relaxed">
            {error || "This reset link is invalid or has expired. Request a new one."}
          </p>
          <div className="mt-5 space-y-2">
            <Button type="primary" block onClick={() => router.push("/forgot-password")}>
              Request a new link
            </Button>
            <Link href="/login" className="block text-sm text-blue-600 dark:text-blue-400 hover:underline">Back to sign in</Link>
          </div>
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <h1 className="text-xl font-semibold tracking-tight text-ink">Choose a new password</h1>
      <p className="text-sm text-ink-2 mt-1 mb-5">
        For <span className="text-ink font-mono text-xs break-all">{email}</span>
      </p>
      <Form layout="vertical" onFinish={onFinish}>
        <Form.Item
          name="password" label="New password"
          rules={[
            { required: true, message: "Enter a new password." },
            { min: 8, message: "At least 8 characters." },
            { max: 200, message: "At most 200 characters." },
          ]}
        >
          <Input.Password autoFocus autoComplete="new-password" placeholder="Min 8 characters" />
        </Form.Item>
        <Form.Item
          name="confirm" label="Confirm new password"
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
          <Input.Password autoComplete="new-password" placeholder="Repeat your password" />
        </Form.Item>
        <Button type="primary" htmlType="submit" block loading={submitting}>
          Reset password
        </Button>
      </Form>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-sm bg-surface rounded-xl border border-line shadow-sm p-7">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand-lockup.png" alt="Acme One" className="h-7 mb-6 dark:hidden" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand-lockup-dark.png" alt="Acme One" className="h-7 mb-6 hidden dark:block" />
        {children}
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ResetInner />
    </Suspense>
  );
}
