// The server enforces roles (docs/api.md "Admin" and "Optional customer token"); the frontend
// route guards alone are covered in staff-login.cy.js. Runs against the real backend with the
// seeded staff accounts, at the API origin the app itself calls.
import { addDays, helsinkiDateTimeToIso, todayKey } from "../../src/utils/format.js";
import { PASSWORD, uniqueEmail } from "../support/customerAccount.js";
import { readApiOrigin } from "../support/customerFlow.js";
import { seedPassword } from "../support/staffLogin.js";

const MINUTE = 60 * 1000;

function logInByApi(origin, email, password) {
  return cy
    .request({ method: "POST", url: `${origin}/api/auth/login`, body: { email, password }, log: false })
    .its("body.token");
}

function registerCustomer() {
  cy.get("@apiOrigin").then((origin) =>
    cy
      .request("POST", `${origin}/api/auth/register`, {
        name: "E2E Access Customer",
        email: uniqueEmail(),
        password: PASSWORD,
      })
      .its("body.token")
      .as("customerToken"),
  );
}

// Sends a request as "guest" (no token), "admin", "cashier" or "customer"; yields the
// response whatever its status.
function apiRequest(role, method, path, body) {
  return cy.get("@apiOrigin").then((origin) => {
    const send = (headers) =>
      cy.request({ method, url: `${origin}${path}`, headers, body, failOnStatusCode: false });
    if (role === "guest") return send({});
    return cy.get(`@${role}Token`).then((token) => send({ Authorization: `Bearer ${token}` }));
  });
}

function expectError(response, status, code) {
  expect(response.status).to.eq(status);
  expect(response.body.error.code).to.eq(code);
}

// A time 40–59 days ahead that differs between repeated runs.
function uniqueFutureStart() {
  const minutes = Math.floor(Date.now() / MINUTE);
  const dayKey = addDays(todayKey(), 40 + (minutes % 20));
  const minuteOfDay = (minutes * 5) % (24 * 60);
  const time = `${String(Math.floor(minuteOfDay / 60)).padStart(2, "0")}:${String(minuteOfDay % 60).padStart(2, "0")}`;
  return { dayKey, startsAt: helsinkiDateTimeToIso(dayKey, time) };
}

describe("Admin API access", () => {
  describe("on the server", () => {
    beforeEach(() => {
      readApiOrigin().as("apiOrigin");
      cy.get("@apiOrigin").then((origin) =>
        seedPassword().then((password) => {
          logInByApi(origin, "admin@rio.test", password).as("adminToken");
          logInByApi(origin, "cashier.oulu@rio.test", password).as("cashierToken");
        }),
      );
    });

    it("lets only the admin read the admin movies", () => {
      registerCustomer();

      apiRequest("guest", "GET", "/api/admin/movies").then((response) =>
        expectError(response, 401, "UNAUTHORIZED"),
      );
      apiRequest("cashier", "GET", "/api/admin/movies").then((response) =>
        expectError(response, 403, "FORBIDDEN"),
      );
      apiRequest("customer", "GET", "/api/admin/movies").then((response) =>
        expectError(response, 403, "FORBIDDEN"),
      );
      apiRequest("admin", "GET", "/api/admin/movies").then((response) => {
        expect(response.status).to.eq(200);
        expect(response.body).to.be.an("array").that.is.not.empty;
      });
    });

    it("refuses a screening sent with a cashier token and saves nothing", () => {
      const { dayKey, startsAt } = uniqueFutureStart();
      apiRequest("admin", "GET", "/api/admin/movies").its("body").then((movies) => {
        const movie = movies.find(({ published }) => published);
        apiRequest("admin", "GET", "/api/admin/halls").its("body").then((halls) => {
          const hall = halls.find(({ theatre }) => theatre.city === "oulu");

          apiRequest("cashier", "POST", "/api/admin/screenings", {
            movieId: movie.id,
            hallId: hall.id,
            startsAt,
            basePrice: 10,
            published: false,
          }).then((response) => expectError(response, 403, "FORBIDDEN"));

          apiRequest("admin", "GET", `/api/admin/screenings?from=${dayKey}&to=${dayKey}`).then(
            (response) => {
              expect(response.status).to.eq(200);
              const created = response.body.filter(
                (screening) =>
                  screening.hall.id === hall.id &&
                  Date.parse(screening.startsAt) === Date.parse(startsAt),
              );
              expect(created).to.be.empty;
            },
          );
        });
      });
    });

    it("keeps the admin out of the customer's bookings", () => {
      registerCustomer();

      apiRequest("admin", "GET", "/api/me/bookings").then((response) =>
        expectError(response, 403, "FORBIDDEN"),
      );
      apiRequest("customer", "GET", "/api/me/bookings").then((response) => {
        expect(response.status).to.eq(200);
        expect(response.body).to.deep.eq({ upcoming: [], past: [] });
      });
    });
  });

  it("sends a visitor with a fake token from the admin pages to the admin login", () => {
    cy.visit("/admin/movies", {
      onBeforeLoad(win) {
        win.localStorage.setItem("rio-token-admin", "not-a-real-token");
      },
    });

    cy.location("pathname").should("eq", "/admin/login");
    cy.location("search").should("eq", `?redirect=${encodeURIComponent("/admin/movies")}`);
    cy.contains("h1", "Admin login");
    cy.get('nav[aria-label="Admin"]').should("not.exist");
    cy.window().its("localStorage").invoke("getItem", "rio-token-admin").should("be.null");
  });
});
