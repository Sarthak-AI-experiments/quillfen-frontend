"use client";

/** Public page: candidate clicks invite link, sets a password, and is logged in. */
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Card, Form, Input, Button, App, Alert } from "antd";
import { onboardingApi } from "@/lib/onboarding";
import { setTokens } from "@/lib/auth";
import { Loading } from "@/components/ui";

export default function AcceptInvitePage() {
  return (
    <Suspense fallback={<Loading />}>
      <AcceptInner />
    </Suspense>
  );
}

function AcceptInner() {
  const params = useSearchParams();
  const router = useRouter();
  const { message } = App.useApp();
  const token = params.get("token") || "";

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<{ candidate_email: string; candidate_name: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!token) {
      setError("Missing invite token");
      setLoading(false);
      return;
    }
    onboardingApi.verifyInvite(token)
      .then((r) => setInfo({ candidate_email: r.candidate_email, candidate_name: r.candidate_name }))
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [token]);

  async function submit(values: { password: string; confirm: string }) {
    if (values.password !== values.confirm) {
      message.error("Passwords don't match");
      return;
    }
    setSubmitting(true);
    try {
      const r = await onboardingApi.acceptInvite(token, values.password);
      setTokens(r.access_token, r.refresh_token);
      message.success(`Welcome, ${r.user.name}!`);
      router.replace("/onboarding");
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
      <Card className="w-full max-w-md !shadow-md">
        <div className="text-lg font-semibold mb-2">Welcome to Acme</div>
        {loading && <Loading />}
        {error && <Alert type="error" message={error} />}
        {info && !error && (
          <>
            <p className="text-sm text-gray-600 mb-4">
              Hi <b>{info.candidate_name}</b> — set a password to continue your onboarding for <b>{info.candidate_email}</b>.
            </p>
            <Form layout="vertical" onFinish={submit}>
              <Form.Item name="password" label="Password" rules={[{ required: true, min: 8 }]}>
                <Input.Password autoFocus />
              </Form.Item>
              <Form.Item name="confirm" label="Confirm password" rules={[{ required: true }]}>
                <Input.Password />
              </Form.Item>
              <Button type="primary" htmlType="submit" loading={submitting} block>
                Set password & continue
              </Button>
            </Form>
          </>
        )}
      </Card>
    </div>
  );
}
