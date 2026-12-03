import { apiFor } from "./client.js";

const { apiGet, apiPatch, apiPost } = apiFor("admin");

export function getAdminCashiers({ signal } = {}) {
  return apiGet("/api/admin/cashiers", { signal });
}

export function createCashier(data) {
  return apiPost("/api/admin/cashiers", data);
}

export function updateCashier(id, changes) {
  return apiPatch(`/api/admin/cashiers/${encodeURIComponent(id)}`, changes);
}
