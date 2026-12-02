// Runs against the real backend and database. Movies, screenings and seats
// are always picked from the UI, so the tests survive reseeding and reruns.
import { continueAnywayIfLonely } from "../support/customerFlow.js";

const MOVIE_LINKS = 'a[href^="/movies/"]';
const SHOWTIME_LINKS = 'a[href^="/screenings/"]';
const SEATS = '[data-testid="seat-map"] button[aria-label^="Row "]';
const REFERENCE_PATTERN = /^RIO-[A-HJ-NP-Z2-9]{6}$/;

// The age warning (FR-010) has its own spec; here every movie is unrated so the flow
// does not depend on the seeded ratings.
function withoutAgeRating() {
  cy.intercept("GET", "**/api/screenings/*/seats", (req) => {
    // Without this the browser may revalidate and get an empty 304 instead of the seats.
    delete req.headers["if-none-match"];
    req.on("before:response", (res) => {
      res.body.screening.movie.ageRating = null;
    });
  }).as("seats");
}

function openFirstScreening() {
  cy.visit("/movies?city=oulu");
  cy.get(MOVIE_LINKS).first().click();
  cy.get(SHOWTIME_LINKS).first().click();
  cy.get('[data-testid="seat-map"]').should("be.visible");
}

function parseSeatLabel(label) {
  const [, row, seat] = label.match(/^Row (\d+), seat (\d+),/);
  return { label, text: `Row ${row} · Seat ${seat}` };
}

describe("Customer flow", () => {
  it("browses movies by city", () => {
    cy.visit("/");
    cy.contains("a", "Cinema RIO Oulu").click();

    cy.location("pathname").should("eq", "/movies");
    cy.location("search").should("include", "city=oulu");
    cy.get(MOVIE_LINKS).should("have.length.at.least", 1).first().should("be.visible");

    cy.get('nav[aria-label="Choose cinema"]').contains("a", "Tampere").click();
    cy.location("search").should("include", "city=tampere");
  });

  it("redirects an unknown city to the home page", () => {
    cy.visit("/movies?city=helsinki");
    cy.location("pathname").should("eq", "/");
  });

  it("shows the seat map with the screen at the front", () => {
    openFirstScreening();

    cy.get(SEATS).then(($seats) => {
      const lowestSeatTop = Math.max(
        ...[...$seats].map((seat) => seat.getBoundingClientRect().top),
      );
      cy.get('[data-testid="screen"]').should(($screen) => {
        expect($screen[0].getBoundingClientRect().top).to.be.greaterThan(lowestSeatTop);
      });

      const labels = [...$seats].map((seat) => seat.getAttribute("aria-label"));
      expect(labels.filter((label) => /, seat 13,/.test(label))).to.be.empty;

      const ownerSeats = [...$seats].filter((seat) =>
        /^Row \d+, seat 1,/.test(seat.getAttribute("aria-label")),
      );
      expect(ownerSeats).to.have.length(1);
      expect(ownerSeats[0]).to.be.disabled;
      expect(ownerSeats[0].getAttribute("aria-label")).to.match(/reserved for the owner$/);
    });
  });

  it("shows when the doors open and the ads and movie start, and the accessibility notice", () => {
    openFirstScreening();

    // FR-005 / BR-015: doors 27 and ads 12 minutes before the movie, in this order.
    cy.get('[data-testid="screening-times"]')
      .should("be.visible")
      .find("dt")
      .then(($terms) => {
        expect([...$terms].map((term) => term.textContent)).to.deep.equal(["Doors open", "Ads", "Movie"]);
      });
    cy.get('[data-testid="screening-times"] time').then(($times) => {
      const [doorsOpen, adsStart, movieStart] = [...$times].map((time) =>
        Date.parse(time.getAttribute("dateTime")),
      );
      expect(movieStart - doorsOpen).to.equal(27 * 60_000);
      expect(movieStart - adsStart).to.equal(12 * 60_000);
      $times.each((_, time) => expect(time.textContent).to.match(/^\d{2}:\d{2}$/));
    });

    // FR-010
    cy.get('[data-testid="accessibility-notice"]')
      .should("be.visible")
      .and("have.attr", "role", "note")
      .and("contain.text", "not barrier-free")
      .and("contain.text", "only in the ground row");
  });

  it("holds two seats, pays and shows the confirmation", () => {
    const email = `e2e-${Date.now()}@test.rio`;
    withoutAgeRating();
    openFirstScreening();

    cy.get(`${SEATS}[aria-label$=", available"]`)
      .should("have.length.at.least", 2)
      .then(($seats) => {
        const picked = [...$seats]
          .slice(0, 2)
          .map((seat) => parseSeatLabel(seat.getAttribute("aria-label")));

        picked.forEach(({ label }) => cy.get(`[aria-label="${label}"]`).click());
        cy.contains("h2", "Your tickets (2)");
        cy.contains("button", "Continue").click();
        continueAnywayIfLonely();
        cy.get('input[type="email"]').type(email);
        cy.contains("button", "Hold my seats").click();

        cy.location("pathname").should("match", /^\/checkout\/RIO-/);
        cy.get('[data-testid="booking-reference"]')
          .invoke("text")
          .should("match", REFERENCE_PATTERN)
          .then((reference) => {
            cy.location("pathname").should("eq", `/checkout/${reference}`);
          });

        cy.get('[data-testid="hold-countdown"]').should(($countdown) => {
          const [minutes, seconds] = $countdown.text().split(":").map(Number);
          expect(minutes * 60 + seconds).to.be.within(14 * 60, 15 * 60);
        });

        cy.get('ul[aria-label="Your seats"] li').should("have.length", 2);
        picked.forEach(({ text }) => {
          cy.get('ul[aria-label="Your seats"]').contains("li", text);
        });

        cy.get('[data-testid="booking-reference"]').invoke("text").then((reference) => {
          cy.contains("Paid tickets cannot be refunded or cancelled.");
          cy.contains("button", "Pay").should("be.disabled");
          cy.contains("label", "I understand that paid tickets cannot be refunded.").click();
          cy.contains("button", "Pay").should("be.enabled").click();

          cy.get('[data-testid="booking-confirmation"]')
            .should("be.visible")
            .within(() => {
              cy.contains("h1", "Your tickets are confirmed");
              cy.get('[data-testid="booking-reference"]').should("have.text", reference);
              cy.contains("Paid on");
            });
          cy.title().should("eq", "Booking confirmed — Rio Theatres");

          cy.reload();
          cy.get('[data-testid="booking-confirmation"]')
            .find('[data-testid="booking-reference"]')
            .should("have.text", reference);
        });
      });
  });

  it("has no horizontal page scroll on a phone", () => {
    cy.viewport(375, 812);

    cy.visit("/");
    cy.contains("a", "Cinema RIO Oulu").should("be.visible");
    cy.document().its("documentElement.scrollWidth").should("be.lte", 375);

    openFirstScreening();
    cy.document().its("documentElement.scrollWidth").should("be.lte", 375);
  });
});
