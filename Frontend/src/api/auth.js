import { apiFor } from "./client.js";

// Logging in and signing up need no token; the caller decides where the new token goes.
const { apiPost } = apiFor(null);

export function register({ name, email, password }) {
  return apiPost("/api/auth/register", { name, email, password });
}

export function login({ email, password }) {
  return apiPost("/api/auth/login", { email, password });
}

// Checks the stored token of one area. Not from the HTTP cache: the answer depends on the
// token, and the browser would otherwise hold parallel requests for the same URL (one per
// area) behind each other.
export function getMe(area, { signal } = {}) {
  return apiFor(area).apiGet("/api/auth/me", { signal, cache: "no-store" });
}
