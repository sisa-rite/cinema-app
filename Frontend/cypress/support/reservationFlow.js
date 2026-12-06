// Holds and reservations through the UI against the real backend, shared by the reservation
// and cashier specs.
import { requiresAgeCheck } from "../../src/utils/ageRating.js";
import { continueAnywayIfLonely, lastResponse } from "./customerFlow.js";

const MOVIE_LINKS = 'a[href^="/movies/"]';
const AVAILABLE_SEATS = '[data-testid="seat-map"] button[aria-label$=", available"]';
const HOUR = 60 * 60 * 1000;

// The screening of the city's first movie with the most free seats among those starting more
// than 3 hours from now, so the server still accepts reservations (they close 2 hours before
// the start). Read from the movie response the app loads anyway; its URL also gives the API
// origin for cleaning up.
export function findReservableScreening(city = "oulu") {
  cy.intercept("GET", "**/api/movies/*", (req) => {
    // Without this the browser may revalidate and get an empty 304 instead of the movie.
    delete req.headers["if-none-match"];
  }).as("movie");
  cy.visit(`/movies?city=${city}`);
  cy.get(MOVIE_LINKS).first().click();
  cy.get('a[href^="/screenings/"]').should("exist");
  return lastResponse("@movie").then(({ request, response }) => {
    const apiOrigin = new URL(request.url).origin;
    const candidates = response.body.screenings.filter(
      ({ startsAt }) => Date.parse(startsAt) > Date.now() + 3 * HOUR,
    );
    expect(candidates, `a ${city} screening more than 3 hours away`).not.to.be.empty;

    const freeSeats = [];
    for (const screening of candidates) {
      cy.request(`${apiOrigin}/api/screenings/${screening.id}/seats`).then(({ body }) => {
        const count = body.seats.filter(({ state }) => state === "available").length;
        freeSeats.push({ screening, count });
      });
    }
    return cy.then(() => {
      const { screening } = freeSeats.reduce((best, next) => (next.count > best.count ? next : best));
      return { id: screening.id, startsAt: screening.startsAt, apiOrigin };
    });
  });
}

// Holds the first available seats (or the given one) through the UI; yields the real hold
// and the first seat's label, e.g. "Row 9, seat 91". `onSelected` runs on the seat page
// once the seats are selected.
export function holdSeat(screeningId, { seat, count = 1, guestEmail, onSelected } = {}) {
  cy.intercept("GET", "**/api/screenings/*/seats", (req) => {
    delete req.headers["if-none-match"];
  }).as("seats");
  cy.intercept("POST", "**/api/bookings").as("hold");
  cy.visit(`/screenings/${screeningId}`);

  const seatButton = seat
    ? cy.get(`[data-testid="seat-map"] button[aria-label="${seat}, available"]`)
    : cy.get(AVAILABLE_SEATS).first();
  return seatButton.invoke("attr", "aria-label").then((label) => {
    const seatLabel = label.replace(/, available$/, "");
    cy.get(`[aria-label="${label}"]`).click();
    for (let index = 1; index < count; index += 1) {
      cy.get(AVAILABLE_SEATS).first().click();
    }
    cy.contains("h2", `Your tickets (${count})`);
    onSelected?.();
    cy.contains("button", "Continue").click();
    continueAnywayIfLonely();
    // The real age rating (FR-010 has its own spec): confirm the ID-check warning if shown.
    lastResponse("@seats").its("response.body.screening.movie.ageRating").then((ageRating) => {
      if (requiresAgeCheck(ageRating)) cy.contains("button", "I understand, continue").click();
    });
    // A customer's e-mail field disappears once the account is loaded.
    if (guestEmail) cy.get("#booking-email").type(guestEmail);
    else cy.get("#booking-email").should("not.exist");
    cy.contains("button", "Hold my seats").click();
    cy.location("pathname").should("match", /^\/checkout\/RIO-/);
    return cy.wait("@hold").then(({ response }) => ({ hold: response.body, seatLabel }));
  });
}

// Reserves the hold shown on the checkout page; yields the reservation.
export function reserveHold() {
  cy.intercept("POST", "**/api/bookings/*/reserve").as("reserve");
  cy.contains("button", "Reserve and pay later").click();
  cy.contains("h1", "Reservation confirmed");
  return cy.wait("@reserve").then(({ response }) => {
    expect(response.statusCode).to.eq(200);
    return response.body;
  });
}

// Yields the logged-in customer's token, so their bookings can be cleaned up after they log out.
export function customerToken() {
  return cy.window().then((win) => win.localStorage.getItem("rio-token-customer"));
}

// Test cleanup: a hold or reservation keeps its seats for hours or days, so reruns would
// otherwise fill the hall.
export function cancelWithToken(apiOrigin, reference, token) {
  cy.request({
    method: "POST",
    url: `${apiOrigin}/api/bookings/${reference}/cancel`,
    headers: { Authorization: `Bearer ${token}` },
    body: {},
  });
}
