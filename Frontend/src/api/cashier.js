import { apiFor } from "./client.js";

const { apiGet, apiPost } = apiFor("cashier");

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

// date is a Helsinki day ("2026-11-28"); the server lists only screenings that have not started.
export function getCashierScreenings(date, { signal } = {}) {
  return apiGet(`/api/cashier/screenings?${new URLSearchParams({ date })}`, { signal });
}

// Walk-in sale: the booking is created and paid at once. email is null when not given.
export function createCashierSale(sale) {
  return apiPost("/api/cashier/sales", sale);
}
