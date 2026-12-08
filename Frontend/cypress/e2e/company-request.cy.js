// Company screening requests (FR-036). Runs against the real backend; requests are never
// deleted, so every run adds new ones for the admin list.
const SCREENING_ERROR = "Choose a screening or describe your wish";

function fillContact(name = `E2E Company ${Date.now()}`) {
  cy.get("#company-name").type(name);
  cy.get("#company-email").type("events@example.test");
  cy.get("#company-phone").type("+358 40 123 4567");
}

function chooseFirstScreening() {
  cy.get("#company-movieId").should("be.enabled").find("option").eq(1).then((option) => {
    cy.get("#company-movieId").select(option.val());
  });
  cy.get("#company-screeningId").should("be.enabled").find("option").eq(1).then((option) => {
    cy.get("#company-screeningId").select(option.val());
  });
}

function expectConfirmation() {
  return cy.wait("@createRequest").then(({ request, response }) => {
    expect(response.statusCode).to.eq(201);
    cy.contains("h1", "Thank you!").should("have.focus");
    cy.contains(`Your request number is #${response.body.id}.`);
    cy.contains("We will contact you by e-mail or phone.");
    cy.contains("a", "Back to home").click();
    cy.location("pathname").should("eq", "/");
    return cy.wrap(request.body);
  });
}

describe("Company screening request", () => {
  beforeEach(() => {
    cy.intercept("POST", "**/api/company-requests").as("createRequest");
  });

  it("is linked from the home page card and the footer", () => {
    cy.visit("/");
    cy.contains("h3", "Want a whole screening just for you?")
      .parent()
      .within(() => {
        cy.get('a[href="tel:+358855423890"]').should("contain", "+358 8 5542 3890");
        cy.get('a[href="tel:+358226417520"]').should("contain", "+358 2 2641 7520");
        cy.contains("a", "Fill in the form").click();
      });
    cy.location("pathname").should("eq", "/private-screening");
    cy.title().should("eq", "Private screening — Rio Theatres");
    cy.get('input[name="city"]:checked').should("not.exist");

    // The footer link keeps the city chosen with the city switcher.
    cy.visit("/movies?city=tampere");
    cy.contains("footer a", "Reserve the whole screening").click();
    cy.location("pathname").should("eq", "/private-screening");
    cy.get('input[name="city"][value="tampere"]').should("be.checked");
  });

  it("sends a request for one of the upcoming screenings", () => {
    cy.visit("/private-screening?city=oulu");
    cy.get('input[name="city"][value="oulu"]').should("be.checked");
    fillContact();
    cy.get("#company-purpose").type("Company Christmas party");
    chooseFirstScreening();
    cy.contains("button", "Send request").click();

    expectConfirmation().then((body) => {
      expect(body.city).to.eq("oulu");
      expect(body.screeningId).to.be.a("number");
      expect(body.wish).to.eq(null);
      expect(body.purpose).to.eq("Company Christmas party");
    });
  });

  it("sends a request with only a wish", () => {
    cy.visit("/private-screening");
    cy.get('input[name="city"][value="tampere"]').check();
    fillContact();
    cy.contains("Planning further ahead, e.g. in 3 months?");
    cy.get("#company-wish").type("A classic film of our choice in March, on a Friday evening");
    cy.contains("button", "Send request").click();

    expectConfirmation().then((body) => {
      expect(body.city).to.eq("tampere");
      expect(body.screeningId).to.eq(null);
      expect(body.purpose).to.eq(null);
      expect(body.wish).to.eq("A classic film of our choice in March, on a Friday evening");
    });
  });

  it("shows errors for missing and invalid fields without sending the request", () => {
    cy.visit("/private-screening");
    cy.contains("button", "Send request").click();

    cy.get("#company-city").should("have.focus");
    cy.contains("Choose a theatre");
    cy.contains("Enter your name or the company name");
    cy.contains("Enter an e-mail");
    cy.contains("Enter a phone number");
    cy.get("#company-screeningId-error").should("have.text", SCREENING_ERROR);

    cy.get('input[name="city"][value="oulu"]').check();
    cy.get("#company-name").type("E2E Company");
    cy.get("#company-email").type("events@example");
    cy.get("#company-phone").type("12345");
    cy.get("#company-wish").type("Any film");
    cy.contains("button", "Send request").click();
    cy.get("#company-email").should("have.focus").and("have.attr", "aria-invalid", "true");
    cy.contains("Enter a valid e-mail address");
    cy.contains("Use 6–20 characters: digits, spaces, + - ( )");
    cy.get("@createRequest.all").should("have.length", 0);
  });

  it("asks for a screening or a wish when neither is given", () => {
    cy.visit("/private-screening?city=oulu");
    fillContact();
    cy.get("#company-movieId").should("be.enabled");
    cy.contains("button", "Send request").click();

    cy.get("#company-screeningId-error").should("have.text", SCREENING_ERROR);
    cy.get("#company-movieId")
      .should("have.focus")
      .and("have.attr", "aria-describedby")
      .and("contain", "company-screeningId-error");
    cy.get("@createRequest.all").should("have.length", 0);
  });
});
