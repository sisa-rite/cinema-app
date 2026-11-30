import { apiGet, apiPost } from "./client.js";

// Exactly one of reference and email; the server searches only the cashier's own theatre.
export function findCashierBookings({ reference, email }, { signal } = {}) {
  const params = new URLSearchParams(
    reference !== undefined ? { reference: reference.trim() } : { email: email.trim() },
  );
  return apiGet(`/api/cashier/bookings?${params}`, { signal });
}

export function markBookingPaid(reference) {
  return apiPost(`/api/cashier/bookings/${encodeURIComponent(reference)}/mark-paid`, {});
}
