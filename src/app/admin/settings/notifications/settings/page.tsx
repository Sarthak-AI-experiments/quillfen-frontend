"use client";

import { OrgMatrix } from "../_tabs";
import { StudioBody, AdminOnly, useIsAdmin } from "../_Header";

export default function Page() {
  const isAdmin = useIsAdmin();
  return (
    <div>
      <StudioBody>{isAdmin === false ? <AdminOnly /> : isAdmin ? <OrgMatrix /> : null}</StudioBody>
    </div>
  );
}
