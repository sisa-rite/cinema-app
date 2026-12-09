import { apiFor } from "./client.js";

const { apiDelete, apiGet, apiPatch, apiPost, apiPut } = apiFor("admin");

export function getAdminScreenings({ from, to, theatreId }, { signal } = {}) {
  const params = new URLSearchParams({ from, to });
  if (theatreId) params.set("theatreId", theatreId);
  return apiGet(`/api/admin/screenings?${params}`, { signal });
}

export function getAdminScreening(id, { signal } = {}) {
  return apiGet(`/api/admin/screenings/${encodeURIComponent(id)}`, { signal });
}

export function createScreening(data) {
  return apiPost("/api/admin/screenings", data);
}

export function updateScreening(id, changes) {
  return apiPatch(`/api/admin/screenings/${encodeURIComponent(id)}`, changes);
}

export function deleteScreening(id) {
  return apiDelete(`/api/admin/screenings/${encodeURIComponent(id)}`);
}

export function getAdminHalls({ signal } = {}) {
  return apiGet("/api/admin/halls", { signal });
}

export function makeScreeningPrivate(id, companyName) {
  return apiPut(`/api/admin/screenings/${encodeURIComponent(id)}/private`, { companyName });
}

export function releasePrivateScreening(id) {
  return apiDelete(`/api/admin/screenings/${encodeURIComponent(id)}/private`);
}
