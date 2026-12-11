"use client";

import { useEffect } from "react";
import { Button, Result } from "antd";
import { isChunkLoadError, reloadOnceForChunkError } from "@/lib/chunkReload";

export default function GlobalError({
  error, reset,
}: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // eslint-disable-next-line no-console
    console.error("[GlobalError]", error);
    // A deploy landed while this tab was open — reload picks up the new build.
    reloadOnceForChunkError(error);
  }, [error]);

  const stale = isChunkLoadError(error);
  return (
    <div className="min-h-screen flex items-center justify-center">
      <Result
        status={stale ? "info" : "500"}
        title={stale ? "A new version is available" : "Something went wrong"}
        subTitle={stale ? "Acme One was updated while this tab was open. Reload to pick up the new version." : error.message}
        extra={[
          stale
            ? <Button key="reload" type="primary" onClick={() => window.location.reload()}>Reload</Button>
            : <Button key="reset" type="primary" onClick={reset}>Try again</Button>,
          <Button key="home" onClick={() => { window.location.href = "/"; }}>
            Go home
          </Button>,
        ]}
      />
    </div>
  );
}
