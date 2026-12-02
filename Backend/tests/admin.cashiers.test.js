import "dotenv/config";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import app from "../src/app.js";
import pool from "../src/db.js";

const hasDatabase = Boolean(process.env.DATABASE_URL);
const createdEmails = [];

after(async () => {
  if (createdEmails.length > 0) {
    await pool.query("DELETE FROM users WHERE email = ANY($1::text[])", [
      createdEmails,
    ]);
  }
  await pool.end();
});

test(
  "admin cashier account API",
  { skip: !hasDatabase },
  async () => {
    const adminLogin = await request(app).post("/api/auth/login").send({
      email: "admin@rio.test",
      password: process.env.SEED_PASSWORD ?? "Rio-demo-2026",
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = adminLogin.body.token;
    const authHeader = { Authorization: `Bearer ${adminToken}` };

    const { rows: theatres } = await pool.query(
      "SELECT id, name FROM theatres ORDER BY name, id LIMIT 2",
    );
    assert.equal(theatres.length, 2);
    const [firstTheatre, secondTheatre] = theatres;
    const { rows: [unusedTheatre] } = await pool.query(
      "SELECT COALESCE(MAX(id), 0) + 1 AS id FROM theatres",
    );

    const customerEmail = `fr034-customer-${randomUUID()}@example.test`;
    createdEmails.push(customerEmail);
    const customerRegistration = await request(app)
      .post("/api/auth/register")
      .send({
        name: "FR-034 Customer",
        email: customerEmail,
        password: "customer-password",
      });
    assert.equal(customerRegistration.status, 201);
    const customer = customerRegistration.body.user;
    const customerToken = customerRegistration.body.token;

    const missing = await request(app)
      .post("/api/admin/cashiers")
      .set(authHeader)
      .send({});
    assert.equal(missing.status, 400);
    assert.deepEqual(Object.keys(missing.body.error.details.fields).sort(), [
      "email",
      "name",
      "password",
      "theatreId",
    ]);

    const shortPassword = await request(app)
      .post("/api/admin/cashiers")
      .set(authHeader)
      .send({
        name: "Short Password",
        email: `short-${randomUUID()}@example.test`,
        password: "1234567",
        theatreId: firstTheatre.id,
      });
    assert.equal(shortPassword.status, 400);
    assert.ok(shortPassword.body.error.details.fields.password);

    const badEmail = await request(app)
      .post("/api/admin/cashiers")
      .set(authHeader)
      .send({
        name: "Bad E-mail",
        email: "not-an-email",
        password: "valid-password",
        theatreId: firstTheatre.id,
      });
    assert.equal(badEmail.status, 400);
    assert.ok(badEmail.body.error.details.fields.email);

    const unknownTheatre = await request(app)
      .post("/api/admin/cashiers")
      .set(authHeader)
      .send({
        name: "Unknown Theatre",
        email: `unknown-theatre-${randomUUID()}@example.test`,
        password: "valid-password",
        theatreId: unusedTheatre.id,
      });
    assert.equal(unknownTheatre.status, 400);
    assert.ok(unknownTheatre.body.error.details.fields.theatreId);

    const duplicateCustomerEmail = await request(app)
      .post("/api/admin/cashiers")
      .set(authHeader)
      .send({
        name: "Duplicate Customer",
        email: customerEmail,
        password: "valid-password",
        theatreId: firstTheatre.id,
      });
    assert.equal(duplicateCustomerEmail.status, 409);
    assert.equal(duplicateCustomerEmail.body.error.code, "EMAIL_TAKEN");

    const cashierAccounts = [
      {
        name: "Zebra FR-034",
        email: `zebra-${randomUUID()}@example.test`,
        password: "initial-password",
        theatreId: firstTheatre.id,
        role: "admin",
      },
      {
        name: "Alpha FR-034",
        email: `alpha-${randomUUID()}@example.test`,
        password: "initial-password",
        theatreId: firstTheatre.id,
      },
      {
        name: "Beta FR-034",
        email: `beta-${randomUUID()}@example.test`,
        password: "initial-password",
        theatreId: secondTheatre.id,
      },
    ];
    for (const account of cashierAccounts) createdEmails.push(account.email);

    const created = [];
    for (const account of cashierAccounts) {
      const response = await request(app)
        .post("/api/admin/cashiers")
        .set(authHeader)
        .send({
          ...account,
          email:
            created.length === 0 ? account.email.toUpperCase() : account.email,
        });
      assert.equal(response.status, 201);
      assert.deepEqual(Object.keys(response.body).sort(), [
        "active",
        "email",
        "id",
        "name",
        "theatreId",
        "theatreName",
      ]);
      assert.equal(response.body.active, true);
      assert.equal(response.body.email, account.email);
      assert.equal(response.body.theatreId, account.theatreId);
      created.push(response.body);
    }

    const [zebra, alpha, beta] = created;
    const zebraLogin = await request(app).post("/api/auth/login").send({
      email: zebra.email,
      password: "initial-password",
    });
    assert.equal(zebraLogin.status, 200);
    assert.equal(zebraLogin.body.user.role, "cashier");

    const listed = await request(app)
      .get("/api/admin/cashiers")
      .set(authHeader);
    assert.equal(listed.status, 200);
    const listedCreated = listed.body.filter((cashier) =>
      created.some(({ id }) => id === cashier.id),
    );
    assert.deepEqual(
      listedCreated.map(({ theatreId, name }) => [theatreId, name]),
      [
        [firstTheatre.id, "Alpha FR-034"],
        [firstTheatre.id, "Zebra FR-034"],
        [secondTheatre.id, "Beta FR-034"],
      ],
    );

    const inactive = await request(app)
      .patch(`/api/admin/cashiers/${zebra.id}`)
      .set(authHeader)
      .send({ active: false });
    assert.equal(inactive.status, 200);
    assert.equal(inactive.body.active, false);
    assert.ok(
      listed.body.some(
        (cashier) => cashier.id === zebra.id && cashier.active === true,
      ),
    );
    const listWithInactive = await request(app)
      .get("/api/admin/cashiers")
      .set(authHeader);
    assert.ok(
      listWithInactive.body.some(
        (cashier) => cashier.id === zebra.id && cashier.active === false,
      ),
    );
    const inactiveLogin = await request(app).post("/api/auth/login").send({
      email: zebra.email,
      password: "initial-password",
    });
    assert.equal(inactiveLogin.status, 401);
    assert.equal(inactiveLogin.body.error.code, "INVALID_CREDENTIALS");
    const oldToken = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${zebraLogin.body.token}`);
    assert.equal(oldToken.status, 401);
    assert.equal(oldToken.body.error.code, "UNAUTHORIZED");

    const cashierLogin = await request(app).post("/api/auth/login").send({
      email: alpha.email,
      password: "initial-password",
    });
    assert.equal(cashierLogin.status, 200);
    assert.equal(cashierLogin.body.user.role, "cashier");
    const cashierToken = cashierLogin.body.token;

    const noToken = await request(app).get("/api/admin/cashiers");
    assert.equal(noToken.status, 401);
    const cashierForbidden = await request(app)
      .get("/api/admin/cashiers")
      .set("Authorization", `Bearer ${cashierToken}`);
    assert.equal(cashierForbidden.status, 403);
    const customerForbidden = await request(app)
      .get("/api/admin/cashiers")
      .set("Authorization", `Bearer ${customerToken}`);
    assert.equal(customerForbidden.status, 403);

    const deleteCashier = await request(app)
      .delete(`/api/admin/cashiers/${beta.id}`)
      .set(authHeader);
    assert.equal(deleteCashier.status, 404);

    const renamed = await request(app)
      .patch(`/api/admin/cashiers/${alpha.id}`)
      .set(authHeader)
      .send({ name: "Renamed FR-034", theatreId: secondTheatre.id });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.body.name, "Renamed FR-034");
    assert.equal(renamed.body.theatreId, secondTheatre.id);
    assert.equal(renamed.body.theatreName, secondTheatre.name);

    const ignoredEmail = await request(app)
      .patch(`/api/admin/cashiers/${alpha.id}`)
      .set(authHeader)
      .send({ email: `changed-${randomUUID()}@example.test` });
    assert.equal(ignoredEmail.status, 200);
    assert.equal(ignoredEmail.body.email, alpha.email);

    const emptyPatch = await request(app)
      .patch(`/api/admin/cashiers/${alpha.id}`)
      .set(authHeader)
      .send({});
    assert.equal(emptyPatch.status, 400);

    for (const userId of [adminLogin.body.user.id, customer.id]) {
      const response = await request(app)
        .patch(`/api/admin/cashiers/${userId}`)
        .set(authHeader)
        .send({ name: "Not allowed" });
      assert.equal(response.status, 404);
      assert.equal(response.body.error.code, "USER_NOT_FOUND");
    }

    const unknownUser = await request(app)
      .patch("/api/admin/cashiers/2147483647")
      .set(authHeader)
      .send({ name: "Unknown" });
    assert.equal(unknownUser.status, 404);
    assert.equal(unknownUser.body.error.code, "USER_NOT_FOUND");

    const invalidId = await request(app)
      .patch("/api/admin/cashiers/not-an-id")
      .set(authHeader)
      .send({ name: "Invalid id" });
    assert.equal(invalidId.status, 400);
    assert.equal(invalidId.body.error.code, "INVALID_ID");

    const changedPassword = await request(app)
      .patch(`/api/admin/cashiers/${beta.id}`)
      .set(authHeader)
      .send({ password: "new-cashier-password" });
    assert.equal(changedPassword.status, 200);
    const newPasswordLogin = await request(app).post("/api/auth/login").send({
      email: beta.email,
      password: "new-cashier-password",
    });
    assert.equal(newPasswordLogin.status, 200);
    const oldPasswordLogin = await request(app).post("/api/auth/login").send({
      email: beta.email,
      password: "initial-password",
    });
    assert.equal(oldPasswordLogin.status, 401);
    assert.equal(oldPasswordLogin.body.error.code, "INVALID_CREDENTIALS");

    const activeAgain = await request(app)
      .patch(`/api/admin/cashiers/${zebra.id}`)
      .set(authHeader)
      .send({ active: true });
    assert.equal(activeAgain.status, 200);
    const reactivatedLogin = await request(app).post("/api/auth/login").send({
      email: zebra.email,
      password: "initial-password",
    });
    assert.equal(reactivatedLogin.status, 200);
  },
);
