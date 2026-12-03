// Seat blocking in halls (FR-033). Runs against the real backend with the seeded admin account.
// Uses the hall of the upcoming Oulu screening with the most free seats. Blocked seats affect
// every screening of the hall, so after() restores the hall's original blocked set and cancels
// the hold this spec makes. The tests run in order: later tests expect the seats of the first.
import { addDays, todayKey } from "../../src/utils/format.js";
import { PASSWORD, uniqueEmail } from "../support/customerAccount.js";
import { lastResponse } from "../support/customerFlow.js";
import { logIn } from "../support/staffLogin.js";

const HOUR = 60 * 60 * 1000;
const HAS_TICKETS_MESSAGE = "These seats have tickets for upcoming screenings and cannot be blocked";

// Plain values, not aliases, so after() also runs after a failed test.
const api = { origin: null, token: null };
let hallId;
let screeningId;
let originalBlockedIds = null;
let ownerSeat;
let seatsToBlock;
let seatToHold;
let hold = null;

const seatName = (seat) => `Row ${seat.rowNumber}, seat ${seat.seatNumber}`;
const seatButton = (seat, state) =>
  cy.get(`[data-testid="seat-map"] button[aria-label="${seatName(seat)}, ${state}"]`);

function adminRequest(method, path, body, options = {}) {
  return cy.request({
    method,
    url: `${api.origin}${path}`,
    headers: { Authorization: `Bearer ${api.token}` },
    body,
    ...options,
  });
}

function putBlocked(seatIds, options) {
  return adminRequest("PUT", `/api/admin/halls/${hallId}/blocked-seats`, { seatIds }, options);
}

// Seats with tickets for ANY upcoming screening of the hall cannot be blocked, also far beyond
// the seeded 14 days (other specs leave paid screenings there). The server knows best: try a
// pair, drop the seats it names, try again; then put the original set back.
function findBlockableSeats(candidates, attempt = 0) {
  expect(attempt, "attempts to find 2 blockable seats").to.be.lessThan(10);
  expect(candidates.length, "candidate seats").to.be.at.least(3);
  const pair = candidates.slice(0, 2);
  return putBlocked([...originalBlockedIds, ...pair.map(({ id }) => id)], {
    failOnStatusCode: false,
  }).then(({ status, body }) => {
    if (status === 200) {
      return putBlocked(originalBlockedIds).then(() => ({
        pair,
        rest: candidates.slice(2),
      }));
    }
    expect(body.error.code).to.eq("SEATS_HAVE_TICKETS");
    const taken = new Set(body.error.details.seatIds);
    return findBlockableSeats(
      candidates.filter(({ id }) => !taken.has(id)),
      attempt + 1,
    );
  });
}

function visitAsAdmin(path) {
  cy.visit(path, {
    onBeforeLoad(win) {
      win.localStorage.setItem("rio-token-admin", api.token);
    },
  });
}

describe("Admin halls — blocked seats", () => {
  before(() => {
    cy.intercept("GET", "**/api/admin/halls", (req) => {
      // Earlier specs loaded the halls: without this the browser revalidates and gets an
      // empty 304 instead of the list.
      delete req.headers["if-none-match"];
    }).as("halls");
    cy.visit("/admin/halls");
    logIn("admin@rio.test");
    cy.location("pathname").should("eq", "/admin/halls");
    cy.contains("Blocked seats are not counted.");

    lastResponse("@halls").then(({ request, response }) => {
      api.origin = new URL(request.url).origin;
      const oulu = response.body.find(({ theatre }) => theatre.city === "oulu").theatre;
      cy.window()
        .its("localStorage")
        .invoke("getItem", "rio-token-admin")
        .then((token) => {
          api.token = token;
          const from = todayKey();
          return adminRequest(
            "GET",
            `/api/admin/screenings?from=${from}&to=${addDays(from, 13)}&theatreId=${oulu.id}`,
          );
        })
        .then(({ body }) => {
          const candidates = body.filter(
            (item) =>
              item.published &&
              item.movie.published &&
              Date.parse(item.startsAt) > Date.now() + HOUR,
          );
          expect(candidates, "upcoming published Oulu screenings").not.to.be.empty;
          const screening = candidates.reduce((best, next) =>
            next.seatsAvailable > best.seatsAvailable ? next : best,
          );
          screeningId = screening.id;
          hallId = screening.hall.id;
        });
    });

    cy.then(() => adminRequest("GET", `/api/admin/halls/${hallId}/seats`)).then(({ body }) => {
      originalBlockedIds = body.seats.filter(({ type }) => type === "blocked").map(({ id }) => id);
      ownerSeat = body.seats.find(({ type }) => type === "owner");

      cy.request(`${api.origin}/api/screenings/${screeningId}/seats`).then((seatMap) => {
        const free = new Set(
          seatMap.body.seats.filter(({ state }) => state === "available").map(({ id }) => id),
        );
        // Back rows first: the customer specs take the first free seats, nearest the screen.
        const candidates = body.seats
          .filter(({ id, type }) => type === "normal" && free.has(id))
          .sort((a, b) => b.posY - a.posY || a.posX - b.posX);
        findBlockableSeats(candidates).then(({ pair, rest }) => {
          seatsToBlock = pair;
          seatToHold = rest[0];
        });
      });
    });
  });

  after(() => {
    if (hold) {
      cy.request({
        method: "POST",
        url: `${api.origin}/api/bookings/${hold.reference}/cancel`,
        headers: { Authorization: `Bearer ${hold.token}` },
        failOnStatusCode: false,
      });
    }
    if (originalBlockedIds) putBlocked(originalBlockedIds);
  });

  it("blocks two seats, keeps them after reload and customers cannot book them", () => {
    visitAsAdmin("/admin/screenings");
    cy.contains('nav[aria-label="Admin"] a', "Halls").click();
    cy.location("pathname").should("eq", "/admin/halls");
    cy.get(`a[href="/admin/halls/${hallId}"]`).filter(":visible").click();

    cy.contains('[role="status"]', "No unsaved changes");
    cy.contains("button", "Save").should("be.disabled");
    for (const seat of seatsToBlock) seatButton(seat, "normal").click();
    cy.contains('[role="status"]', "2 unsaved changes");
    for (const seat of seatsToBlock) {
      seatButton(seat, "blocked").should("have.attr", "aria-pressed", "true");
    }

    cy.intercept("PUT", "**/api/admin/halls/*/blocked-seats").as("save");
    cy.contains("button", "Save").click();
    cy.wait("@save").its("request.body.seatIds").should("include.members", [
      ...originalBlockedIds,
      ...seatsToBlock.map(({ id }) => id),
    ]);
    cy.contains('[role="status"]', "Changes saved");
    cy.contains('[role="status"]', "No unsaved changes");

    cy.reload();
    for (const seat of seatsToBlock) seatButton(seat, "blocked").should("exist");

    cy.visit(`/screenings/${screeningId}`, {
      onBeforeLoad(win) {
        win.localStorage.removeItem("rio-token-customer");
      },
    });
    for (const seat of seatsToBlock) seatButton(seat, "not available").should("be.disabled");
  });

  it("refuses to block a seat that someone is holding and keeps the other changes", () => {
    cy.request("POST", `${api.origin}/api/auth/register`, {
      name: "Hall Spec Customer",
      email: uniqueEmail(),
      password: PASSWORD,
    })
      .its("body.token")
      .then((token) =>
        cy
          .request({
            method: "POST",
            url: `${api.origin}/api/bookings`,
            headers: { Authorization: `Bearer ${token}` },
            body: { screeningId, seatIds: [seatToHold.id] },
          })
          .then(({ body }) => {
            hold = { reference: body.reference, token };
          }),
      );

    visitAsAdmin(`/admin/halls/${hallId}`);
    // Unblock one of the saved seats too: that change must survive the refused save.
    seatButton(seatsToBlock[0], "blocked").click();
    seatButton(seatToHold, "normal").click();
    cy.contains('[role="status"]', "2 unsaved changes");
    cy.contains("button", "Save").click();

    cy.contains('[role="alert"]', HAS_TICKETS_MESSAGE).should(
      "contain",
      `Row ${seatToHold.rowNumber} · Seat ${seatToHold.seatNumber}`,
    );
    seatButton(seatToHold, "blocked, has tickets").should("exist");
    seatButton(seatsToBlock[0], "normal").should("exist");
    cy.contains('[role="status"]', "2 unsaved changes");

    cy.contains("button", "Reset").click();
    seatButton(seatToHold, "normal").should("exist");
    seatButton(seatsToBlock[0], "blocked").should("exist");
    cy.contains('[role="status"]', "No unsaved changes");
    cy.get('[role="alert"]').should("not.exist");
  });

  it("does not let the admin block the owner's seat", () => {
    visitAsAdmin(`/admin/halls/${hallId}`);

    seatButton(ownerSeat, "owner’s seat").should("be.disabled");
    seatButton(ownerSeat, "owner’s seat").click({ force: true });
    cy.contains('[role="status"]', "No unsaved changes");
  });

  it("shows a not-found message for an unknown hall", () => {
    visitAsAdmin("/admin/halls/999999");

    cy.contains("h1", "Hall not found");
    cy.contains("a", "All halls").should("have.attr", "href", "/admin/halls");
  });
});
