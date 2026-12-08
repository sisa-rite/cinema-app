// Runs against the real backend with the seeded admin account and movies.
// The tests share one screening and run in order; the delete test removes it again.
// The sales overview test (FR-035) creates its own screening in Oulu Hall 1, 70–369 days ahead.
// It STAYS in the database: it has paid tickets, so it cannot be deleted (BR-008).
// `npm run seed -- --reset` in Backend/ removes it locally.
import { addDays, formatPrice, helsinkiDateTimeToIso, todayKey } from "../../src/utils/format.js";
import { uniqueEmail } from "../support/customerAccount.js";
import { lastResponse } from "../support/customerFlow.js";
import { logIn } from "../support/staffLogin.js";

// 40–59 days ahead, outside the seeded 14 days and different between repeated local runs.
const day = addDays(todayKey(), 40 + (Math.floor(Date.now() / 60_000) % 20));
const listUrl = `/admin/screenings?from=${day}`;
const startTime = "18:00";
const priceBeforePublishing = "Set a price greater than 0 € before publishing";
const lockedRowMessage = "Has tickets — cannot be changed";
let movieTitle;
let screeningId;

function visitAsAdmin(path) {
  cy.visit(path);
  logIn("admin@rio.test");
  cy.location().should(({ pathname, search }) => expect(`${pathname}${search}`).to.eq(path));
}

function fillScreening({ time, price, published = false }) {
  cy.get("#screening-movieId option").then((options) => {
    const option = [...options].find((item) => item.value && !item.text.endsWith("(hidden)"));
    movieTitle = option.text;
    cy.get("#screening-movieId").select(option.value);
  });
  cy.get("#screening-hallId option").then((options) => {
    cy.get("#screening-hallId").select([...options].find((item) => item.value).value);
  });
  cy.get("#screening-dayKey").type(day);
  cy.get("#screening-time").type(time);
  cy.get("#screening-basePrice").clear().type(price);
  if (published) cy.get("#screening-published").check();
}

function screeningRow() {
  return cy.contains('table [data-testid="screening-row"]', `${startTime}–`);
}

describe("Admin screenings", () => {
  it("creates an unpublished screening and shows it in the list", () => {
    cy.intercept("POST", "**/api/admin/screenings").as("createScreening");
    visitAsAdmin("/admin/screenings/new");
    cy.title().should("eq", "New screening — Admin — Rio Theatres");

    fillScreening({ time: startTime, price: "11.5" });
    cy.contains("Hall busy 17:48–");
    cy.contains("button", "Create screening").click();

    cy.wait("@createScreening").its("response.statusCode").should("eq", 201);
    cy.location("pathname").should("match", /^\/admin\/screenings\/\d+$/);
    cy.location("pathname").then((pathname) => {
      screeningId = Number(pathname.split("/").pop());
    });
    cy.get('[role="status"]').should("have.text", "Screening created");

    cy.visit(listUrl);
    cy.then(() => screeningRow().should("contain", movieTitle).and("contain", "Hidden"));
  });

  it("edits the price and keeps it after reload", () => {
    visitAsAdmin(`/admin/screenings/${screeningId}`);

    cy.contains("button", "Save changes").should("be.disabled");
    cy.get("#screening-basePrice").clear().type("13.25");
    cy.contains("button", "Save changes").click();
    cy.get('[role="status"]').should("have.text", "Changes saved");

    cy.reload();
    cy.get("#screening-basePrice").should("have.value", "13.25");
    cy.get("#screening-time").should("have.value", startTime);
  });

  it("publishes the screening from the list", () => {
    visitAsAdmin(listUrl);

    screeningRow().within(() => {
      cy.contains("button", "Publish").click();
      cy.contains("Published");
      cy.contains("button", "Hide").should("be.enabled");
    });
  });

  it("lists the overlapping screening when the hall is busy", () => {
    visitAsAdmin("/admin/screenings/new");

    fillScreening({ time: "18:30", price: "10" });
    cy.contains("button", "Create screening").click();

    cy.get('[role="alert"]')
      .should("contain", "This time overlaps another screening in the same hall")
      .find(`a[href="/admin/screenings/${screeningId}"]`)
      .should("have.text", movieTitle);
    cy.location("pathname").should("eq", "/admin/screenings/new");
  });

  it("locks a screening that has tickets", () => {
    cy.intercept({ method: "GET", pathname: "/api/admin/screenings" }, (request) => {
      // In dev, StrictMode aborts the first request; on("response") ignores aborted ones.
      // The faked body must not be cached, or the next test gets it back on a 304.
      delete request.headers["if-none-match"];
      request.on("response", (response) => {
        delete response.headers.etag;
        response.headers["cache-control"] = "no-store";
        response.body = response.body.map((screening) =>
          screening.id === screeningId ? { ...screening, ticketsSold: 3 } : screening,
        );
      });
    });
    visitAsAdmin(listUrl);

    screeningRow().within(() => {
      cy.contains("3 sold · 0 held");
      cy.contains("button", "Hide").should("be.disabled");
      cy.contains("button", "Delete").should("be.disabled");
      cy.contains(lockedRowMessage);
    });
  });

  it("deletes the screening after confirmation", () => {
    visitAsAdmin(listUrl);

    screeningRow().contains("button", "Delete").click();
    cy.get("dialog[open]").within(() => {
      cy.contains("h2", "Delete screening?");
      cy.contains(movieTitle);
      cy.contains("button", "Delete").click();
    });

    cy.get("dialog[open]").should("not.exist");
    cy.contains('[role="status"]', "Screening deleted");
    cy.contains('table [data-testid="screening-row"]', `${startTime}–`).should("not.exist");
  });

  it("asks for a price before publishing without sending a request", () => {
    cy.intercept("POST", "**/api/admin/screenings").as("createScreening");
    visitAsAdmin("/admin/screenings/new");

    fillScreening({ time: "21:00", price: "0", published: true });
    cy.contains("button", "Create screening").click();

    cy.get("#screening-basePrice")
      .should("have.attr", "aria-invalid", "true")
      .and("have.focus");
    cy.get("#screening-basePrice-error").should("have.text", priceBeforePublishing);
    cy.get("@createScreening.all").should("have.length", 0);
  });
});

describe("Admin sales overview", () => {
  // Far from the other specs' days, so reruns rarely meet the paid screening of an earlier run.
  const salesDay = addDays(todayKey(), 70 + (Math.floor(Date.now() / 60_000) % 300));
  const salesListUrl = `/admin/screenings?from=${salesDay}`;
  const salesTime = "15:00";

  function salesRow() {
    return cy.contains('table [data-testid="screening-row"]', `${salesTime}–`);
  }

  function expectSales({ sold, reserved, available, revenue }) {
    salesRow().within(() => {
      cy.get('[data-testid="sales-sold"]').should("have.text", String(sold));
      cy.get('[data-testid="sales-reserved"]').should("have.text", String(reserved));
      cy.get('[data-testid="sales-available"]').should("have.text", String(available));
      cy.get('[data-testid="sales-revenue"]').should("have.text", formatPrice(revenue));
    });
  }

  it("shows sold, reserved and available seats and the revenue per screening", () => {
    cy.intercept("GET", "**/api/admin/halls", (req) => {
      // Earlier specs loaded the halls: without this the browser revalidates and gets an
      // empty 304 instead of the list.
      delete req.headers["if-none-match"];
    }).as("halls");
    visitAsAdmin(salesListUrl);
    // The theatre filter is built from the halls, so they have arrived once it shows Oulu.
    cy.contains("fieldset label", "Oulu");
    lastResponse("@halls").then(({ request, response }) => {
      const origin = new URL(request.url).origin;
      const hall = response.body.find(({ name, theatre }) => theatre.city === "oulu" && name === "Hall 1");

      cy.window()
        .its("localStorage")
        .invoke("getItem", "rio-token-admin")
        .then((token) => {
          const headers = { Authorization: `Bearer ${token}` };
          cy.request({ url: `${origin}/api/admin/movies`, headers })
            .its("body")
            .then((movies) =>
              cy.request({
                method: "POST",
                url: `${origin}/api/admin/screenings`,
                headers,
                body: {
                  movieId: movies.find(({ published }) => published).id,
                  hallId: hall.id,
                  startsAt: helsinkiDateTimeToIso(salesDay, salesTime),
                  basePrice: 9.5,
                  published: true,
                },
              }),
            )
            .its("body.id")
            .as("salesScreeningId");
          cy.wrap(origin).as("apiOrigin");
        });
    });

    cy.reload();
    expectSales({ sold: 0, reserved: 0, available: 99, revenue: 0 });

    // A guest buys 2 tickets: hold, then the simulated online payment.
    cy.get("@apiOrigin").then((origin) =>
      cy.get("@salesScreeningId").then((screeningId) => {
        const email = uniqueEmail();
        cy.request(`${origin}/api/screenings/${screeningId}/seats`)
          .its("body.seats")
          .then((seats) => {
            const seatIds = seats
              .filter(({ state }) => state === "available")
              .slice(0, 2)
              .map(({ id }) => id);
            return cy.request("POST", `${origin}/api/bookings`, { screeningId, seatIds, email });
          })
          .then(({ body }) =>
            cy.request("POST", `${origin}/api/bookings/${body.reference}/pay`, {
              email,
              acceptNoRefund: true,
            }),
          )
          .its("body.totalPrice")
          .as("revenue");
      }),
    );

    cy.reload();
    cy.get("@revenue").then((revenue) =>
      expectSales({ sold: 2, reserved: 0, available: 97, revenue }),
    );
  });
});

describe("Admin screenings search", () => {
  it("filters the loaded screenings by movie title and keeps the search after reload", () => {
    cy.intercept({ method: "GET", pathname: "/api/admin/screenings" }, (req) => {
      // Without this the browser may revalidate and get an empty 304 instead of the list.
      delete req.headers["if-none-match"];
    }).as("screenings");
    visitAsAdmin("/admin/screenings");
    cy.get('table [data-testid="screening-row"]').should("have.length.at.least", 1);
    lastResponse("@screenings")
      .its("response.body")
      .then((screenings) => {
        expect(screenings.length, "seeded screenings in the next 14 days").to.be.at.least(1);
        const { title } = screenings[0].movie;
        const matching = screenings.filter(({ movie }) => movie.title === title).length;
        expect(matching, "another movie in the list").to.be.lessThan(screenings.length);

        // Case-insensitive: the upper-case title finds the same screenings.
        cy.get("#screening-search").type(title.toUpperCase());
        cy.get('table [data-testid="screening-row"]')
          .should("have.length", matching)
          .each((row) => expect(row.text()).to.contain(title));
        cy.location("search").should("contain", "q=");

        cy.reload();
        cy.get("#screening-search").should("have.value", title.toUpperCase());
        cy.get('table [data-testid="screening-row"]').should("have.length", matching);

        cy.get("#screening-search").clear().type("No such movie xyz");
        cy.contains('[role="status"]', "No screenings of “No such movie xyz” between");
        cy.get('[data-testid="screening-row"]').should("not.exist");
      });
  });
});
