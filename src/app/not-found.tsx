"use client";

import { Button, Result } from "antd";
import Link from "next/link";

export default function NotFound() {
  return (
    <div className="min-h-screen flex items-center justify-center">
      <Result
        status="404"
        title="Page not found"
        subTitle="The page you're looking for doesn't exist or moved."
        extra={
          <Link href="/admin/my-tasks">
            <Button type="primary">Go home</Button>
          </Link>
        }
      />
    </div>
  );
}
