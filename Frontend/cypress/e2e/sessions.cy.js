// Customer, cashier and admin keep separate sessions in the same browser. Runs against the
// real backend with the seeded staff accounts.
import { signUp, uniqueEmail } from "../support/customerAccount.js";
import { logIn, logInAsAdmin, logInAsCashier } from "../support/staffLogin.js";

function storedToken(area) {
  return cy.window().its("localStorage").invoke("getItem", `rio-token-${area}`);
}

function signUpCustomer(name) {
  signUp(name, uniqueEmail());
  cy.location("pathname").should("eq", "/my-bookings");
}

describe("Separate sessions", () => {
  it("keeps the customer logged in while the admin logs in and out", () => {
    signUpCustomer("Session Customer");
    logInAsAdmin();

    cy.visit("/admin/movies");
    cy.get('nav[aria-label="Admin"]').contains("a", "Movies").should("have.attr", "aria-current", "page");
    cy.contains("header", "Rio Admin");

    cy.visit("/my-bookings");
    cy.contains("h1", "My bookings");
    cy.contains("header button", "Session Customer");

    cy.visit("/admin/movies");
    cy.contains("button", "Log out").click();
    cy.location("pathname").should("eq", "/admin/login");
    storedToken("admin").should("be.null");

    cy.visit("/my-bookings");
    cy.contains("h1", "My bookings");
    cy.contains("header button", "Session Customer");
  });

  it("shows the cashier and the admin each in their own area", () => {
    logInAsCashier();
    logInAsAdmin();

    cy.visit("/cashier");
    cy.contains("header", "Oulu Cashier").should("not.contain", "Rio Admin");
    cy.visit("/admin");
    cy.contains("header", "Rio Admin").should("not.contain", "Oulu Cashier");
    // The customer site shows neither staff session.
    cy.visit("/movies?city=oulu");
    cy.contains("header a", "Log in");
  });

  it("refuses a cashier account on the admin login without storing a token", () => {
    cy.visit("/admin/login");
    logIn("cashier.oulu@rio.test");

    cy.get('[data-testid="wrong-role"]')
      .should("have.attr", "role", "alert")
      .and("have.text", "This is not an admin account.");
    cy.location("pathname").should("eq", "/admin/login");
    storedToken("admin").should("be.null");
    storedToken("cashier").should("be.null");
  });

  it("sends a fake admin token to the admin login and leaves the customer alone", () => {
    signUpCustomer("Untouched Customer");
    storedToken("customer").as("customerToken");

    cy.window().then((win) => win.localStorage.setItem("rio-token-admin", "not-a-real-token"));
    cy.visit("/admin/movies");
    cy.location("pathname").should("eq", "/admin/login");
    cy.location("search").should("eq", `?redirect=${encodeURIComponent("/admin/movies")}`);
    storedToken("admin").should("be.null");

    cy.get("@customerToken").then((token) => storedToken("customer").should("eq", token));
    cy.visit("/my-bookings");
    cy.contains("header button", "Untouched Customer");
  });

  it("offers the cashier and admin logins on /staff/login", () => {
    cy.visit("/staff/login");
    cy.contains("h1", "Staff login");
    cy.contains("a", "Cashier login").should("have.attr", "href", "/cashier/login");
    cy.contains("a", "Admin login").should("have.attr", "href", "/admin/login").click();
    cy.location("pathname").should("eq", "/admin/login");
  });

  it("moves a token stored under the old key to its area", () => {
    signUpCustomer("Migrated Customer");
    storedToken("customer").then((token) => {
      cy.visit("/my-bookings", {
        onBeforeLoad(win) {
          win.localStorage.removeItem("rio-token-customer");
          win.localStorage.setItem("rio-token", token);
        },
      });
      cy.contains("header button", "Migrated Customer");
      storedToken("customer").should("eq", token);
      cy.window().its("localStorage").invoke("getItem", "rio-token").should("be.null");
    });
  });
});
