"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button, Result } from "antd";
import { isChunkLoadError, reloadOnceForChunkError } from "@/lib/chunkReload";

interface Props {
  children: ReactNode;
  /** Smaller inline fallback for things like drawer tabs or report cards. */
  variant?: "page" | "inline";
  /** Optional label for the inline variant. */
  label?: string;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // eslint-disable-next-line no-console
    console.error("[ErrorBoundary]", error, info.componentStack);
    // A deploy landed while this tab was open — reload picks up the new build.
    reloadOnceForChunkError(error);
  }

  reset = () => this.setState({ error: null });

  render() {
    if (!this.state.error) return this.props.children;

    if (this.props.variant === "inline") {
      return (
        <div className="border border-red-200 bg-red-50 dark:border-red-800 dark:bg-red-900/30 rounded p-3 text-sm">
          <div className="font-medium text-red-700">
            {this.props.label || "Something went wrong"}
          </div>
          <div className="text-xs text-red-600 mt-1 break-words">
            {this.state.error.message}
          </div>
          <Button size="small" className="mt-2" onClick={this.reset}>Retry</Button>
        </div>
      );
    }

    const stale = isChunkLoadError(this.state.error);
    return (
      <Result
        status={stale ? "info" : "error"}
        title={stale ? "A new version is available" : "Something went wrong"}
        subTitle={stale ? "Acme One was updated while this tab was open. Reload to pick up the new version." : this.state.error.message}
        extra={[
          <Button key="reset" type="primary" onClick={this.reset}>
            Try again
          </Button>,
          <Button
            key="reload"
            onClick={() => { if (typeof window !== "undefined") window.location.reload(); }}
          >
            Reload page
          </Button>,
        ]}
      />
    );
  }
}
