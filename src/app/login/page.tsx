"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Button, Input, Form, App, Divider } from "antd";
import { GoogleOAuthProvider, GoogleLogin } from "@react-oauth/google";
import { api } from "@/lib/api";
import { setTokens } from "@/lib/auth";
import { useTheme } from "@/components/ThemeProvider";

// Public OAuth client id. When unset, the Google button is hidden and only the
// email/password form renders.
const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;

type TokenResponse = { access_token: string; refresh_token: string };

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { message } = App.useApp();
  const dark = useTheme()?.effective === "dark";
  const [loading, setLoading] = useState(false);

  // Candidates land on the onboarding flow; everyone else goes to admin.
  async function afterAuth() {
    const me = await api
      .get<{ is_candidate: boolean }>("/auth/me")
      .catch(() => ({ is_candidate: false }));
    const redirect = params.get("redirect");
    const isSafe = redirect && redirect.startsWith("/") && !redirect.startsWith("//");
    const fallback = me.is_candidate ? "/onboarding" : "/admin";
    router.push(isSafe ? redirect : fallback);
  }

  async function onFinish(values: { email: string; password: string }) {
    setLoading(true);
    try {
      const data = await api.post<TokenResponse>("/auth/login", values);
      setTokens(data.access_token, data.refresh_token);
      await afterAuth();
    } catch (e: any) {
      message.error(e?.message || "Login failed");
    } finally {
      setLoading(false);
    }
  }

  // Exchange the Google ID token for our own JWT pair via the backend.
  async function onGoogle(credential: string) {
    setLoading(true);
    try {
      const data = await api.post<TokenResponse>("/auth/google", { credential });
      setTokens(data.access_token, data.refresh_token);
      await afterAuth();
    } catch (e: any) {
      message.error(e?.message || "Google sign-in failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <Form layout="vertical" onFinish={onFinish}>
        <Form.Item name="email" label="Email" rules={[{ required: true }]}>
          <Input autoFocus />
        </Form.Item>
        <Form.Item name="password" label="Password" rules={[{ required: true }]} className="!mb-2">
          <Input.Password />
        </Form.Item>
        <div className="flex justify-end mb-5">
          <Link href="/forgot-password" className="text-xs text-blue-600 dark:text-blue-400 hover:underline">
            Forgot password?
          </Link>
        </div>
        <Button type="primary" htmlType="submit" block loading={loading}>
          Sign in
        </Button>
      </Form>

      {GOOGLE_CLIENT_ID && (
        <>
          <Divider plain className="!my-4 !text-xs !text-ink-3">
            or
          </Divider>
          <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>
            <div className="flex justify-center" style={{ colorScheme: "light" }}>
              <GoogleLogin
                theme={dark ? "filled_black" : "outline"}
                onSuccess={(cr) =>
                  cr.credential
                    ? onGoogle(cr.credential)
                    : message.error("Google sign-in failed")
                }
                onError={() => message.error("Google sign-in failed")}
                text="signin_with"
                shape="rectangular"
                width="320"
              />
            </div>
          </GoogleOAuthProvider>
        </>
      )}
    </>
  );
}

export default function LoginPage() {
  return (
    <div className="min-h-screen flex items-center justify-center px-4">
      <div className="w-full max-w-sm bg-surface border border-line rounded-lg shadow-sm p-8">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand-lockup.png" alt="Acme One" className="h-7 mb-6 dark:hidden" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand-lockup-dark.png" alt="Acme One" className="h-7 mb-6 hidden dark:block" />
        <h1 className="text-xl font-semibold text-ink mb-6">Sign in</h1>
        <Suspense fallback={null}>
          <LoginForm />
        </Suspense>
      </div>
    </div>
  );
}
