// Payment edge cases in guest checkout (FR-007, FR-009). Every hold is real; only the two
// pay answers that cannot be created from the browser (expired hold, sales closed) are stubbed.
import { formatPrice } from "../../src/utils/format.js";
import { uniqueEmail } from "../support/customerAccount.js";
import {
  NO_REFUND_LABEL,
  findOuluScreening,
  holdAsGuest,
  payButton,
  payHold,
} from "../support/customerFlow.js";

const SEAT_LIST = 'ul[aria-label="Your seats"]';

// Stays on purpose: a real hold expires only after 15 minutes and a screening cannot be
// moved into the past, so the server's answer to the pay request is stubbed.
function stubPayError(code, message) {
  cy.intercept("POST", "**/api/bookings/*/pay", {
    statusCode: 409,
    body: { error: { code, message } },
  }).as("pay");
}

function expectConfirmation(hold) {
  cy.get('[data-testid="booking-confirmation"]')
    .should("be.visible")
    .within(() => {
      cy.contains("h1", "Your tickets are confirmed");
      cy.get('[data-testid="booking-reference"]').should("have.text", hold.reference);
      cy.get(`${SEAT_LIST} li`).should("have.length", hold.seats.length);
      hold.seats.forEach(({ rowNumber, seatNumber }) => {
        cy.contains(`${SEAT_LIST} li`, `Row ${rowNumber} · Seat ${seatNumber}`);
      });
      // formatPrice uses a no-break space, which cy.contains() does not match in its argument.
      cy.contains("p", "Total").should("contain", formatPrice(hold.totalPrice));
    });
  cy.contains("label", NO_REFUND_LABEL).should("not.exist");
  payButton().should("not.exist");
}

describe("Payment errors", () => {
  it("shows the expired view without Pay and leads back to the seats when the hold expired", () => {
    findOuluScreening().then((screeningId) => {
      holdAsGuest(screeningId, uniqueEmail());
      stubPayError("HOLD_EXPIRED", "The hold has expired.");
      cy.contains("label", NO_REFUND_LABEL).click();
      payButton().click();
      cy.wait("@pay");

      cy.contains("h1", "Your hold has expired.");
      cy.contains("Your seats have been released for other customers.");
      payButton().should("not.exist");
      cy.contains("a", "Choose seats again")
        .should("have.attr", "href", `/screenings/${screeningId}`)
        .click();
      cy.location("pathname").should("eq", `/screenings/${screeningId}`);
      cy.get('[data-testid="seat-map"]').should("be.visible");
    });
  });

  it("explains that sales have closed and shows no confirmation", () => {
    findOuluScreening().then((screeningId) => {
      holdAsGuest(screeningId, uniqueEmail());
      stubPayError("SALES_CLOSED", "The screening has started.");
      cy.contains("label", NO_REFUND_LABEL).click();
      payButton().click();
      cy.wait("@pay");

      cy.contains("h1", "Sales for this screening have closed.");
      cy.contains("The screening has already started, so your seats could not be paid for.");
      cy.contains("a", "Back to movies").should("have.attr", "href", "/movies?city=oulu");
      cy.get('[data-testid="booking-confirmation"]').should("not.exist");
      payButton().should("not.exist");
    });
  });

  it("sends one pay request when Pay is clicked twice quickly", () => {
    findOuluScreening().then((screeningId) => {
      holdAsGuest(screeningId, uniqueEmail()).then((hold) => {
        cy.intercept("POST", `**/api/bookings/${hold.reference}/pay`).as("pay");
        cy.contains("label", NO_REFUND_LABEL).click();
        // Both clicks run in one task, before React re-renders the button as disabled.
        payButton()
          .should("be.enabled")
          .then(($button) => {
            $button[0].click();
            $button[0].click();
          });

        cy.get('[data-testid="booking-confirmation"]')
          .should("be.visible")
          .find('[data-testid="booking-reference"]')
          .should("have.text", hold.reference);
        cy.wait("@pay").its("response.statusCode").should("eq", 200);
        cy.get("@pay.all").should("have.length", 1);
      });
    });
  });

  it("enables Pay only while the no-refund notice is confirmed", () => {
    findOuluScreening().then((screeningId) => {
      holdAsGuest(screeningId, uniqueEmail());
      cy.intercept("POST", "**/api/bookings/*/pay").as("pay");
      cy.contains("Paid tickets cannot be refunded or cancelled.");
      cy.contains("label", NO_REFUND_LABEL).find('input[type="checkbox"]').as("noRefund");

      cy.get("@noRefund").should("not.be.checked");
      payButton().should("be.disabled");
      cy.get("@noRefund").check();
      payButton().should("be.enabled");
      cy.get("@noRefund").uncheck();
      payButton().should("be.disabled");
      cy.get("@pay.all").should("have.length", 0);
    });
  });

  it("shows the confirmation, not the payment form, when a paid booking is opened again", () => {
    findOuluScreening().then((screeningId) => {
      holdAsGuest(screeningId, uniqueEmail(), 2).then((hold) => {
        payHold();
        expectConfirmation(hold);

        cy.reload();
        expectConfirmation(hold);

        cy.visit(`/checkout/${hold.reference}`);
        expectConfirmation(hold);
      });
    });
  });

  it("asks for the e-mail before showing a guest booking opened without it", () => {
    const email = uniqueEmail();
    findOuluScreening().then((screeningId) => {
      holdAsGuest(screeningId, email).then((hold) => {
        // The checkout stores the e-mail once the booking has loaded; wait for it, or the
        // stored e-mail could come back after it was cleared.
        cy.get('[data-testid="booking-reference"]').should("have.text", hold.reference);
        // A new tab, or a link opened in another browser, has no stored e-mail.
        cy.visit(`/checkout/${hold.reference}`, {
          onBeforeLoad(win) {
            win.sessionStorage.clear();
          },
        });

        cy.contains("h1", "Find your booking");
        cy.get("#checkout-email").should("have.value", "");
        cy.get('[data-testid="booking-reference"]').should("not.exist");
        cy.get(SEAT_LIST).should("not.exist");
        payButton().should("not.exist");

        cy.get("#checkout-email").type(email);
        cy.contains("button", "Show my booking").click();
        cy.get('[data-testid="booking-reference"]').should("have.text", hold.reference);
        cy.get(`${SEAT_LIST} li`).should("have.length", 1);
      });
    });
  });
});
