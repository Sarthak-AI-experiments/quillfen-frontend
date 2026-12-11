"use client";

import { SuppressionsTab } from "../_tabs";
import { StudioBody, AdminOnly, useIsAdmin } from "../_Header";

export default function Page() {
  const isAdmin = useIsAdmin();
  return (
    <div>
      <StudioBody>{isAdmin === false ? <AdminOnly /> : isAdmin ? <SuppressionsTab /> : null}</StudioBody>
    </div>
  );
}
