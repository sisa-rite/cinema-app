import "dotenv/config";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { test } from "node:test";
import request from "supertest";

process.env.JWT_SECRET = "fr038-role-checks-test-secret";

const { default: app } = await import("../src/app.js");
const { meBookingsRouter } = await import(
  "../src/modules/bookings/bookings.routes.js"
);
const { default: cashierRouter } = await import(
  "../src/modules/cashier/cashier.routes.js"
);
const { default: adminRouter } = await import(
  "../src/modules/admin/admin.routes.js"
);
const { adminRouter: adminCompanyRequestsRouter } = await import(
  "../src/modules/companyRequests/companyRequests.routes.js"
);

// Public routes intentionally excluded: movies, screenings and seat maps,
// guest booking, company request submission, login, and registration.
const endpoints = [
  { method: "GET", path: "/api/me/bookings", role: "customer" },
  { method: "GET", path: "/api/me/loyalty", role: "customer" },
  { method: "POST", path: "/api/bookings/1/reserve", role: "customer" },
  { method: "POST", path: "/api/bookings/1/cancel", role: "customer" },
  { method: "GET", path: "/api/cashier/bookings", role: "cashier" },
  {
    method: "POST",
    path: "/api/cashier/bookings/1/mark-paid",
    role: "cashier",
  },
  { method: "GET", path: "/api/cashier/screenings", role: "cashier" },
  { method: "POST", path: "/api/cashier/sales", role: "cashier" },
  { method: "GET", path: "/api/admin/cashiers", role: "admin" },
  { method: "POST", path: "/api/admin/cashiers", role: "admin" },
  { method: "PATCH", path: "/api/admin/cashiers/1", role: "admin" },
  { method: "GET", path: "/api/admin/movies", role: "admin" },
  { method: "GET", path: "/api/admin/movies/1", role: "admin" },
  { method: "POST", path: "/api/admin/movies", role: "admin" },
  { method: "PATCH", path: "/api/admin/movies/1", role: "admin" },
  { method: "GET", path: "/api/admin/halls", role: "admin" },
  { method: "GET", path: "/api/admin/halls/1/seats", role: "admin" },
  { method: "PUT", path: "/api/admin/halls/1/blocked-seats", role: "admin" },
  { method: "GET", path: "/api/admin/screenings", role: "admin" },
  { method: "GET", path: "/api/admin/screenings/1", role: "admin" },
  { method: "POST", path: "/api/admin/screenings", role: "admin" },
  { method: "PATCH", path: "/api/admin/screenings/1", role: "admin" },
  { method: "PUT", path: "/api/admin/screenings/1/private", role: "admin" },
  {
    method: "DELETE",
    path: "/api/admin/screenings/1/private",
    role: "admin",
  },
  { method: "DELETE", path: "/api/admin/screenings/1", role: "admin" },
  { method: "GET", path: "/api/admin/company-requests", role: "admin" },
  {
    method: "PATCH",
    path: "/api/admin/company-requests/1",
    role: "admin",
  },
];

const roleToken = (role) =>
  jwt.sign(
    { role, theatreId: role === "cashier" ? 1 : null },
    process.env.JWT_SECRET,
    { subject: "1", expiresIn: "1h" },
  );
const expiredToken = jwt.sign(
  {
    role: "customer",
    theatreId: null,
    sub: "1",
    exp: Math.floor(Date.now() / 1000) - 60,
  },
  process.env.JWT_SECRET,
);

for (const endpoint of endpoints) {
  test(`${endpoint.method} ${endpoint.path} enforces the ${endpoint.role} role`, async (t) => {
    const wrongRoleTokens = ["customer", "cashier", "admin"]
      .filter((role) => role !== endpoint.role)
      .map((role) => [role, roleToken(role)]);

    const cases = [
      { name: "no token", status: 401, code: "UNAUTHORIZED" },
      {
        name: "malformed token",
        token: "not-a-valid-token",
        status: 401,
        code: "UNAUTHORIZED",
      },
      {
        name: "expired token",
        token: expiredToken,
        status: 401,
        code: "UNAUTHORIZED",
      },
      ...wrongRoleTokens.map(([role, token]) => ({
        name: `${role} token`,
        token,
        status: 403,
        code: "FORBIDDEN",
      })),
    ];

    for (const testCase of cases) {
      await t.test(testCase.name, async () => {
        let call = request(app)[endpoint.method.toLowerCase()](endpoint.path);
        if (testCase.token) {
          call = call.set("Authorization", `Bearer ${testCase.token}`);
        }
        const response = await call;
        assert.equal(response.status, testCase.status);
        assert.equal(response.body.error.code, testCase.code);
      });
    }
  });
}

test("the endpoint list covers every registered protected router route", () => {
  const protectedRouters = [
    { prefix: "/api/me", router: meBookingsRouter },
    { prefix: "/api/cashier", router: cashierRouter },
    { prefix: "/api/admin", router: adminRouter },
    {
      prefix: "/api/admin/company-requests",
      router: adminCompanyRequestsRouter,
    },
  ];
  const registeredEndpoints = protectedRouters.flatMap(({ prefix, router }) =>
    router.stack.flatMap((layer) => {
      if (!layer.route) return [];
      const paths = Array.isArray(layer.route.path)
        ? layer.route.path
        : [layer.route.path];
      return paths.flatMap((path) =>
        Object.keys(layer.route.methods).map((method) => ({
          method: method.toUpperCase(),
          path: `${prefix}${path}`
            .replace(/:[^/]+/g, "1")
            .replace(/\/+$/, ""),
        })),
      );
    }),
  );
  const listedEndpoints = endpoints
    .filter(({ path }) =>
      ["/api/me", "/api/cashier", "/api/admin"].some(
        (prefix) => path === prefix || path.startsWith(`${prefix}/`),
      ),
    )
    .map(({ method, path }) => ({ method, path }));
  const sortEndpoints = (items) =>
    items
      .map(({ method, path }) => `${method} ${path}`)
      .sort();

  assert.deepEqual(
    sortEndpoints(listedEndpoints),
    sortEndpoints(registeredEndpoints),
  );
});
