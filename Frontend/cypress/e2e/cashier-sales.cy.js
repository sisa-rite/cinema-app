// Cashier walk-in sales (FR-029). Runs against the real backend and database. A sale is paid
// and cannot be cancelled, so the sold seats stay until the database is seeded again; the
// screening with the most free seats keeps reruns from filling one hall.
import { requiresAgeCheck } from "../../src/utils/ageRating.js";
import { addDays, formatPrice, getDayKey, todayKey } from "../../src/utils/format.js";
import { uniqueEmail } from "../support/customerAccount.js";
import {
  AVAILABLE_SEATS,
  MOVIE_LINKS,
  continueAnywayIfLonely,
  lastResponse,
} from "../support/customerFlow.js";
import { logInAsCashier as cashierLogIn } from "../support/staffLogin.js";

// cy.contains() normalises the non-breaking space that fi-FI puts before "€".
function price(amount) {
  return formatPrice(amount).replace(/\s/g, " ");
}

// "Row 9, seat 91, available" → "Row 9, seat 91"
function seatName(label) {
  return label.replace(/, [a-z ]+$/, "");
}

const HOUR = 60 * 60 * 1000;

// The screening of the first Oulu movie with the most free seats among those the cashier can
// sell: within today … today+13 and more than 1 hour away. Yields its id, start, the movie
// title and the API origin from the movie response.
function findSaleScreening() {
  cy.intercept("GET", "**/api/movies/*", (req) => {
    // Without this the browser may revalidate and get an empty 304 instead of the movie.
    delete req.headers["if-none-match"];
  }).as("movie");
  cy.visit("/movies?city=oulu");
  cy.get(MOVIE_LINKS).first().click();
  cy.get('a[href^="/screenings/"]').should("exist");
  return lastResponse("@movie").then(({ request, response }) => {
    const apiOrigin = new URL(request.url).origin;
    const lastDay = addDays(todayKey(), 13);
    const candidates = response.body.screenings.filter(
      ({ startsAt }) => Date.parse(startsAt) > Date.now() + HOUR && getDayKey(startsAt) <= lastDay,
    );
    expect(candidates, "Oulu screenings the cashier can sell").not.to.be.empty;

    const freeSeats = [];
    for (const screening of candidates) {
      cy.request(`${apiOrigin}/api/screenings/${screening.id}/seats`).then(({ body }) => {
        const count = body.seats.filter(({ state }) => state === "available").length;
        freeSeats.push({ screening, count });
      });
    }
    return cy.then(() => {
      const { screening } = freeSeats.reduce((best, next) => (next.count > best.count ? next : best));
      return { id: screening.id, startsAt: screening.startsAt, title: response.body.title, apiOrigin };
    });
  });
}

// Logs in as the Oulu cashier and opens the screening on the "Sell tickets" tab.
function openSale({ startsAt, title }) {
  cy.intercept("GET", "**/api/screenings/*/seats", (req) => {
    delete req.headers["if-none-match"];
  }).as("seats");
  cashierLogIn();
  cy.contains('[role="tab"]', "Sell tickets").should("have.attr", "aria-selected", "true");
  cy.location("search").should("eq", "");

  cy.get("#sale-date").type(getDayKey(startsAt));
  cy.get('[data-testid="sale-screening"]')
    .filter(`:has(time[datetime="${startsAt}"])`)
    .filter((_, button) => button.textContent.includes(title))
    .first()
    .click();
  cy.contains("h2", title).should("be.focused");
  cy.get('[data-testid="seat-map"]').should("be.visible");
}

// Clicks the first available seats; yields their names, e.g. ["Row 9, seat 91"].
function selectSeats(count) {
  const names = [];
  for (let index = 0; index < count; index += 1) {
    cy.get(AVAILABLE_SEATS)
      .first()
      .invoke("attr", "aria-label")
      .then((label) => {
        names.push(seatName(label));
        cy.get(`[aria-label="${label}"]`).click();
      });
  }
  return cy.wrap(names);
}

function continueToCheckout() {
  cy.contains("button", "Continue").click();
  continueAnywayIfLonely();
  cy.get("#sale-email").should("be.focused");
}

function sell(total) {
  cy.intercept("POST", "**/api/cashier/sales").as("sale");
  cy.contains("button", /^Sell$/).click();
  cy.get('[data-testid="confirm-sale-dialog"]')
    .should("be.visible")
    .within(() => {
      cy.contains(`Total ${price(total)}. Take the payment from the customer first.`);
      cy.contains("button", "Back").should("be.focused");
      cy.contains("button", /^Sell$/).click();
    });
}

describe("Cashier sales", () => {
  it("sells 2 seats with a child ticket without an e-mail and shows the seats as sold", () => {
    findSaleScreening().then((screening) => {
      openSale(screening);

      // FR-010 at the counter: a note instead of the customer's pop-up.
      lastResponse("@seats").its("response.body.screening").then(({ movie, prices }) => {
        if (requiresAgeCheck(movie.ageRating)) {
          cy.get('[data-testid="check-id-note"]').should("have.text", `Check ID: ${movie.ageRating}`);
        } else {
          cy.get('[data-testid="check-id-note"]').should("not.exist");
        }

        selectSeats(2).then((names) => {
          cy.contains("h2", "Tickets (2)");
          cy.get('button[aria-label="Remove adult ticket"]').click();
          cy.get('button[aria-label="Add child ticket"]').click();
          cy.get('[data-testid="child-tickets-count"]').should("have.text", "1");
          const total = prices.adult + prices.child;
          cy.get('[data-testid="selection-total"]').should("have.text", formatPrice(total));

          continueToCheckout();
          cy.get('[data-testid="age-warning"]').should("not.exist");
          cy.get('[data-testid="sale-summary"]')
            .should("contain", "1 × Adult")
            .and("contain", "1 × Child")
            .and("contain", formatPrice(total));

          sell(total);
          cy.wait("@sale").then(({ request, response }) => {
            expect(request.body).to.include({ screeningId: screening.id, childTickets: 1, email: null });
            expect(request.body.seatIds).to.have.length(2);
            expect(response.statusCode).to.eq(201);

            cy.get('[data-testid="sale-result"]').within(() => {
              cy.contains("h2", "Sale completed").should("be.focused");
              cy.get('[data-testid="sale-reference"]').should("have.text", response.body.reference);
              cy.get('[data-testid="sale-ticket-types"]').should("have.text", "1 × Adult · 1 × Child");
              cy.get('[data-testid="sale-total"]').should("have.text", formatPrice(total));
              cy.contains("E-mail").should("not.exist");
            });
          });

          // "New sale" reloads the seat map of the same screening: the seats are sold now.
          cy.contains("button", "New sale").click();
          cy.contains("h2", screening.title).should("be.focused");
          for (const name of names) {
            cy.get(`[data-testid="seat-map"] button[aria-label="${name}, sold"]`).should("exist");
          }
          cy.contains("No seats selected yet.");

          cy.contains("button", "Back to screenings").click();
          cy.contains("h2", "Screenings").should("be.focused");
          cy.contains("Cinema RIO Oulu");
        });
      });
    });
  });

  it("sells more than 10 seats in one sale", () => {
    findSaleScreening().then((screening) => {
      openSale(screening);
      lastResponse("@seats").its("response.body.screening.prices").then((prices) => {
        selectSeats(12);
        cy.contains("h2", "Tickets (12)");
        cy.get(AVAILABLE_SEATS).first().should("be.enabled");
        cy.get('[data-testid="reservation-limit-notice"]').should("not.exist");
        continueToCheckout();
        sell(prices.adult * 12);

        cy.wait("@sale").then(({ request, response }) => {
          expect(request.body.seatIds).to.have.length(12);
          expect(response.statusCode).to.eq(201);
          cy.get('[data-testid="sale-result"]').contains("h2", "Sale completed");
        });
      });
    });
  });

  it("selects every available seat with Sell all tickets and clears them again", () => {
    findSaleScreening().then((screening) => {
      openSale(screening);
      lastResponse("@seats").its("response.body.seats").then((seats) => {
        const available = seats.filter((seat) => seat.state === "available").length;

        cy.contains("label", "Sell all tickets").find('input[type="checkbox"]').as("sellAll");
        cy.get("@sellAll").should("not.be.checked").check();
        cy.contains("h2", `Tickets (${available})`);
        cy.get(AVAILABLE_SEATS).should("not.exist");
        cy.get('[data-testid="adult-tickets-count"]').should("have.text", String(available));
        // Only the first 18 seats are listed, then "…".
        cy.get('[aria-labelledby="sale-summary-title"] ul li').should("have.length", 19);
        cy.get('[data-testid="more-seats"]')
          .should("contain", "…")
          .and("contain", `and ${available - 18} more seats`);

        // Deselecting one seat unticks the box; unticking it clears the selection.
        cy.get('[data-testid="seat-map"] button[aria-label$=", selected"]').first().click();
        cy.get("@sellAll").should("not.be.checked").check().should("be.checked").uncheck();
        cy.contains("No seats selected yet.");
      });
    });
  });

  it("finds a sale with an e-mail in the Find booking tab", () => {
    const email = uniqueEmail();
    findSaleScreening().then((screening) => {
      openSale(screening);
      lastResponse("@seats").its("response.body.screening.prices").then((prices) => {
        selectSeats(1);
        continueToCheckout();
        cy.get("#sale-email").type(email);
        sell(prices.adult);

        cy.wait("@sale").then(({ request, response }) => {
          expect(request.body.email).to.eq(email);
          const { reference } = response.body;
          cy.get('[data-testid="sale-reference"]').should("have.text", reference);
          cy.get('[data-testid="sale-result"]').should("contain", `E-mail: ${email}`);

          cy.intercept("GET", "**/api/cashier/bookings*").as("search");
          cy.contains('[role="tab"]', "Find booking").click();
          cy.location("search").should("eq", "?tab=find");
          cy.contains("label", "Customer e-mail").click();
          cy.get("#cashier-email").type(email);
          cy.contains("button", /^Find$/).click();
          cy.wait("@search");
          cy.contains('[data-testid="cashier-booking-card"]', reference)
            .find('[data-testid="booking-status"]')
            .should("have.text", "Paid");
        });
      });
    });
  });

  it("names a seat that a guest took just before the sale", () => {
    findSaleScreening().then((screening) => {
      openSale(screening);
      selectSeats(1).then(([name]) => {
        continueToCheckout();

        // A guest holds the same seat through the API while the cashier is still at the counter.
        lastResponse("@seats").its("response.body.seats").then((seats) => {
          const seat = seats.find((item) => `Row ${item.rowNumber}, seat ${item.seatNumber}` === name);
          cy.request("POST", `${screening.apiOrigin}/api/bookings`, {
            screeningId: screening.id,
            seatIds: [seat.id],
            childTickets: 0,
            wheelchairSpaces: 0,
            email: uniqueEmail(),
          });

          lastResponse("@seats").its("response.body.screening.prices.adult").then(sell);
          cy.wait("@sale").its("response.body.error.code").should("eq", "SEATS_UNAVAILABLE");

          cy.contains(
            '[role="alert"]',
            `Row ${seat.rowNumber} · Seat ${seat.seatNumber} was just taken. Choose other seats.`,
          );
          cy.get(`[data-testid="seat-map"] button[aria-label="${name}, held by another customer"]`).should(
            "exist",
          );
          cy.contains("No seats selected yet.");
          cy.contains("button", "Continue").should("be.disabled");
        });
      });
    });
  });
});
