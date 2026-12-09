import { logIn, PASSWORD, uniqueEmail } from "../support/customerAccount.js";
import { cancelWithToken, findReservableScreening } from "../support/reservationFlow.js";

const VIEWPORTS = [
  { width: 375, height: 812 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
];
const AVAILABLE_SEATS = '[data-testid="seat-map"] button[aria-label$=", available"]';
const CUSTOMER_NAME = "Responsive E2E Customer";

let apiOrigin;
let customerEmail;
let customerToken;
let screeningPath;
let moviePath;
let checkoutReference;
let confirmationReference;

function visitLoggedOut(path) {
  cy.visit(path, {
    onBeforeLoad(win) {
      win.localStorage.removeItem("rio-token-customer");
    },
  });
}

function logInCustomer() {
  visitLoggedOut("/login");
  logIn(customerEmail);
  cy.location("pathname").should("eq", "/my-bookings");
}

function assertLoaded() {
  cy.get("main").should(($main) => {
    expect($main.text()).not.to.match(/Loading(?:…|\.\.\.)/);
    expect($main.find('[class*="animate-pulse"]')).to.have.length(0);
  });
}

function assertNoHorizontalPageScroll() {
  cy.document().should((doc) => {
    expect(doc.documentElement.scrollWidth, "page scroll width").to.be.at.most(
      doc.documentElement.clientWidth,
    );
  });
}

function visitPage(page) {
  switch (page) {
    case "home":
      visitLoggedOut("/");
      cy.contains("a", "Cinema RIO Oulu").should("be.visible");
      break;
    case "programme":
      visitLoggedOut("/movies?city=oulu");
      cy.get('a[href^="/movies/"]').should("have.length.at.least", 1).first().should("be.visible");
      break;
    case "movie-detail":
      visitLoggedOut(moviePath);
      cy.get("main h1").should("be.visible");
      break;
    case "screening":
      visitLoggedOut(screeningPath);
      cy.get('[data-testid="seat-map"]').should("be.visible");
      cy.get(AVAILABLE_SEATS).should("have.length.at.least", 2).then(($seats) => {
        cy.wrap($seats[0]).click();
        cy.wrap($seats[1]).click();
      });
      cy.contains("h2", "Your tickets (2)").should("be.visible");
      break;
    case "checkout":
      logInCustomer();
      cy.visit(`/checkout/${checkoutReference}`);
      cy.get('[data-testid="booking-reference"]').should("have.text", checkoutReference);
      cy.get('ul[aria-label="Your seats"] li').should("have.length", 2);
      break;
    case "confirmation":
      logInCustomer();
      cy.visit(`/checkout/${confirmationReference}`);
      cy.get('[data-testid="booking-confirmation"]').should("be.visible");
      cy.get('[data-testid="booking-reference"]').should("have.text", confirmationReference);
      break;
    case "login":
      visitLoggedOut("/login");
      cy.get("#login-email").should("be.visible");
      break;
    case "signup":
      visitLoggedOut("/signup");
      cy.get("#signup-name").should("be.visible");
      break;
    case "my-bookings":
      logInCustomer();
      cy.visit("/my-bookings");
      cy.contains("h1", "My bookings").should("be.visible");
      cy.get('[data-testid="booking-card"]').should("have.length.at.least", 1);
      break;
    case "private-screening":
      visitLoggedOut("/private-screening");
      cy.contains("h1", "A whole screening just for you").should("be.visible");
      break;
    default:
      throw new Error(`Unknown responsive page: ${page}`);
  }
}

describe("NFR-005 responsive customer pages", () => {
  before(() => {
    customerEmail = uniqueEmail();

    findReservableScreening().then(({ id, apiOrigin: origin }) => {
      apiOrigin = origin;
      screeningPath = `/screenings/${id}`;

      cy.request(`${apiOrigin}/api/screenings/${id}/seats`).then(({ body }) => {
        moviePath = `/movies/${body.screening.movie.id}?city=oulu`;
        const seatIds = body.seats
          .filter((seat) => seat.state === "available")
          .slice(0, 3)
          .map((seat) => seat.id);
        expect(seatIds, "three available seats for responsive test bookings").to.have.length(3);

        cy.request("POST", `${apiOrigin}/api/auth/register`, {
          name: CUSTOMER_NAME,
          email: customerEmail,
          password: PASSWORD,
        }).then(({ body: account }) => {
          customerToken = account.token;
          const headers = { Authorization: `Bearer ${customerToken}` };

          cy.request({
            method: "POST",
            url: `${apiOrigin}/api/bookings`,
            headers,
            body: { screeningId: id, seatIds: seatIds.slice(0, 2) },
          }).then(({ body: booking }) => {
            checkoutReference = booking.reference;

            cy.request({
              method: "POST",
              url: `${apiOrigin}/api/bookings`,
              headers,
              body: { screeningId: id, seatIds: seatIds.slice(2) },
            }).then(({ body: confirmationBooking }) => {
              confirmationReference = confirmationBooking.reference;
              cy.request({
                method: "POST",
                url: `${apiOrigin}/api/bookings/${confirmationReference}/pay`,
                headers,
                body: { acceptNoRefund: true },
              }).its("status").should("eq", 200);
            });
          });
        });
      });
    });
  });

  after(() => {
    if (checkoutReference && customerToken) {
      cancelWithToken(apiOrigin, checkoutReference, customerToken);
    }
  });

  for (const page of [
    "home",
    "programme",
    "movie-detail",
    "screening",
    "checkout",
    "confirmation",
    "login",
    "signup",
    "my-bookings",
    "private-screening",
  ]) {
    for (const { width, height } of VIEWPORTS) {
      it(`${page} has no horizontal page scroll at ${width}px`, () => {
        cy.viewport(width, height);
        visitPage(page);
        assertLoaded();
        assertNoHorizontalPageScroll();

        if (page === "screening" && width === 375) {
          cy.get(".seat-map > .overflow-x-auto").should(($container) => {
            const element = $container[0];
            expect(getComputedStyle(element).overflowX).to.match(/^(auto|scroll)$/);
          });
        }

        cy.screenshot(`nfr-005/${page}-${width}`, {
          capture: "fullPage",
          timeout: 90000,
        });
      });
    }
  }
});
