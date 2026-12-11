/** Settings → Organization: the predefined department and designation lists. */
import { api } from "./api";

export interface OrgDept {
  id: string; name: string; head_user_id?: string | null; head_name?: string | null;
  active: boolean; members: number; member_names?: string[];
}
export interface OrgDesig {
  id: string; name: string; default_profile_id?: string | null; default_profile_name?: string | null;
  active: boolean; members: number; member_names?: string[];
}

export const orgApi = {
  departments: () => api.get<OrgDept[]>("/org/departments"),
  designations: () => api.get<OrgDesig[]>("/org/designations"),
  createDepartment: (body: Partial<OrgDept>) => api.post<OrgDept>("/org/departments", body),
  updateDepartment: (id: string, body: Partial<OrgDept>) => api.patch<OrgDept>(`/org/departments/${id}`, body),
  createDesignation: (body: Partial<OrgDesig>) => api.post<OrgDesig>("/org/designations", body),
  updateDesignation: (id: string, body: Partial<OrgDesig>) => api.patch<OrgDesig>(`/org/designations/${id}`, body),
};
