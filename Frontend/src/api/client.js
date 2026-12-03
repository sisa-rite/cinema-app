import { loadToken } from "../auth/token.js";

const API_URL = import.meta.env.VITE_API_URL;

export class ApiError extends Error {
  constructor(status, code, message, details = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let unauthorizedHandler = null;

// Called with the area when the server rejects its stored token (expired, or the user was
// deactivated).
export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler;
}

// area: whose token is sent ("customer", "cashier", "admin"), or null for none.
async function request(path, area, { headers, ...options } = {}) {
  const token = area ? loadToken(area) : null;
  let response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...options,
      headers: token ? { ...headers, Authorization: `Bearer ${token}` } : headers,
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new ApiError(0, "NETWORK_ERROR", "The server could not be reached.");
  }

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const error = new ApiError(
      response.status,
      body?.error?.code ?? "UNKNOWN_ERROR",
      body?.error?.message ?? "The server returned an unexpected response.",
      body?.error?.details ?? null,
    );
    if (token && error.status === 401 && error.code === "UNAUTHORIZED") unauthorizedHandler?.(area);
    throw error;
  }

  if (response.status === 204) return null;
  return response.json();
}

function jsonRequest(method, body, signal) {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  };
}

// Each API module declares its area once: const { apiGet } = apiFor("admin");
// Every request then sends the token of exactly that area.
export function apiFor(area) {
  return {
    apiGet(path, { signal, cache } = {}) {
      return request(path, area, { signal, cache });
    },
    apiPost(path, body, { signal } = {}) {
      return request(path, area, jsonRequest("POST", body, signal));
    },
    apiPatch(path, body, { signal } = {}) {
      return request(path, area, jsonRequest("PATCH", body, signal));
    },
    apiPut(path, body, { signal } = {}) {
      return request(path, area, jsonRequest("PUT", body, signal));
    },
    apiDelete(path, { signal } = {}) {
      return request(path, area, { method: "DELETE", signal });
    },
  };
}
