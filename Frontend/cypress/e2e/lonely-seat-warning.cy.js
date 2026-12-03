// FR-011: the seat states come from a stubbed seats response, so the tests do not
// depend on how full the seeded halls are. The back row is the test row; a pattern
// gives its seats from posX 1: "x" = sold, "." = available.

const DIALOG = '[data-testid="lonely-seat-warning"]';
const AGE_DIALOG = '[data-testid="age-warning"]';
const EMAIL_INPUT = "#booking-email";
const DAY = 24 * 60 * 60 * 1000;

function openScreening({ row, hallFull = true, ageRating = "S" }) {
  const testRow = [];
  cy.intercept("GET", "**/api/screenings/*/seats", (req) => {
    // Without this the browser may revalidate and get an empty 304 instead of the seats.
    delete req.headers["if-none-match"];
    req.on("before:response", (res) => {
      const { screening, seats } = res.body;
      screening.movie.ageRating = ageRating;
      screening.startsAt = new Date(Date.now() + DAY).toISOString();
      const backRow = Math.max(...seats.map((seat) => seat.posY));
      for (const seat of seats) {
        if (seat.state === "owner" || seat.state === "blocked") continue;
        if (seat.posY === backRow) {
          seat.state = row[seat.posX - 1] === "x" ? "sold" : "available";
        } else {
          seat.state = hallFull ? "sold" : "available";
        }
      }
      testRow.splice(0, testRow.length, ...seats.filter((seat) => seat.posY === backRow));
    });
  });
  cy.intercept("POST", "**/api/bookings", cy.spy().as("hold"));
  cy.visit("/movies?city=oulu");
  cy.get('a[href^="/movies/"]').first().click();
  cy.get('a[href^="/screenings/"]').first().click();
  cy.get('[data-testid="seat-map"]').should("be.visible");
  return cy.then(() => {
    expect(testRow, "back row seats").to.have.length(row.length);
    // Yields a lookup of the back row seats by posX.
    return (posX) => testRow.find((seat) => seat.posX === posX);
  });
}

const seatText = (seat) => `Row ${seat.rowNumber} · Seat ${seat.seatNumber}`;

function toggleSeat(seat) {
  cy.get(`[aria-label^="Row ${seat.rowNumber}, seat ${seat.seatNumber},"]`).click();
}

function clickContinue() {
  cy.contains("button", /^Continue$/).click();
}

function backToSeats() {
  cy.get("aside form").contains("button", "Change seats").click();
  cy.get(EMAIL_INPUT).should("not.exist");
}

function expectEmailStepWithoutWarning() {
  cy.get(EMAIL_INPUT).should("be.visible");
  cy.get(DIALOG).should("not.be.visible");
}

// cy.press() sends Escape without a key code, which Chromium does not treat as a
// close request for a <dialog>. A DevTools protocol key event is a real key press.
function pressEscape() {
  const key = { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 };
  const dispatch = (type) =>
    Cypress.automation("remote:debugger:protocol", {
      command: "Input.dispatchKeyEvent",
      params: { type, ...key },
    });
  cy.then(() => dispatch("keyDown").then(() => dispatch("keyUp")));
}

describe("Lonely seat warning", () => {
  it("warns about a new single empty seat and remembers Continue anyway per selection", () => {
    openScreening({ row: "xxx....xxx" }).then((seatAt) => {
      toggleSeat(seatAt(5));
      clickContinue();
      cy.get(DIALOG)
        .should("be.visible")
        .and("contain", "Please don’t leave single empty seats")
        .and("contain", "leave a single empty seat that is hard to sell:")
        .and("contain", seatText(seatAt(4)))
        .and("not.contain", seatText(seatAt(6)));
      cy.get(DIALOG).contains("button", "Change seats").should("be.focused").click();

      cy.get(DIALOG).should("not.be.visible");
      cy.contains("button", /^Continue$/).should("be.focused");
      cy.get(`[aria-label^="Row ${seatAt(5).rowNumber}, seat ${seatAt(5).seatNumber}, selected"]`);
      cy.contains("h2", "Your tickets (1)");
      cy.get(EMAIL_INPUT).should("not.exist");

      clickContinue();
      cy.get(DIALOG).should("be.visible");
      pressEscape();
      cy.get(DIALOG).should("not.be.visible");
      cy.get(EMAIL_INPUT).should("not.exist");
      cy.get("@hold").should("not.have.been.called");

      clickContinue();
      cy.get(DIALOG).contains("button", "Continue anyway").click();
      expectEmailStepWithoutWarning();

      // Same seats again: the confirmation still holds.
      backToSeats();
      clickContinue();
      expectEmailStepWithoutWarning();

      // Another seat: 7 would now be left alone, so the warning comes back.
      backToSeats();
      toggleSeat(seatAt(5));
      toggleSeat(seatAt(6));
      clickContinue();
      cy.get(DIALOG)
        .should("be.visible")
        .and("contain", seatText(seatAt(7)))
        .and("not.contain", seatText(seatAt(4)));
      cy.get("@hold").should("not.have.been.called");
    });
  });

  it("does not warn when the selection fills a gap or leaves two seats together", () => {
    openScreening({ row: "x.x...xxxx" }).then((seatAt) => {
      // 2 is already a single empty seat; taking it fills the gap.
      toggleSeat(seatAt(2));
      clickContinue();
      expectEmailStepWithoutWarning();

      // 4 leaves 5 and 6 together; the old gap at 2 does not count.
      backToSeats();
      toggleSeat(seatAt(2));
      toggleSeat(seatAt(4));
      clickContinue();
      expectEmailStepWithoutWarning();
    });
  });

  it("does not warn when one seat is left over in the gap anyway", () => {
    openScreening({ row: "x....xxxxx" }).then((seatAt) => {
      // 4 free seats, 3 tickets: one seat stays empty wherever they sit.
      [3, 4, 5].forEach((posX) => toggleSeat(seatAt(posX)));
      clickContinue();
      expectEmailStepWithoutWarning();
    });
  });

  it("warns when the single empty seat was avoidable in the gap", () => {
    openScreening({ row: "x....xxxxx" }).then((seatAt) => {
      // 4 free seats, 2 tickets in the middle: sitting at one end would leave 2 together.
      [3, 4].forEach((posX) => toggleSeat(seatAt(posX)));
      clickContinue();
      cy.get(DIALOG)
        .should("be.visible")
        .and("contain", "leave single empty seats that are hard to sell:")
        .and("contain", seatText(seatAt(2)))
        .and("contain", seatText(seatAt(5)));
    });
  });

  it("warns about a single empty seat at the end of the row", () => {
    cy.viewport(375, 667);
    openScreening({ row: "xxxxxxx..." }).then((seatAt) => {
      toggleSeat(seatAt(9));
      clickContinue();
      cy.get(DIALOG)
        .should("be.visible")
        .and("contain", seatText(seatAt(8)))
        .and("contain", seatText(seatAt(10)));
      cy.document().then((doc) => {
        expect(doc.documentElement.scrollWidth, "no horizontal scroll").to.be.at.most(375);
      });
    });
  });

  it("does not warn when the hall is at most half full", () => {
    openScreening({ row: "xxx....xxx", hallFull: false }).then((seatAt) => {
      toggleSeat(seatAt(5));
      clickContinue();
      expectEmailStepWithoutWarning();
    });
  });

  it("shows the lonely seat warning before the age rating warning", () => {
    openScreening({ row: "xxx....xxx", ageRating: "K-16" }).then((seatAt) => {
      toggleSeat(seatAt(5));
      clickContinue();
      cy.get(DIALOG).should("be.visible");
      cy.get(AGE_DIALOG).should("not.be.visible");
      cy.get(DIALOG).contains("button", "Continue anyway").click();

      cy.get(DIALOG).should("not.be.visible");
      cy.get(AGE_DIALOG).should("be.visible");
      cy.contains("button", "I understand, continue").click();
      cy.get(EMAIL_INPUT).should("be.visible").and("be.focused");
      cy.get("@hold").should("not.have.been.called");
    });
  });
});
