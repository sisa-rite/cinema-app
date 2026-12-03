// Logs in on the cashier or admin login page with a seeded account.
// Cypress 16 removed Cypress.env(); cy.env() reads secrets such as the seed password.

// Yields the password of the seeded staff accounts.
export function seedPassword() {
  return cy
    .env(["SEED_PASSWORD"], { log: false })
    .then(({ SEED_PASSWORD }) => SEED_PASSWORD ?? "Rio-demo-2026");
}

function typePassword(password) {
  cy.get("#staff-password").type(password, { log: false });
}

export function logIn(email, password) {
  cy.get("#staff-email").type(email);
  if (password) {
    typePassword(password);
  } else {
    seedPassword().then(typePassword);
  }
  cy.contains("button", "Log in").click();
}

export function logInAsCashier(email = "cashier.oulu@rio.test") {
  cy.visit("/cashier/login");
  logIn(email);
  cy.location("pathname").should("eq", "/cashier");
}

export function logInAsAdmin() {
  cy.visit("/admin/login");
  logIn("admin@rio.test");
  cy.location("pathname").should("eq", "/admin/screenings");
}
