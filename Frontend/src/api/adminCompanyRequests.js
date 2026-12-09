import { apiFor } from "./client.js";

const { apiGet, apiPatch } = apiFor("admin");

export function getCompanyRequests({ signal } = {}) {
  return apiGet("/api/admin/company-requests", { signal });
}

export function updateCompanyRequest(id, status) {
  return apiPatch(`/api/admin/company-requests/${encodeURIComponent(id)}`, { status });
}
