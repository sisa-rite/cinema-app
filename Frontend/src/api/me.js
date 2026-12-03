import { apiFor } from "./client.js";

const { apiGet } = apiFor("customer");

export function getMyBookings({ signal } = {}) {
  return apiGet("/api/me/bookings", { signal });
}

export function getMyLoyalty({ signal } = {}) {
  return apiGet("/api/me/loyalty", { signal });
}
