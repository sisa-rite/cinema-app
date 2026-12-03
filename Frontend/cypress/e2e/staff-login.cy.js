// Runs against the real backend with the seeded staff accounts.
import { logIn } from "../support/staffLogin.js";

describe("Staff login", () => {
  it("sends a logged-out visitor to the admin login and back after login", () => {
    cy.visit("/admin/screenings");

    cy.location("pathname").should("eq", "/admin/login");
    cy.location("search").should("eq", `?redirect=${encodeURIComponent("/admin/screenings")}`);
    cy.contains("h1", "Admin login");
    cy.title().should("eq", "Admin login — Rio Theatres");

    logIn("admin@rio.test");

    cy.location("pathname").should("eq", "/admin/screenings");
    cy.contains("header a", "Rio Theatres — Admin").should("have.attr", "href", "/admin");
    cy.get('nav[aria-label="Admin"]').within(() => {
      cy.contains("a", "Movies").should("be.visible");
      cy.contains("a", "Screenings").should("have.attr", "aria-current", "page");
    });
  });

  it("shows an error for a wrong password", () => {
    cy.visit("/admin/login");
    logIn("admin@rio.test", "wrong-password");

    cy.get('[role="alert"]').should("have.text", "Wrong e-mail or password.");
    cy.location("pathname").should("eq", "/admin/login");
  });

  it("shows only the logo in the header of the login pages", () => {
    cy.visit("/cashier/login");
    cy.get("header a")
      .should("have.length", 1)
      .and("have.attr", "href", "/cashier/login")
      .find("img")
      .should("have.attr", "alt", "Rio Theatres — Cashier login");
    cy.get('nav[aria-label="Choose cinema"]').should("not.exist");
    cy.contains("a", "Log in").should("not.exist");
  });

  it("lands a cashier on the cashier page; the cashier session does not open admin", () => {
    cy.visit("/cashier/login");
    logIn("cashier.oulu@rio.test");

    cy.location("pathname").should("eq", "/cashier");
    cy.contains('[role="tab"]', "Sell tickets").should("have.attr", "aria-selected", "true");
    cy.contains("header a", "Rio Theatres — Cashier").should("have.attr", "href", "/cashier");
    cy.contains("header", "Oulu Cashier");
    cy.get('nav[aria-label="Choose cinema"]').should("not.exist");

    cy.visit("/admin");
    cy.location("pathname").should("eq", "/admin/login");
    cy.get('nav[aria-label="Admin"]').should("not.exist");
  });

  it("follows ?redirect= only within the same area", () => {
    cy.visit(`/cashier/login?redirect=${encodeURIComponent("/admin/movies")}`);
    logIn("cashier.oulu@rio.test");
    cy.location("pathname").should("eq", "/cashier");
  });

  it("sends a cashier back to the cashier login after logout", () => {
    cy.visit("/cashier/login");
    logIn("cashier.oulu@rio.test");
    cy.location("pathname").should("eq", "/cashier");

    cy.contains("button", "Log out").click();
    cy.location("pathname").should("eq", "/cashier/login");
    cy.location("search").should("eq", "");
    cy.contains("h1", "Cashier login");
  });

  it("logs out and protects admin again", () => {
    cy.visit("/admin/login");
    logIn("admin@rio.test");
    cy.location("pathname").should("eq", "/admin/screenings");

    cy.contains("button", "Log out").click();
    cy.location("pathname").should("eq", "/admin/login");
    cy.location("search").should("eq", "");
    cy.contains("h1", "Admin login");

    cy.visit("/admin");
    cy.location("pathname").should("eq", "/admin/login");
    cy.location("search").should("eq", `?redirect=${encodeURIComponent("/admin")}`);
  });
});
