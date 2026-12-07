import "dotenv/config";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import request from "supertest";
import app from "../src/app.js";
import pool from "../src/db.js";

const hasDatabase = Boolean(process.env.DATABASE_URL);
const companyRequestIds = [];
const screeningIds = [];
const customerEmails = [];

after(async () => {
  if (companyRequestIds.length > 0) {
    await pool.query(
      "DELETE FROM company_requests WHERE id = ANY($1::integer[])",
      [companyRequestIds],
    );
  }
  if (screeningIds.length > 0) {
    await pool.query("DELETE FROM screenings WHERE id = ANY($1::integer[])", [
      screeningIds,
    ]);
  }
  if (customerEmails.length > 0) {
    await pool.query("DELETE FROM users WHERE email = ANY($1::text[])", [
      customerEmails,
    ]);
  }
  await pool.end();
});

async function createScreening(hallId, movieId, { published, startsAt }) {
  const { rows } = await pool.query(
    `INSERT INTO screenings
       (movie_id, hall_id, starts_at, base_price, published)
     VALUES ($1, $2, $3, 12.5, $4)
     RETURNING id`,
    [movieId, hallId, startsAt, published],
  );
  screeningIds.push(rows[0].id);
  return rows[0].id;
}

function validRequest(theatreId, overrides = {}) {
  return {
    theatreId,
    name: "  Example Company  ",
    email: "  COMPANY@example.test  ",
    phone: " +358 40 123 4567 ",
    ...overrides,
  };
}

async function assertValidation(body, field) {
  const response = await request(app)
    .post("/api/company-requests")
    .send(body);
  assert.equal(response.status, 400);
  assert.equal(response.body.error.code, "VALIDATION_ERROR");
  assert.ok(response.body.error.details.fields[field]);
}

test(
  "company request API",
  { skip: !hasDatabase },
  async () => {
    const adminLogin = await request(app).post("/api/auth/login").send({
      email: "admin@rio.test",
      password: process.env.SEED_PASSWORD ?? "Rio-demo-2026",
    });
    assert.equal(adminLogin.status, 200);
    const adminHeader = { Authorization: `Bearer ${adminLogin.body.token}` };

    const customerEmail = `fr036-${randomUUID()}@example.test`;
    customerEmails.push(customerEmail);
    const customer = await request(app).post("/api/auth/register").send({
      name: "FR-036 Customer",
      email: customerEmail,
      password: "customer-password",
    });
    assert.equal(customer.status, 201);

    const cashierToken = jwt.sign(
      { sub: "1", role: "cashier", theatreId: 1 },
      process.env.JWT_SECRET,
    );
    for (const method of ["get", "patch"]) {
      const path =
        method === "get"
          ? "/api/admin/company-requests"
          : "/api/admin/company-requests/1";
      const unauthenticated = await request(app)[method](path);
      assert.equal(unauthenticated.status, 401);
      const customerResponse = await request(app)
        [method](path)
        .set("Authorization", `Bearer ${customer.body.token}`);
      assert.equal(customerResponse.status, 403);
      const cashierResponse = await request(app)
        [method](path)
        .set("Authorization", `Bearer ${cashierToken}`);
      assert.equal(cashierResponse.status, 403);
    }

    const { rows: theatres } = await pool.query(
      `SELECT theatre.id AS theatre_id, LOWER(theatre.city) AS city,
             hall.id AS hall_id, hall.name AS hall_name,
             movie.id AS movie_id, movie.title AS movie_title
       FROM theatres AS theatre
       JOIN halls AS hall ON hall.theatre_id = theatre.id
       CROSS JOIN movies AS movie
       WHERE movie.published = true
       ORDER BY theatre.id, hall.id, movie.id`,
    );
    const oulu = theatres.find(({ city }) => city === "oulu");
    const tampere = theatres.find(({ city }) => city === "tampere");
    assert.ok(oulu);
    assert.ok(tampere);
    const { rows: [unusedIds] } = await pool.query(
      `SELECT (SELECT COALESCE(MAX(id), 0) + 1 FROM theatres) AS theatre_id,
              (SELECT COALESCE(MAX(id), 0) + 1 FROM screenings) AS screening_id`,
    );

    const startsAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    const screeningId = await createScreening(oulu.hall_id, oulu.movie_id, {
      published: true,
      startsAt,
    });
    const unpublishedScreeningId = await createScreening(
      oulu.hall_id,
      oulu.movie_id,
      { published: false, startsAt },
    );
    const startedScreeningId = await createScreening(
      oulu.hall_id,
      oulu.movie_id,
      { published: true, startsAt: new Date(Date.now() - 60_000) },
    );
    const otherTheatreScreeningId = await createScreening(
      tampere.hall_id,
      tampere.movie_id,
      { published: true, startsAt },
    );
    const privateScreeningId = await createScreening(
      oulu.hall_id,
      oulu.movie_id,
      { published: true, startsAt },
    );
    await pool.query(
      "UPDATE screenings SET private_for = $2 WHERE id = $1",
      [privateScreeningId, "Example Company"],
    );

    const screenedRequest = await request(app)
      .post("/api/company-requests")
      .send(
        validRequest(oulu.theatre_id, {
          screeningId,
          purpose: "   ",
        }),
      );
    assert.equal(screenedRequest.status, 201);
    assert.equal(screenedRequest.body.status, "new");
    assert.ok(screenedRequest.body.id);
    assert.ok(screenedRequest.body.createdAt);
    companyRequestIds.push(screenedRequest.body.id);

    const wishRequest = await request(app)
      .post("/api/company-requests")
      .send(
        validRequest(tampere.theatre_id, {
          wish: "  A film of our choice in March  ",
          purpose: "  Birthday  ",
        }),
      );
    assert.equal(wishRequest.status, 201);
    companyRequestIds.push(wishRequest.body.id);

    const thirdRequest = await request(app)
      .post("/api/company-requests")
      .send(
        validRequest(oulu.theatre_id, {
          screeningId,
          wish: "An evening screening",
        }),
      );
    assert.equal(thirdRequest.status, 201);
    companyRequestIds.push(thirdRequest.body.id);

    const successFields = validRequest(oulu.theatre_id, {
      screeningId,
    });
    for (const field of ["name", "email", "phone", "theatreId"]) {
      const missingField = validRequest(oulu.theatre_id, {
        wish: "An event",
      });
      delete missingField[field];
      await assertValidation(missingField, field);
    }
    const requiredMissing = await request(app)
      .post("/api/company-requests")
      .send({});
    assert.equal(requiredMissing.status, 400);
    assert.deepEqual(
      Object.keys(requiredMissing.body.error.details.fields).sort(),
      ["email", "name", "phone", "screeningId", "theatreId"],
    );
    await assertValidation(
      { ...successFields, email: "invalid-email" },
      "email",
    );
    await assertValidation(
      { ...successFields, phone: "12345!" },
      "phone",
    );
    await assertValidation(
      { ...successFields, name: "x".repeat(101) },
      "name",
    );
    await assertValidation(
      { ...successFields, purpose: "x".repeat(501) },
      "purpose",
    );
    await assertValidation(
      { ...validRequest(oulu.theatre_id), wish: "x".repeat(1001) },
      "wish",
    );
    await assertValidation(validRequest(oulu.theatre_id), "screeningId");
    await assertValidation(
      validRequest(unusedIds.theatre_id, { wish: "Any film" }),
      "theatreId",
    );
    await assertValidation(
      validRequest(2_147_483_648, { wish: "Any film" }),
      "theatreId",
    );
    await assertValidation(
      validRequest(oulu.theatre_id, { screeningId: unusedIds.screening_id }),
      "screeningId",
    );
    await assertValidation(
      validRequest(oulu.theatre_id, { screeningId: 2_147_483_648 }),
      "screeningId",
    );
    await assertValidation(
      validRequest(oulu.theatre_id, { screeningId: unpublishedScreeningId }),
      "screeningId",
    );
    await assertValidation(
      validRequest(oulu.theatre_id, { screeningId: startedScreeningId }),
      "screeningId",
    );
    await assertValidation(
      validRequest(oulu.theatre_id, {
        screeningId: otherTheatreScreeningId,
      }),
      "screeningId",
    );
    await assertValidation(
      validRequest(oulu.theatre_id, { screeningId: privateScreeningId }),
      "screeningId",
    );

    await pool.query(
      `UPDATE company_requests
       SET created_at = CASE id
         WHEN $1 THEN now() - INTERVAL '3 days'
         WHEN $2 THEN now() - INTERVAL '2 days'
         WHEN $3 THEN now() - INTERVAL '1 day'
       END
       WHERE id = ANY($4::integer[])`,
      [
        screenedRequest.body.id,
        wishRequest.body.id,
        thirdRequest.body.id,
        companyRequestIds,
      ],
    );

    const handled = await request(app)
      .patch(`/api/admin/company-requests/${screenedRequest.body.id}`)
      .set(adminHeader)
      .send({ status: "handled" });
    assert.equal(handled.status, 200);
    assert.equal(handled.body.status, "handled");
    assert.ok(handled.body.handledAt);

    const storedHandled = await pool.query(
      `SELECT handled_by
       FROM company_requests
       WHERE id = $1`,
      [screenedRequest.body.id],
    );
    assert.equal(storedHandled.rows[0].handled_by, adminLogin.body.user.id);

    const listed = await request(app)
      .get("/api/admin/company-requests")
      .set(adminHeader);
    assert.equal(listed.status, 200);
    const listedCreated = listed.body.filter(({ id }) =>
      companyRequestIds.includes(id),
    );
    assert.deepEqual(
      listedCreated.map(({ id }) => id),
      [
        thirdRequest.body.id,
        wishRequest.body.id,
        screenedRequest.body.id,
      ],
    );
    const listedScreening = listedCreated[0];
    assert.deepEqual(listedScreening.theatre, {
      id: oulu.theatre_id,
      name: "Cinema RIO Oulu",
      city: "oulu",
    });
    assert.deepEqual(listedScreening.screening, {
      id: screeningId,
      startsAt: startsAt.toISOString(),
      hall: { id: oulu.hall_id, name: oulu.hall_name },
      movie: {
        id: oulu.movie_id,
        title: oulu.movie_title,
      },
    });
    assert.equal(listedScreening.name, "Example Company");
    assert.equal(listedScreening.email, "company@example.test");
    assert.equal(listedScreening.phone, "+358 40 123 4567");
    assert.equal(listedScreening.purpose, null);
    assert.equal(listedCreated[1].screening, null);
    assert.equal(listedCreated[1].wish, "A film of our choice in March");
    assert.equal(listedCreated[1].purpose, "Birthday");
    assert.equal(listedCreated[2].status, "handled");

    const reopened = await request(app)
      .patch(`/api/admin/company-requests/${screenedRequest.body.id}`)
      .set(adminHeader)
      .send({ status: "new" });
    assert.equal(reopened.status, 200);
    assert.equal(reopened.body.status, "new");
    assert.equal(reopened.body.handledAt, null);
    const storedReopened = await pool.query(
      `SELECT handled_at, handled_by
       FROM company_requests
       WHERE id = $1`,
      [screenedRequest.body.id],
    );
    assert.equal(storedReopened.rows[0].handled_at, null);
    assert.equal(storedReopened.rows[0].handled_by, null);

    const invalidId = await request(app)
      .patch("/api/admin/company-requests/nope")
      .set(adminHeader)
      .send({ status: "new" });
    assert.equal(invalidId.status, 400);
    assert.equal(invalidId.body.error.code, "INVALID_ID");
    const outOfRangeId = await request(app)
      .patch("/api/admin/company-requests/2147483648")
      .set(adminHeader)
      .send({ status: "new" });
    assert.equal(outOfRangeId.status, 400);
    assert.equal(outOfRangeId.body.error.code, "INVALID_ID");

    const invalidStatus = await request(app)
      .patch(`/api/admin/company-requests/${screenedRequest.body.id}`)
      .set(adminHeader)
      .send({ status: "declined" });
    assert.equal(invalidStatus.status, 400);
    assert.equal(invalidStatus.body.error.code, "VALIDATION_ERROR");

    const notFound = await request(app)
      .patch("/api/admin/company-requests/2147483647")
      .set(adminHeader)
      .send({ status: "handled" });
    assert.equal(notFound.status, 404);
    assert.equal(notFound.body.error.code, "COMPANY_REQUEST_NOT_FOUND");

    const deletedScreening = await request(app)
      .delete(`/api/admin/screenings/${screeningId}`)
      .set(adminHeader);
    assert.equal(deletedScreening.status, 204);
    const listedAfterScreeningDelete = await request(app)
      .get("/api/admin/company-requests")
      .set(adminHeader);
    assert.equal(listedAfterScreeningDelete.status, 200);
    const retainedRequest = listedAfterScreeningDelete.body.find(
      ({ id }) => id === screenedRequest.body.id,
    );
    assert.ok(retainedRequest);
    assert.equal(retainedRequest.screening, null);
  },
);
