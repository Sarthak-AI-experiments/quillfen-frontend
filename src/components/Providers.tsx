"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { App as AntApp, ConfigProvider, theme as antdTheme } from "antd";
import { useState } from "react";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { ThemeProvider, useTheme } from "@/components/ThemeProvider";
import { FileViewerProvider } from "@/components/ui/FileViewer";

function AntShell({ children }: { children: React.ReactNode }) {
  const { effective } = useTheme();
  return (
    <ConfigProvider
      theme={{
        // Dark flips every AntD component at once; the semantic tokens in
        // globals.css handle the app's own surfaces.
        algorithm: effective === "dark" ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
        token: {
          // Brand theme: indigo primary to match the app's accent palette
          // (indigo-50 highlights, indigo-600 actives) instead of antd's
          // default blue.
          colorPrimary: effective === "dark" ? "#818cf8" : "#4f46e5",
          colorInfo: effective === "dark" ? "#818cf8" : "#4f46e5",
          colorLink: effective === "dark" ? "#818cf8" : "#4f46e5",
          borderRadius: 8,
          ...(effective === "dark" ? { colorBgBase: "#111318", colorBgContainer: "#1b1e25", colorBorder: "#313640" } : {}),
        },
        components: {
          Button: { fontWeight: 500, primaryShadow: "none" },
        },
      }}
    >
      <AntApp>
        <ErrorBoundary>{children}</ErrorBoundary>
      </AntApp>
    </ConfigProvider>
  );
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(() => new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        // Don't endlessly retry 4xx; one retry for 5xx is plenty.
        retry: (failureCount, error: unknown) => {
          const status = (error as { status?: number })?.status;
          if (status && status >= 400 && status < 500) return false;
          return failureCount < 1;
        },
      },
    },
  }));

  return (
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <AntShell><FileViewerProvider>{children}</FileViewerProvider></AntShell>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
