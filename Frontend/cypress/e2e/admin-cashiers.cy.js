// Runs against the real backend with the seeded admin account.
// The tests share one cashier and run in order. Accounts are never deleted, so every run
// creates a new one with a unique e-mail. Admin and cashier log in on their own login pages.
import { logIn, logInAsAdmin } from "../support/staffLogin.js";

const stamp = Date.now();
const name = `E2E Cashier ${stamp}`;
const renamed = `E2E Cashier renamed ${stamp}`;
const email = `e2e.cashier.${stamp}@rio.test`;
const password = "Cashier-e2e-pass";

function cashierRow() {
  return cy.contains('table [data-testid="cashier-row"]', email);
}

function statusDialog() {
  return cy.get('[data-testid="cashier-status-dialog"]');
}

function logInAsNewCashier() {
  cy.visit("/cashier/login");
  logIn(email, password);
}

function expectCashierView(cashierName) {
  cy.location("pathname").should("eq", "/cashier");
  cy.contains('[role="tab"]', "Sell tickets").should("have.attr", "aria-selected", "true");
  cy.contains("header", cashierName);
}

describe("Admin cashier accounts", () => {
  it("creates a cashier and lists it", () => {
    cy.intercept("POST", "**/api/admin/cashiers").as("createCashier");
    logInAsAdmin();
    cy.get('nav[aria-label="Admin"]').contains("a", "Cashiers").click();
    cy.location("pathname").should("eq", "/admin/cashiers");
    cy.title().should("eq", "Cashiers — Admin — Rio Theatres");
    cy.contains("button", /delete/i).should("not.exist");

    cy.contains("a", "Add cashier").click();
    cy.location("pathname").should("eq", "/admin/cashiers/new");
    cy.get("#cashier-name").type(name);
    cy.get("#cashier-email").type(email);
    cy.get("#cashier-password").should("have.attr", "type", "password").type(password);
    cy.contains("label", "Show password").click();
    cy.get("#cashier-password").should("have.attr", "type", "text");
    cy.contains("#cashier-password-hint", "At least 8 characters");
    cy.get("#cashier-theatreId").select(1);
    cy.contains("button", "Create cashier").click();

    cy.wait("@createCashier").its("response.statusCode").should("eq", 201);
    cy.location("pathname").should("eq", "/admin/cashiers");
    cy.contains('[role="status"]', `Cashier ${name} created`);
    cashierRow().should("contain", name).and("contain", "Active");
  });

  it("lets the new cashier log in to the cashier view", () => {
    logInAsNewCashier();
    expectCashierView(name);
  });

  it("deactivates the cashier from the list; the cashier can no longer log in", () => {
    logInAsAdmin();
    cy.visit("/admin/cashiers");
    cashierRow().contains("button", "Deactivate").click();

    statusDialog()
      .should("be.visible")
      .and("contain", "cannot log in")
      .and("contain", "never deleted");
    statusDialog().contains("button", "Deactivate").click();
    statusDialog().should("not.be.visible");

    cashierRow().should("contain", "Deactivated").contains("button", "Reactivate");
    cy.reload();
    cashierRow().should("contain", "Deactivated");

    logInAsNewCashier();
    cy.get('[role="alert"]').should("have.text", "Wrong e-mail or password.");
    cy.location("pathname").should("eq", "/cashier/login");
  });

  it("reactivates and renames the cashier in the edit form; the cashier can log in again", () => {
    cy.intercept("PATCH", "**/api/admin/cashiers/*").as("updateCashier");
    logInAsAdmin();
    cy.visit("/admin/cashiers");
    cashierRow().contains("a", name).click();
    cy.location("pathname").should("match", /^\/admin\/cashiers\/\d+$/);

    cy.get("#cashier-email").should("have.attr", "readonly");
    cy.contains("cannot be changed");
    cy.contains("applies at the cashier’s next login");
    cy.contains("button", "Save changes").should("be.disabled");

    // An unsaved name change survives the reactivation.
    cy.get("#cashier-name").clear().type(renamed);
    cy.contains("section", "Account status").within(() => {
      cy.contains("Deactivated");
      cy.contains("button", "Reactivate").click();
    });
    statusDialog().contains("button", "Reactivate").click();
    cy.wait("@updateCashier").its("request.body").should("deep.equal", { active: true });
    cy.contains("section", "Account status").within(() => {
      cy.contains("Active");
      cy.contains("button", "Deactivate");
    });
    cy.get("#cashier-name").should("have.value", renamed);

    cy.contains("button", "Save changes").click();
    cy.wait("@updateCashier").its("request.body").should("deep.equal", { name: renamed });
    cy.contains('[role="status"]', "Changes saved");
    cy.contains("h1", renamed);

    cy.contains("a", "← All cashiers").click();
    cashierRow().should("contain", renamed).and("contain", "Active");

    logInAsNewCashier();
    expectCashierView(renamed);
  });

  it("shows validation errors and a duplicate e-mail under the fields", () => {
    cy.intercept("POST", "**/api/admin/cashiers").as("createCashier");
    logInAsAdmin();
    cy.visit("/admin/cashiers/new");

    cy.contains("button", "Create cashier").click();
    cy.get("#cashier-name-error").should("have.text", "Enter a name");
    cy.get("#cashier-email-error").should("have.text", "Enter an e-mail");
    cy.get("#cashier-password-error").should("have.text", "Use at least 8 characters");
    cy.get("#cashier-theatreId-error").should("have.text", "Choose a theatre");
    cy.focused().should("have.id", "cashier-name");

    // The e-mail format is checked by the server (400 details.fields).
    cy.get("#cashier-name").type("Duplicate Cashier");
    cy.get("#cashier-email").type("not-an-email");
    cy.get("#cashier-password").type(password);
    cy.get("#cashier-theatreId").select(1);
    cy.contains("button", "Create cashier").click();
    cy.wait("@createCashier").its("response.statusCode").should("eq", 400);
    cy.get("#cashier-email").should("have.attr", "aria-invalid", "true");
    cy.get("#cashier-email-error").should("not.be.empty");
    cy.get("#cashier-name-error").should("not.exist");

    cy.get("#cashier-email").clear().type(email.toUpperCase());
    cy.contains("button", "Create cashier").click();
    cy.wait("@createCashier").its("response.statusCode").should("eq", 409);
    cy.get("#cashier-email-error").should(
      "have.text",
      "An account with this e-mail already exists.",
    );
    cy.focused().should("have.id", "cashier-email");
    cy.location("pathname").should("eq", "/admin/cashiers/new");
  });
});
