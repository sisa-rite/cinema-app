// Private screenings for companies (FR-037). Runs against the real backend with the seeded
// accounts. Uses an upcoming Oulu screening without tickets and a second one that gets a held
// seat. after() releases the first and cancels the hold so other specs are not affected. The
// tests run in order: later tests expect the private screening of the first.
import { addDays, getDayKey, todayKey } from "../../src/utils/format.js";
import { PASSWORD, uniqueEmail } from "../support/customerAccount.js";
import { lastResponse, readApiOrigin } from "../support/customerFlow.js";
import { logInAsCashier, seedPassword } from "../support/staffLogin.js";

const HOUR = 60 * 60 * 1000;
const company = `E2E Company ${Date.now()}`;

// Plain values, not aliases, so after() also runs after a failed test.
const api = { origin: null, token: null };
let privateScreening = null;
let ticketScreening = null;
let hold = null;

function adminRequest(method, path, options = {}) {
  return cy.request({
    method,
    url: `${api.origin}${path}`,
    headers: { Authorization: `Bearer ${api.token}` },
    ...options,
  });
}

function visitAsAdmin(path) {
  cy.visit(path, {
    onBeforeLoad(win) {
      win.localStorage.setItem("rio-token-admin", api.token);
    },
  });
}

function section() {
  return cy.get('[data-testid="private-screening-section"]');
}

function dialog() {
  return cy.get('[data-testid="private-screening-dialog"]');
}

// The customer's programme of the movie, read from the response the page loads.
function expectInProgramme(screening, listed) {
  cy.intercept({ method: "GET", pathname: `/api/movies/${screening.movie.id}` }, (req) => {
    // Without this the browser may revalidate and get an empty 304 instead of the movie.
    delete req.headers["if-none-match"];
  }).as("movie");
  cy.visit(`/movies/${screening.movie.id}?city=oulu`, {
    onBeforeLoad(win) {
      win.localStorage.removeItem("rio-token-customer");
    },
  });
  cy.get("#screenings-title").should("exist");
  lastResponse("@movie")
    .its("response.body.screenings")
    .then((screenings) => {
      expect(screenings.map(({ id }) => id).includes(screening.id), "listed for customers").to.eq(listed);
    });
  if (!listed) cy.get(`a[href="/screenings/${screening.id}"]`).should("not.exist");
}

describe("Admin private screenings", () => {
  before(() => {
    readApiOrigin().then((origin) => {
      api.origin = origin;
    });
    seedPassword()
      .then((password) =>
        cy.request("POST", `${api.origin}/api/auth/login`, {
          email: "admin@rio.test",
          password,
        }),
      )
      .then(({ body }) => {
        api.token = body.token;
        const from = todayKey();
        return adminRequest("GET", `/api/admin/screenings?from=${from}&to=${addDays(from, 13)}`);
      })
      .then(({ body }) => {
        const candidates = body.filter(
          (item) =>
            item.theatre.city === "oulu" &&
            item.published &&
            item.movie.published &&
            item.privateFor === null &&
            Date.parse(item.startsAt) > Date.now() + 3 * HOUR,
        );
        privateScreening = candidates.find(
          (item) => item.ticketsSold + item.ticketsHeld + item.ticketsReserved === 0,
        );
        expect(privateScreening, "an upcoming Oulu screening without tickets").to.exist;
        ticketScreening = candidates.find((item) => item.id !== privateScreening.id);
        expect(ticketScreening, "a second upcoming Oulu screening").to.exist;

        // A pure guest hold cannot be cancelled, so the hold belongs to a new customer.
        return cy.request("POST", `${api.origin}/api/auth/register`, {
          name: "Private Spec Customer",
          email: uniqueEmail(),
          password: PASSWORD,
        });
      })
      .then(({ body: { token } }) =>
        cy.request(`${api.origin}/api/screenings/${ticketScreening.id}/seats`).then(({ body }) => {
          const seat = body.seats.find(({ state }) => state === "available");
          expect(seat, "a free seat to hold").to.exist;
          return cy
            .request({
              method: "POST",
              url: `${api.origin}/api/bookings`,
              headers: { Authorization: `Bearer ${token}` },
              body: { screeningId: ticketScreening.id, seatIds: [seat.id] },
            })
            .then(({ body: booking }) => {
              hold = { reference: booking.reference, token };
            });
        }),
      );
  });

  after(() => {
    if (api.token && privateScreening) {
      adminRequest("DELETE", `/api/admin/screenings/${privateScreening.id}/private`, {
        failOnStatusCode: false,
      });
    }
    if (hold) {
      cy.request({
        method: "POST",
        url: `${api.origin}/api/bookings/${hold.reference}/cancel`,
        headers: { Authorization: `Bearer ${hold.token}` },
        failOnStatusCode: false,
      });
    }
  });

  it("reserves a screening without tickets for a company and hides it from customers and the cashier", () => {
    cy.intercept("PUT", "**/api/admin/screenings/*/private").as("makePrivate");
    visitAsAdmin(`/admin/screenings/${privateScreening.id}`);
    section().contains("button", "Reserve for a company").click();
    dialog().should("be.visible").within(() => {
      cy.contains("the cashier cannot sell it");
      cy.contains("label", "Company name").click();
      cy.focused().type(company);
      cy.contains("button", "Reserve screening").click();
    });
    cy.wait("@makePrivate").its("request.body").should("deep.equal", { companyName: company });
    dialog().should("not.be.visible");
    section().within(() => {
      cy.contains(`Private – ${company}`);
      cy.contains("button", "Change company");
      cy.contains("button", "Release");
    });

    const day = getDayKey(privateScreening.startsAt);
    visitAsAdmin(`/admin/screenings?from=${day}&theatreId=${privateScreening.theatre.id}`);
    cy.get(`table a[href="/admin/screenings/${privateScreening.id}"]`)
      .closest("tr")
      .should("contain", `Private – ${company}`)
      .and("contain", "Published");

    expectInProgramme(privateScreening, false);
    cy.visit(`/screenings/${privateScreening.id}`);
    cy.contains("h1", "Screening not found");

    logInAsCashier();
    cy.get("#sale-date").clear().type(day);
    cy.contains('[data-testid="sale-screening-private"]', `Private – ${company}`).within(() => {
      cy.contains("Reserved for a company — not for sale");
      cy.contains(privateScreening.movie.title);
      cy.get("button").should("not.exist");
    });
  });

  it("refuses a screening that has tickets", () => {
    cy.intercept("PUT", "**/api/admin/screenings/*/private").as("makePrivate");
    visitAsAdmin(`/admin/screenings/${ticketScreening.id}`);
    section().contains("button", "Reserve for a company").click();
    dialog().within(() => {
      cy.focused().type(company);
      cy.contains("button", "Reserve screening").click();
    });
    cy.wait("@makePrivate").then(({ response }) => {
      expect(response.statusCode).to.eq(409);
      const count = response.body.error.details.ticketCount;
      expect(count).to.be.at.least(1);
      const tickets = count === 1 ? "1 ticket" : `${count} tickets`;
      dialog()
        .find('[role="alert"]')
        .should("have.text", `This screening already has ${tickets} and cannot be made private.`);
    });
    dialog().contains("button", "Back").click();
    dialog().should("not.be.visible");
    section().contains("button", "Reserve for a company");
    section().should("not.contain", "Private –");
  });

  it("releases the private screening back to the public programme", () => {
    cy.intercept("DELETE", "**/api/admin/screenings/*/private").as("release");
    visitAsAdmin(`/admin/screenings/${privateScreening.id}`);
    section().contains("button", "Release").click();
    cy.get('[data-testid="release-private-dialog"]').within(() => {
      cy.contains(`Release the screening from ${company}?`);
      cy.focused().should("have.text", "Back");
      cy.contains("button", "Release").click();
    });
    cy.wait("@release").its("response.statusCode").should("eq", 200);
    section().contains("button", "Reserve for a company");
    section().should("not.contain", "Private –");

    expectInProgramme(privateScreening, true);
    cy.request(`${api.origin}/api/screenings/${privateScreening.id}/seats`)
      .its("status")
      .should("eq", 200);
  });
});
