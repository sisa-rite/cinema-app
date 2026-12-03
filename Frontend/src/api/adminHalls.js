import { apiFor } from "./client.js";

const { apiGet, apiPut } = apiFor("admin");

export function getHallSeats(id, { signal } = {}) {
  return apiGet(`/api/admin/halls/${encodeURIComponent(id)}/seats`, { signal });
}

// seatIds is the complete blocked set: every other seat of the hall becomes normal.
export function saveBlockedSeats(id, seatIds) {
  return apiPut(`/api/admin/halls/${encodeURIComponent(id)}/blocked-seats`, { seatIds });
}
