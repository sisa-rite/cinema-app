// Cashier view: find bookings and mark reservations as paid (FR-027, FR-028). Runs against
// the real backend and database; one state that cannot be created from the browser is stubbed.
import { formatPrice } from "../../src/utils/format.js";
import { signUp, uniqueEmail } from "../support/customerAccount.js";
import { payHold } from "../support/customerFlow.js";
import {
  cancelWithToken,
  customerToken,
  findReservableScreening,
  holdSeat,
  reserveHold,
} from "../support/reservationFlow.js";
import { logInAsAdmin, logInAsCashier as cashierLogIn } from "../support/staffLogin.js";

// cy.contains() normalises the non-breaking space that fi-FI puts before "€".
function price(amount) {
  return formatPrice(amount).replace(/\s/g, " ");
}

function bookingCard(reference) {
  return cy.contains('[data-testid="cashier-booking-card"]', reference);
}

// Signs up a new customer and reserves one seat; yields the reservation and the token.
function reserveAsNewCustomer(name, email, screeningId) {
  signUp(name, email);
  cy.location("pathname").should("eq", "/my-bookings");
  return holdSeat(screeningId)
    .then(() => reserveHold())
    .then((reservation) => customerToken().then((token) => ({ reservation, token })));
}

// The customer session stays: cashier and customer are separate areas. "Sell tickets" is the
// default tab (cashier-sales.cy.js), so this opens "Find booking".
function logInAsCashier() {
  cashierLogIn();
  cy.contains('[role="tab"]', "Sell tickets").should("have.attr", "aria-selected", "true");
  cy.contains('[role="tab"]', "Find booking").click();
  cy.location("search").should("eq", "?tab=find");
}

function search(mode, value) {
  cy.intercept("GET", "**/api/cashier/bookings*").as("search");
  cy.contains("label", mode).click();
  cy.get(mode === "Booking reference" ? "#cashier-reference" : "#cashier-email")
    .clear()
    .type(value);
  cy.contains("button", /^Find$/).click();
}

// Stays on purpose: the payment deadline cannot be moved from Cypress, so the server's
// answer to marking a reservation as paid after it is stubbed.
function stubExpiredMarkPaid(reference) {
  cy.intercept("POST", `**/api/cashier/bookings/${reference}/mark-paid`, {
    statusCode: 409,
    body: {
      error: {
        code: "RESERVATION_EXPIRED",
        message: "The reservation payment deadline has passed.",
      },
    },
  }).as("expiredMarkPaid");
}

describe("Cashier", () => {
  it("finds a reservation by reference and marks it as paid", () => {
    const email = uniqueEmail();
    findReservableScreening().then(({ id }) => {
      reserveAsNewCustomer("Counter Customer", email, id).then(({ reservation }) => {
        const { reference } = reservation;
        logInAsCashier();
        cy.title().should("eq", "Cashier — Rio Theatres");
        cy.contains("Search by booking reference or customer e-mail.");

        // Typed in lower case, shown and sent in upper case; Enter submits.
        cy.intercept("GET", "**/api/cashier/bookings*").as("search");
        cy.get("#cashier-reference").type(`${reference.toLowerCase()}{enter}`);
        cy.get("#cashier-reference").should("have.value", reference);
        cy.wait("@search").its("request.url").should("contain", `reference=${reference}`);

        cy.intercept("POST", "**/api/cashier/bookings/*/mark-paid").as("markPaid");
        bookingCard(reference).within(() => {
          cy.get('[data-testid="booking-status"]').should("have.text", "Reserved");
          cy.contains("Counter Customer");
          cy.contains(email);
          cy.contains("Pay by");
          cy.contains(price(reservation.totalPrice));
          cy.contains("button", "Mark as paid").click();
        });

        cy.get('[data-testid="mark-paid-dialog"]')
          .should("be.visible")
          .within(() => {
            cy.contains("h2", `Mark booking ${reference} as paid?`);
            cy.contains(
              `Total ${price(reservation.totalPrice)}. Take the payment from the customer first.`,
            );
            cy.contains("button", "Back").should("be.focused").click();
          });
        cy.get('[data-testid="mark-paid-dialog"]').should("not.be.visible");
        cy.get("@markPaid.all").should("have.length", 0);
        bookingCard(reference).find('[data-testid="booking-status"]').should("have.text", "Reserved");

        bookingCard(reference).contains("button", "Mark as paid").click();
        cy.get('[data-testid="mark-paid-dialog"]').contains("button", "Mark as paid").click();
        cy.wait("@markPaid").its("response.body.status").should("eq", "paid");

        bookingCard(reference).within(() => {
          cy.get('[data-testid="booking-status"]').should("have.text", "Paid");
          cy.contains("p", /^Paid \d/);
          cy.contains('[role="status"]', `Booking ${reference} marked as paid.`).should("be.focused");
          cy.contains("button", "Mark as paid").should("not.exist");
        });

        // The customer is still logged in in their own area.
        cy.contains("button", "Log out").click();
        cy.location("pathname").should("eq", "/cashier/login");
        cy.visit("/my-bookings");
        cy.contains('[data-testid="booking-card"]', reference)
          .find('[data-testid="booking-status"]')
          .should("have.text", "Paid");
      });
    });
  });

  it("lists a customer's reserved and paid bookings by e-mail", () => {
    const email = uniqueEmail();
    findReservableScreening().then(({ id, apiOrigin }) => {
      reserveAsNewCustomer("Regular Customer", email, id).then(({ reservation, token }) => {
        holdSeat(id).then(({ hold: paid }) => {
          payHold();

          cy.viewport(375, 812);
          logInAsCashier();
          search("Customer e-mail", email.toUpperCase());
          cy.get('[data-testid="cashier-booking-card"]').should("have.length", 2);

          bookingCard(reservation.reference).within(() => {
            cy.get('[data-testid="booking-status"]').should("have.text", "Reserved");
            cy.contains("button", "Mark as paid").should("be.visible");
          });
          bookingCard(paid.reference).within(() => {
            cy.get('[data-testid="booking-status"]').should("have.text", "Paid");
            cy.contains("p", /^Paid \d/);
            cy.contains("button", "Mark as paid").should("not.exist");
          });
          cy.document().its("documentElement.scrollWidth").should("be.lte", 375);

          cancelWithToken(apiOrigin, reservation.reference, token);
        });
      });
    });
  });

  it("finds nothing for an unknown customer or another theatre's booking", () => {
    findReservableScreening("tampere").then(({ id }) => {
      holdSeat(id, { guestEmail: uniqueEmail() }).then(({ hold }) => {
        logInAsCashier();

        search("Customer e-mail", "not-an-e-mail");
        cy.wait("@search").its("response.statusCode").should("eq", 400);
        cy.get("#cashier-email")
          .should("have.attr", "aria-invalid", "true")
          .and("have.attr", "aria-describedby", "cashier-email-error");
        cy.get("#cashier-email-error").should("have.text", "Invalid e-mail address");

        search("Customer e-mail", uniqueEmail());
        cy.contains('[role="status"]', "No upcoming booking found in your theatre.");

        // A Tampere hold is not visible to the Oulu cashier.
        search("Booking reference", hold.reference);
        cy.wait("@search").its("response.body.bookings").should("deep.eq", []);
        cy.contains('[role="status"]', "No upcoming booking found in your theatre.");
      });
    });
  });

  it("explains an expired reservation and searches again", () => {
    findReservableScreening().then(({ id, apiOrigin }) => {
      reserveAsNewCustomer("Late Customer", uniqueEmail(), id).then(({ reservation, token }) => {
        const { reference } = reservation;
        logInAsCashier();
        search("Booking reference", reference);
        bookingCard(reference).contains("button", "Mark as paid").click();

        stubExpiredMarkPaid(reference);
        cy.get("@search.all").its("length").then((searchesBefore) => {
          cy.get('[data-testid="mark-paid-dialog"]').contains("button", "Mark as paid").click();
          cy.wait("@expiredMarkPaid");
          cy.contains('[role="alert"]', "The payment deadline has passed. The reservation has expired.");
          cy.get("@search.all").its("length").should("be.gt", searchesBefore);
        });
        // The message stays after the refreshed list arrives.
        bookingCard(reference).should("exist");
        cy.contains('[role="alert"]', "The payment deadline has passed. The reservation has expired.");

        cancelWithToken(apiOrigin, reference, token);
      });
    });
  });

  it("switches tabs with the mouse and the keyboard and keeps the tab in the URL", () => {
    cashierLogIn();
    cy.location("search").should("eq", "");
    cy.contains('[role="tab"]', "Sell tickets")
      .should("have.attr", "aria-selected", "true")
      .and("have.attr", "tabindex", "0");
    cy.get("#cashier-panel-sell").should("be.visible").and("contain", "Screenings");
    cy.get("#cashier-panel-find").should("not.be.visible");

    cy.contains('[role="tab"]', "Find booking")
      .should("have.attr", "aria-selected", "false")
      .and("have.attr", "tabindex", "-1")
      .click();
    cy.location("search").should("eq", "?tab=find");
    cy.get("#cashier-reference").type("rio-abc");

    cy.get("#cashier-tab-find").focus().trigger("keydown", { key: "ArrowLeft" });
    cy.focused().should("have.id", "cashier-tab-sell").and("have.attr", "aria-selected", "true");
    cy.location("search").should("eq", "?tab=sell");
    cy.get("#cashier-panel-sell").should("be.visible");
    cy.get("#cashier-panel-find").should("not.be.visible");

    cy.focused().should("have.id", "cashier-tab-sell").trigger("keydown", { key: "ArrowRight" });
    cy.focused().should("have.id", "cashier-tab-find").and("have.attr", "aria-selected", "true");
    cy.location("search").should("eq", "?tab=find");
    // The search typed before switching is still there.
    cy.get("#cashier-reference").should("have.value", "RIO-ABC");

    cy.focused().trigger("keydown", { key: "Home" });
    cy.focused().should("have.id", "cashier-tab-sell");
    cy.focused().trigger("keydown", { key: "End" });
    cy.focused().should("have.id", "cashier-tab-find");
    cy.reload();
    cy.contains('[role="tab"]', "Find booking").should("have.attr", "aria-selected", "true");
    cy.get("#cashier-panel-find").should("be.visible");
  });

  it("sends guests and admins to the cashier login", () => {
    cy.visit("/cashier");
    cy.location("pathname").should("eq", "/cashier/login");
    cy.location("search").should("eq", `?redirect=${encodeURIComponent("/cashier")}`);

    // An admin session is not a cashier session.
    logInAsAdmin();
    cy.visit("/cashier");
    cy.location("pathname").should("eq", "/cashier/login");
    cy.location("search").should("eq", `?redirect=${encodeURIComponent("/cashier")}`);
    cy.contains("h1", "Cashier login");
  });
});
