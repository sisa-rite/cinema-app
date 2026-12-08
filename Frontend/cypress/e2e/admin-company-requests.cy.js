// Admin list of company screening requests (FR-036). Runs against the real backend: the request
// is sent through the public API with a unique name, then handled in the admin. Requests are
// never deleted.
import { formatDateTime } from "../../src/utils/format.js";
import { readApiOrigin } from "../support/customerFlow.js";
import { logInAsAdmin } from "../support/staffLogin.js";

const name = `E2E Request ${Date.now()}`;
const BADGE = '[data-testid="new-requests-badge"]';

function requestRow() {
  return cy.contains('[data-testid="company-request-row"]', name);
}

// The first upcoming Oulu screening, with its movie title, as the public API lists it.
function findOuluScreening(apiOrigin) {
  return cy.request(`${apiOrigin}/api/movies?city=oulu`).then(({ body: movies }) =>
    cy
      .request(`${apiOrigin}/api/movies/${movies[0].id}?city=oulu`)
      .then(({ body: movie }) => ({ ...movie.screenings[0], title: movie.title })),
  );
}

function expectBadge(count) {
  if (count === 0) cy.get(BADGE).should("not.exist");
  else cy.get(BADGE).should("have.text", `${count} new`);
}

describe("Admin company requests", () => {
  it("lists a new request with its details and marks it as handled and back", () => {
    readApiOrigin().then((apiOrigin) => {
      findOuluScreening(apiOrigin).then((screening) => {
        cy.request("POST", `${apiOrigin}/api/company-requests`, {
          city: "oulu",
          name,
          email: "events@example.test",
          phone: "+358 40 123 4567",
          purpose: "Company Christmas party",
          screeningId: screening.id,
          wish: "Popcorn for everyone",
        }).its("status").should("eq", 201);

        logInAsAdmin();
        cy.get('nav[aria-label="Admin"]').contains("a", "Requests").click();
        cy.location("pathname").should("eq", "/admin/company-requests");
        cy.title().should("eq", "Requests — Admin — Rio Theatres");

        requestRow().within(() => {
          cy.contains("New");
          cy.contains("Cinema RIO Oulu");
          cy.contains("Company Christmas party");
          cy.contains("Wish: Popcorn for everyone");
          cy.get('a[href="mailto:events@example.test"]').should("have.text", "events@example.test");
          cy.get('a[href="tel:+358401234567"]').should("have.text", "+358 40 123 4567");
          cy.contains("a", screening.title)
            .should("have.attr", "href", `/admin/screenings/${screening.id}`)
            .parent()
            .should("contain", `${formatDateTime(screening.startsAt)} · ${screening.hallName}`);
        });

        cy.get(BADGE)
          .invoke("text")
          .then((text) => {
            const newCount = Number.parseInt(text, 10);
            expect(newCount).to.be.at.least(1);

            cy.intercept("PATCH", "**/api/admin/company-requests/*").as("updateRequest");
            requestRow().contains("button", "Mark as handled").click();
            cy.wait("@updateRequest").its("request.body").should("deep.equal", { status: "handled" });
            requestRow().within(() => {
              cy.contains("Handled");
              cy.contains("New").should("not.exist");
              cy.contains("button", "Mark as new");
            });
            expectBadge(newCount - 1);

            requestRow().contains("button", "Mark as new").click();
            cy.wait("@updateRequest").its("request.body").should("deep.equal", { status: "new" });
            requestRow().within(() => {
              cy.contains("New");
              cy.contains("button", "Mark as handled");
            });
            expectBadge(newCount);
          });
      });
    });
  });
});
