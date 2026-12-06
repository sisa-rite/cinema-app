// FR-021 / FR-023: adult and child tickets for the selected seats, and wheelchair
// spaces without a seat. Prices are read from the seats response, so the tests do
// not depend on the seeded base price or premiere flag.
import { continueAnywayIfLonely } from "../support/customerFlow.js";

const AVAILABLE_SEATS = '[data-testid="seat-map"] button[aria-label$=", available"]';
const step = (label) => cy.get(`button[aria-label="${label}"]`);
const count = (id) => cy.get(`[data-testid="${id}-count"]`);

function openScreening() {
  let prices;
  cy.intercept("GET", "**/api/screenings/*/seats", (req) => {
    // Without this the browser may revalidate and get an empty 304 instead of the seats.
    delete req.headers["if-none-match"];
    req.on("before:response", (res) => {
      // The age warning (FR-010) has its own spec.
      res.body.screening.movie.ageRating = null;
      res.body.screening.wheelchairSpaces.available = 10;
      prices = res.body.screening.prices;
    });
  }).as("seats");
  cy.visit("/movies?city=oulu");
  cy.get('a[href^="/movies/"]').first().click();
  cy.get('a[href^="/screenings/"]').first().click();
  cy.get('[data-testid="seat-map"]').should("be.visible");
  // Read once the page has rendered; React's dev double-fetch cancels the first request.
  return cy.then(() => prices);
}

function selectSeats(amount) {
  for (let index = 0; index < amount; index += 1) {
    cy.get(AVAILABLE_SEATS).first().click();
  }
}

function expectTotal(amount) {
  const text = new Intl.NumberFormat("fi-FI", { style: "currency", currency: "EUR" }).format(amount);
  cy.get('[data-testid="selection-total"]').should("have.text", text);
}

describe("Ticket types and wheelchair spaces", () => {
  it("keeps adult and child tickets equal to the selected seats and books them", () => {
    const email = `e2e-${Date.now()}@test.rio`;
    openScreening().then((prices) => {
      step("Add adult ticket").should("be.disabled");
      step("Add child ticket").should("be.disabled");
      step("Add wheelchair space").should("be.enabled");

      selectSeats(2);
      count("adult-tickets").should("have.text", "2");
      count("child-tickets").should("have.text", "0");
      step("Add child ticket").should("be.disabled");
      expectTotal(prices.adult * 2);

      step("Remove adult ticket").click();
      cy.contains("Choose a ticket type for 1 more seat.");
      cy.contains("button", "Continue").should("be.disabled");

      step("Add child ticket").click();
      count("child-tickets").should("have.text", "1");
      step("Add adult ticket").should("be.disabled");
      expectTotal(prices.adult + prices.child);

      cy.contains("button", "Continue").click();
      continueAnywayIfLonely();
      cy.get('input[type="email"]').type(email);
      cy.contains("button", "Hold my seats").click();

      cy.location("pathname").should("match", /^\/checkout\/RIO-/);
      cy.get('ul[aria-label="Your seats"] li').should("have.length", 2);
      cy.get('ul[aria-label="Your seats"]').contains("li", "· Adult");
      cy.get('ul[aria-label="Your seats"]').contains("li", "· Child");
    });
  });

  it("allows wheelchair spaces without seats and has no ticket limit", () => {
    openScreening().then((prices) => {
      step("Add wheelchair space").click();
      cy.contains("h2", "Your tickets (1)");
      expectTotal(prices.adult);
      cy.contains("button", "Continue").should("be.enabled");

      for (let index = 0; index < 3; index += 1) step("Add wheelchair space").click();
      count("wheelchair-spaces").should("have.text", "4");

      selectSeats(8);
      cy.contains("h2", "Your tickets (12)");
      cy.get(AVAILABLE_SEATS).first().should("be.enabled");
      cy.contains("You can select up to").should("not.exist");
      cy.contains("One order can have up to").should("not.exist");
      // A guest sees no reservation notice, whatever the number of tickets.
      cy.get('[data-testid="reservation-limit-notice"]').should("not.exist");

      // 18 seats are all listed; from the 19th seat on, the first 18 and "…".
      selectSeats(10);
      cy.contains("h2", "Your tickets (22)");
      cy.get('[aria-labelledby="selection-summary-title"] ul li').should("have.length", 18);
      cy.get('[data-testid="more-seats"]').should("not.exist");
      selectSeats(1);
      cy.get('[aria-labelledby="selection-summary-title"] ul li').should("have.length", 19);
      cy.get('[data-testid="more-seats"]').should("contain", "…").and("contain", "and 1 more seat");
    });
  });
});
