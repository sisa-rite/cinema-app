import { apiFor } from "./client.js";

// Public; a customer token is sent if present, as for every customer-area request.
const { apiGet } = apiFor("customer");

export function getScreeningSeats(id, { signal } = {}) {
  return apiGet(`/api/screenings/${encodeURIComponent(id)}/seats`, { signal });
}
