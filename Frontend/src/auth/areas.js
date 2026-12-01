import { safeRedirect } from "../utils/redirect.js";

// Each area has its own session, login page and token; the server still checks the role.
export const AREAS = {
  customer: {
    role: "customer",
    loginPath: "/login",
    logoutPath: "/",
    homePath: "/my-bookings",
    wrongRoleMessage: "This is not a customer account.",
  },
  cashier: {
    role: "cashier",
    loginPath: "/cashier/login",
    logoutPath: "/cashier/login",
    homePath: "/cashier",
    wrongRoleMessage: "This is not a cashier account.",
  },
  admin: {
    role: "admin",
    loginPath: "/admin/login",
    logoutPath: "/admin/login",
    homePath: "/admin",
    wrongRoleMessage: "This is not an admin account.",
  },
};

export const AREA_NAMES = Object.keys(AREAS);

function isInArea(pathname, prefix) {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function areaForPath(pathname) {
  if (isInArea(pathname, "/admin")) return "admin";
  if (isInArea(pathname, "/cashier")) return "cashier";
  return "customer";
}

// After login, ?redirect= is followed only within the same area.
export function areaRedirect(area, redirect) {
  const path = safeRedirect(redirect);
  if (path && areaForPath(new URL(path, "http://rio").pathname) === area) return path;
  return AREAS[area].homePath;
}

export function loginPathWithRedirect(area, path) {
  return `${AREAS[area].loginPath}?${new URLSearchParams({ redirect: path })}`;
}
