// Guest checkout through the UI against the real backend, shared by the payment and
// admin-to-customer specs.
import { requiresAgeCheck } from "../../src/utils/ageRating.js";
import { findNewLonelySeats, isHallMoreThanHalfFull } from "../../src/utils/lonelySeats.js";

export const MOVIE_LINKS = 'a[href^="/movies/"]';
export const AVAILABLE_SEATS = '[data-testid="seat-map"] button[aria-label$=", available"]';
export const NO_REFUND_LABEL = "I understand that paid tickets cannot be refunded.";
const HOUR = 60 * 60 * 1000;

// In development React fetches twice and aborts the first request, so cy.wait() on an
// alias can yield a request without a response. Call this once the UI shows the data.
export function lastResponse(alias) {
  return cy.get(`${alias}.all`).then((interceptions) => {
    const answered = interceptions.filter((interception) => interception.response);
    return answered[answered.length - 1];
  });
}

// Opens the Oulu movie list and yields the API origin the app really calls
// (VITE_API_URL differs between local runs and CI).
export function readApiOrigin() {
  cy.intercept({ method: "GET", pathname: "/api/movies" }).as("movieList");
  cy.visit("/movies?city=oulu");
  cy.get(MOVIE_LINKS).should("have.length.at.least", 1);
  return cy.wait("@movieList").then(({ request }) => new URL(request.url).origin);
}

// The Oulu screening of the first movie with the most free seats, more than 1 hour away so its
// sales stay open. Paid seats stay sold, so taking the first screening would fill the one the
// other customer specs use within a few runs.
export function findOuluScreening() {
  cy.intercept("GET", "**/api/movies/*", (req) => {
    // Without this the browser may revalidate and get an empty 304 instead of the movie.
    delete req.headers["if-none-match"];
  }).as("movie");
  cy.visit("/movies?city=oulu");
  cy.get(MOVIE_LINKS).first().click();
  cy.get('a[href^="/screenings/"]').should("exist");
  return lastResponse("@movie").then(({ request, response }) => {
    const origin = new URL(request.url).origin;
    const candidates = response.body.screenings.filter(
      ({ startsAt }) => Date.parse(startsAt) > Date.now() + HOUR,
    );
    expect(candidates, "Oulu screenings more than 1 hour away").not.to.be.empty;

    const freeSeats = [];
    for (const { id } of candidates) {
      cy.request(`${origin}/api/screenings/${id}/seats`).then(({ body }) => {
        const count = body.seats.filter(({ state }) => state === "available").length;
        freeSeats.push({ id, count });
      });
    }
    return cy.then(() => freeSeats.reduce((best, next) => (next.count > best.count ? next : best)).id);
  });
}

// Call after "Continue" with the seats response aliased as @seats. Earlier runs fill the
// seeded halls, so the lonely seat warning (FR-011 has its own spec) may show: accept it.
export function continueAnywayIfLonely() {
  lastResponse("@seats").its("response.body.seats").then((seats) => {
    cy.get('[data-testid="seat-map"] button[aria-label$=", selected"]').then((buttons) => {
      const selectedLabels = new Set([...buttons].map((button) => button.getAttribute("aria-label")));
      const selectedIds = seats
        .filter((seat) => selectedLabels.has(`Row ${seat.rowNumber}, seat ${seat.seatNumber}, selected`))
        .map((seat) => seat.id);
      if (isHallMoreThanHalfFull(seats) && findNewLonelySeats(seats, selectedIds).length > 0) {
        cy.get('[data-testid="lonely-seat-warning"]').contains("button", "Continue anyway").click();
      }
    });
  });
}

// Selects the first available seats as a guest and holds them; yields the hold response.
export function holdAsGuest(screeningId, email, seatCount = 1) {
  cy.intercept("GET", "**/api/screenings/*/seats", (req) => {
    delete req.headers["if-none-match"];
  }).as("seats");
  cy.intercept("POST", "**/api/bookings").as("hold");
  cy.visit(`/screenings/${screeningId}`, {
    onBeforeLoad(win) {
      win.localStorage.removeItem("rio-token-customer");
    },
  });

  for (let index = 0; index < seatCount; index += 1) {
    cy.get(AVAILABLE_SEATS).first().click();
  }
  cy.contains("h2", `Your tickets (${seatCount})`);
  cy.contains("button", "Continue").click();
  continueAnywayIfLonely();
  // The real age rating (FR-010 has its own spec): confirm the ID-check warning if shown.
  lastResponse("@seats").its("response.body.screening.movie.ageRating").then((ageRating) => {
    if (requiresAgeCheck(ageRating)) cy.contains("button", "I understand, continue").click();
  });
  cy.get("#booking-email").type(email);
  cy.contains("button", "Hold my seats").click();
  cy.location("pathname").should("match", /^\/checkout\/RIO-/);
  return cy.wait("@hold").its("response.body");
}

export function payButton() {
  return cy.contains("button", /^Pay$/);
}

// Confirms the no-refund notice and pays the hold on the checkout page.
export function payHold() {
  cy.contains("label", NO_REFUND_LABEL).click();
  payButton().click();
  cy.get('[data-testid="booking-confirmation"]').should("be.visible");
}
