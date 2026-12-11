"use client";

import { TemplatesTab } from "../_tabs";
import { StudioBody, AdminOnly, useIsAdmin } from "../_Header";

export default function Page() {
  const isAdmin = useIsAdmin();
  return (
    <div>
      <StudioBody>{isAdmin === false ? <AdminOnly /> : isAdmin ? <TemplatesTab /> : null}</StudioBody>
    </div>
  );
}
