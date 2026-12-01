// localStorage is a documented simplification (docs/api.md); production would use an httpOnly cookie.
// One token per area (customer, cashier, admin), so the sessions are independent.
const LEGACY_TOKEN_KEY = "rio-token";
const AREA_BY_ROLE = { customer: "customer", cashier: "cashier", admin: "admin" };

function tokenKey(area) {
  return `rio-token-${area}`;
}

export function loadToken(area) {
  try {
    return localStorage.getItem(tokenKey(area));
  } catch {
    return null;
  }
}

export function saveToken(area, token) {
  try {
    localStorage.setItem(tokenKey(area), token);
  } catch {
    // Storage can be blocked; the session then lasts until the page is reloaded.
  }
}

export function removeToken(area) {
  try {
    localStorage.removeItem(tokenKey(area));
  } catch {
    // Nothing stored, nothing to remove.
  }
}

// Reads the role from the JWT payload without verifying it: only to pick the storage key.
// The server checks the token on the next GET /api/auth/me.
function roleFromToken(token) {
  try {
    const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(payload)).role ?? null;
  } catch {
    return null;
  }
}

// Before separate sessions there was one "rio-token"; move it to its area's key.
export function migrateLegacyToken() {
  try {
    const token = localStorage.getItem(LEGACY_TOKEN_KEY);
    if (token === null) return;
    localStorage.removeItem(LEGACY_TOKEN_KEY);
    const area = AREA_BY_ROLE[roleFromToken(token)];
    if (area && localStorage.getItem(tokenKey(area)) === null) saveToken(area, token);
  } catch {
    // Storage blocked: there is nothing to migrate.
  }
}
