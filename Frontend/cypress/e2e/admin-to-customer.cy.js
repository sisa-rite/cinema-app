// Admin changes reach customers (FR-011, FR-012, FR-021). Runs against the real backend: the
// admin works in the admin UI, then a logged-out customer opens the customer pages.
//
// Screenings go into Oulu Hall 2, 40–59 days ahead (outside the seeded 14 days); the admin
// screenings spec uses the first hall, Oulu Hall 1. After each test its screenings are deleted
// and its movie is hidden again. The screening of "locks a screening in admin once a customer
// has bought a ticket" STAYS in the database: it has a paid ticket, so it cannot be deleted
// (BR-008). `npm run seed -- --reset` in Backend/ removes it locally.
import {
  ADS_MINUTES,
  LOCKED_ROW_MESSAGE,
  lockedFormMessage,
} from "../../src/utils/adminScreenings.js";
import {
  addDays,
  formatFullDate,
  formatMonthYear,
  formatPrice,
  getDayKey,
  helsinkiDateTimeToIso,
  isoToHelsinkiParts,
  todayKey,
} from "../../src/utils/format.js";
import { uniqueEmail } from "../support/customerAccount.js";
import { AVAILABLE_SEATS, MOVIE_LINKS, holdAsGuest, payHold } from "../support/customerFlow.js";
import { logIn } from "../support/staffLogin.js";

const OULU_THEATRE = "Cinema RIO Oulu";
const OULU_HALL = "Hall 2";
const START_TIMES = ["10:00", "13:30", "17:00", "20:30"];
const MINUTE = 60 * 1000;
const DAY_PICKER_DAYS = '[role="group"][aria-label="Choose a day"] button';
const CALENDAR = '[role="dialog"][aria-label="Choose a date"]';

// Plain values, not aliases, so the cleanup also runs after a failed test.
const screeningsToDelete = [];
const moviesToHide = [];

function authHeader(token) {
  return { Authorization: `Bearer ${token}` };
}

// Logs in through the admin login page; keeps the API origin the app calls and the admin
// token as "@adminApi".
function logInAsAdmin() {
  cy.intercept("GET", "**/api/admin/halls").as("halls");
  cy.visit("/admin/screenings/new");
  logIn("admin@rio.test");
  cy.location("pathname").should("eq", "/admin/screenings/new");
  cy.wait("@halls").then(({ request }) => {
    cy.window()
      .its("localStorage")
      .invoke("getItem", "rio-token-admin")
      .then((token) => cy.wrap({ origin: new URL(request.url).origin, token }).as("adminApi"));
  });
}

function adminRequest(method, path, body) {
  return cy.get("@adminApi").then(({ origin, token }) =>
    cy.request({ method, url: `${origin}${path}`, headers: authHeader(token), body }),
  );
}

function visitAsAdmin(path) {
  cy.get("@adminApi").then(({ token }) =>
    cy.visit(path, {
      onBeforeLoad(win) {
        win.localStorage.setItem("rio-token-admin", token);
      },
    }),
  );
}

function visitAsCustomer(path) {
  cy.visit(path, {
    onBeforeLoad(win) {
      win.localStorage.removeItem("rio-token-customer");
    },
  });
}

// The first movie customers see in Oulu, as the admin API returns it.
function firstOuluMovie() {
  visitAsCustomer("/movies?city=oulu");
  return cy
    .get(MOVIE_LINKS)
    .first()
    .invoke("attr", "href")
    .then((href) => {
      const id = href.match(/^\/movies\/(\d+)/)[1];
      return adminRequest("GET", `/api/admin/movies/${id}`).its("body");
    });
}

// A start 40–59 days ahead that overlaps no screening in the hall (ads included) and is on a
// day without another Oulu screening of the movie. The day is spread by Date.now(), and the
// lookup skips what earlier runs left behind (the paid screening of the locking test).
function findFreeSlot(hallId, movie) {
  const today = todayKey();
  const offset = Math.floor(Date.now() / MINUTE) % 20;
  const range = `from=${addDays(today, 40)}&to=${addDays(today, 59)}`;
  return adminRequest("GET", `/api/admin/screenings?${range}`)
    .its("body")
    .then((screenings) => {
      const busy = screenings
        .filter((screening) => screening.hall.id === hallId)
        .map(({ startsAt, endsAt }) => [Date.parse(startsAt) - ADS_MINUTES * MINUTE, Date.parse(endsAt)]);
      const movieDays = screenings
        .filter((screening) => screening.movie.id === movie.id && screening.theatre.city === "oulu")
        .map((screening) => getDayKey(screening.startsAt));

      for (let index = 0; index < 20; index += 1) {
        const dayKey = addDays(today, 40 + ((offset + index) % 20));
        if (movieDays.includes(dayKey)) continue;
        for (const time of START_TIMES) {
          const start = Date.parse(helsinkiDateTimeToIso(dayKey, time));
          const from = start - ADS_MINUTES * MINUTE;
          const to = start + movie.durationMinutes * MINUTE;
          if (busy.every(([busyFrom, busyTo]) => to <= busyFrom || busyTo <= from)) {
            return { dayKey, time };
          }
        }
      }
      throw new Error(`No free time in Oulu ${OULU_HALL} 40–59 days ahead`);
    });
}

// Creates a screening in Oulu Hall 2 with the admin form; yields the created screening.
function createScreening(movie, { price, isPremiere = false, published = false }) {
  cy.intercept("POST", "**/api/admin/screenings").as("createScreening");
  visitAsAdmin("/admin/screenings/new");
  cy.get(`#screening-movieId option[value="${movie.id}"]`).should("exist");
  cy.contains(`#screening-hallId optgroup[label="${OULU_THEATRE}"] option`, OULU_HALL)
    .invoke("val")
    .then((hallId) => {
      findFreeSlot(Number(hallId), movie).then(({ dayKey, time }) => {
        cy.get("#screening-movieId").select(String(movie.id));
        cy.get("#screening-hallId").select(hallId);
        cy.get("#screening-dayKey").type(dayKey);
        cy.get("#screening-time").type(time);
        cy.get("#screening-basePrice").clear().type(price);
        if (isPremiere) cy.get("#screening-isPremiere").check();
        if (published) cy.get("#screening-published").check();
      });
    });
  cy.contains("button", "Create screening").click();

  return cy
    .wait("@createScreening")
    .its("response")
    .then((response) => {
      expect(response.statusCode).to.eq(201);
      return cy.get("@adminApi").then((api) => {
        screeningsToDelete.push({ ...api, id: response.body.id });
        return response.body;
      });
    });
}

// Creates a published movie with the admin form; yields the created movie.
function createPublishedMovie(title) {
  cy.intercept("POST", "**/api/admin/movies").as("createMovie");
  visitAsAdmin("/admin/movies/new");
  cy.get("#movie-title").type(title);
  cy.get("#movie-durationMinutes").type("100");
  cy.get("#movie-published").check();
  cy.contains("button", "Create movie").click();

  return cy
    .wait("@createMovie")
    .its("response")
    .then((response) => {
      expect(response.statusCode).to.eq(201);
      return cy.get("@adminApi").then((api) => {
        moviesToHide.push({ ...api, id: response.body.id });
        return response.body;
      });
    });
}

function screeningRow(id) {
  return cy.get(`[data-testid="screening-row"]:has(a[href="/admin/screenings/${id}"])`);
}

function showtime(screeningId) {
  return cy.get(`a[href="/screenings/${screeningId}?city=oulu"]`);
}

// Pages forward from the selected day's month; the wanted day is always later.
function showCalendarMonth(label) {
  cy.get(`${CALENDAR} p[aria-live="polite"]`)
    .invoke("text")
    .then((shown) => {
      if (shown === label) return;
      cy.get(`${CALENDAR} button[aria-label="Next month"]`).click();
      cy.get(`${CALENDAR} p[aria-live="polite"]`).should("not.have.text", shown);
      showCalendarMonth(label);
    });
}

function selectCalendarDay(dayKey) {
  cy.get('button[aria-label="More dates"]').click();
  showCalendarMonth(formatMonthYear(dayKey));
  cy.get(`${CALENDAR} button[aria-label^="${formatFullDate(dayKey)},"]`).should("be.enabled").click();
}

function expectTotal(amount) {
  cy.get('[data-testid="selection-total"]').should("have.text", formatPrice(amount));
}

describe("Admin changes reach customers", () => {
  afterEach(() => {
    // A screening with a paid ticket refuses the delete (409) and stays, see the top comment.
    for (const { origin, token, id } of screeningsToDelete.splice(0)) {
      cy.request({
        method: "DELETE",
        url: `${origin}/api/admin/screenings/${id}`,
        headers: authHeader(token),
        failOnStatusCode: false,
      });
    }
    for (const { origin, token, id } of moviesToHide.splice(0)) {
      cy.request({
        method: "PATCH",
        url: `${origin}/api/admin/movies/${id}`,
        headers: authHeader(token),
        body: { published: false },
      });
    }
  });

  it("offers a screening to customers only after the admin publishes it", () => {
    logInAsAdmin();
    firstOuluMovie().then((movie) => {
      createScreening(movie, { price: "10" }).then((screening) => {
        const { dayKey, time } = isoToHelsinkiParts(screening.startsAt);

        // A ?date= without published screenings is ignored, so another day stays selected.
        visitAsCustomer(`/movies/${movie.id}?city=oulu&date=${dayKey}`);
        cy.contains("h1", movie.title);
        cy.get(DAY_PICKER_DAYS).filter(":enabled").should("have.length.at.least", 1);
        cy.get("#showtimes-title").should("not.have.text", formatFullDate(dayKey));
        showtime(screening.id).should("not.exist");

        visitAsAdmin(`/admin/screenings?from=${dayKey}`);
        screeningRow(screening.id).within(() => {
          cy.contains("Hidden");
          cy.contains("button", "Publish").click();
          cy.contains("Published");
        });

        visitAsCustomer(`/movies/${movie.id}?city=oulu`);
        cy.contains("h1", movie.title);
        selectCalendarDay(dayKey);
        cy.get("#showtimes-title").should("have.text", formatFullDate(dayKey));
        cy.contains("h4", OULU_HALL)
          .next("ul")
          .find(`a[href="/screenings/${screening.id}?city=oulu"]`)
          .should("contain", time);
      });
    });
  });

  it("shows the premiere price and prices adult and child tickets on the seat page", () => {
    logInAsAdmin();
    firstOuluMovie().then((movie) => {
      createScreening(movie, { price: "10", isPremiere: true, published: true }).then((screening) => {
        const { dayKey } = isoToHelsinkiParts(screening.startsAt);

        visitAsCustomer(`/movies/${movie.id}?city=oulu&date=${dayKey}`);
        cy.get("#showtimes-title").should("have.text", formatFullDate(dayKey));
        // Base 10 € + 15 % premiere (FR-021).
        showtime(screening.id)
          .should("contain", "Premiere")
          .and("contain", formatPrice(11.5))
          .click();

        cy.get('[data-testid="seat-map"]').should("be.visible");
        cy.get(AVAILABLE_SEATS).first().click();
        cy.get(AVAILABLE_SEATS).first().click();
        cy.contains("h2", "Your tickets (2)");
        expectTotal(23);

        cy.get('button[aria-label="Remove adult ticket"]').click();
        cy.contains("Choose a ticket type for 1 more seat.");
        cy.contains("button", "Continue").should("be.disabled");

        cy.get('button[aria-label="Add child ticket"]').click();
        cy.contains("button", "Continue").should("be.enabled");
        cy.contains("Choose a ticket type").should("not.exist");
        // Child ticket: 11.50 € − 50 %.
        expectTotal(17.25);
      });
    });
  });

  it("locks a screening in admin once a customer has bought a ticket", () => {
    logInAsAdmin();
    firstOuluMovie().then((movie) => {
      createScreening(movie, { price: "10", published: true }).then((screening) => {
        const { dayKey } = isoToHelsinkiParts(screening.startsAt);
        holdAsGuest(screening.id, uniqueEmail());
        payHold();

        visitAsAdmin(`/admin/screenings?from=${dayKey}`);
        screeningRow(screening.id).within(() => {
          cy.contains("1 sold · 0 held");
          cy.contains("button", "Hide").should("be.disabled");
          cy.contains("button", "Delete").should("be.disabled");
          cy.contains(LOCKED_ROW_MESSAGE);
          cy.contains("a", "Edit").click();
        });

        cy.location("pathname").should("eq", `/admin/screenings/${screening.id}`);
        cy.contains(lockedFormMessage({ ticketsSold: 1, ticketsHeld: 0 }));
        cy.get("#screening-movieId").should("be.disabled");
        cy.get("#screening-basePrice").should("be.disabled").and("have.value", "10");
        cy.get("#screening-published").should("be.disabled").and("be.checked");
        cy.contains("button", "Save changes").should("not.exist");
      });
    });
  });

  it("removes a hidden movie and its screenings from the customer pages", () => {
    const title = `E2E movie hidden ${Date.now()}`;
    logInAsAdmin();
    createPublishedMovie(title).then((movie) => {
      createScreening(movie, { price: "10", published: true }).then((screening) => {
        visitAsCustomer("/movies?city=oulu");
        cy.contains(MOVIE_LINKS, title).should("be.visible");
        visitAsCustomer(`/screenings/${screening.id}`);
        cy.get('[data-testid="seat-map"]').should("be.visible");

        visitAsAdmin(`/admin/movies?q=${encodeURIComponent(title)}`);
        cy.contains('[data-testid="movie-row"]', title).within(() => {
          cy.contains("button", "Hide").click();
          cy.contains("Hidden");
          cy.contains("button", "Publish").should("be.enabled");
        });

        visitAsCustomer("/movies?city=oulu");
        cy.get(MOVIE_LINKS).should("have.length.at.least", 1).first().should("be.visible");
        cy.contains(MOVIE_LINKS, title).should("not.exist");

        visitAsCustomer(`/screenings/${screening.id}`);
        cy.contains("h1", "Screening not found");
        cy.get('[data-testid="seat-map"]').should("not.exist");
      });
    });
  });
});
