import "dotenv/config";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import app from "../src/app.js";
import pool from "../src/db.js";

const hasDatabase = Boolean(process.env.DATABASE_URL);
const createdScreeningIds = [];
const createdBookingReferences = [];
const changedSeatIds = [];

after(async () => {
  if (!hasDatabase) return;

  if (createdScreeningIds.length > 0) {
    await pool.query(
      `DELETE FROM tickets WHERE screening_id = ANY($1::integer[])`,
      [createdScreeningIds],
    );
    await pool.query(
      "DELETE FROM bookings WHERE screening_id = ANY($1::integer[])",
      [createdScreeningIds],
    );
    await pool.query(
      "DELETE FROM screenings WHERE id = ANY($1::integer[])",
      [createdScreeningIds],
    );
  }
  if (createdBookingReferences.length > 0) {
    await pool.query(
      `DELETE FROM tickets
       WHERE booking_id IN (
         SELECT id FROM bookings WHERE reference = ANY($1::varchar[])
       )`,
      [createdBookingReferences],
    );
    await pool.query(
      "DELETE FROM bookings WHERE reference = ANY($1::varchar[])",
      [createdBookingReferences],
    );
  }
  if (changedSeatIds.length > 0) {
    await pool.query(
      `UPDATE seats
       SET type = 'normal'
       WHERE id = ANY($1::integer[]) AND type = 'blocked'`,
      [changedSeatIds],
    );
  }
  await pool.end();
});

async function createScreening(movieId, hallId, startsAt) {
  const { rows } = await pool.query(
    `INSERT INTO screenings
       (movie_id, hall_id, starts_at, base_price, published)
     VALUES ($1, $2, $3, 12.5, true)
     RETURNING id`,
    [movieId, hallId, startsAt],
  );
  createdScreeningIds.push(rows[0].id);
  return rows[0].id;
}

async function insertBookingWithTicket(screeningId, seatId, status, active) {
  const reference = `FR033-${randomUUID()}`;
  createdBookingReferences.push(reference);
  const { rows } = await pool.query(
    `INSERT INTO bookings
       (reference, guest_email, screening_id, status,
        hold_expires_at, payment_deadline, total_price)
     VALUES (
       $1, 'fr033@example.test', $2, $3,
       CASE WHEN $3::booking_status = 'held'
         THEN now() + CASE WHEN $4 THEN interval '1 hour' ELSE interval '-1 minute' END
       END,
       CASE WHEN $3::booking_status = 'reserved'
         THEN now() + CASE WHEN $4 THEN interval '1 hour' ELSE interval '-1 minute' END
       END,
       12.5
     )
     RETURNING id`,
    [reference, screeningId, status, active],
  );
  await pool.query(
    `INSERT INTO tickets
       (booking_id, screening_id, seat_id, ticket_type, price)
     VALUES ($1, $2, $3, 'adult', 12.5)`,
    [rows[0].id, screeningId, seatId],
  );
  return reference;
}

test(
  "admin hall seat blocking API",
  { skip: !hasDatabase },
  async (t) => {
    const adminLogin = await request(app).post("/api/auth/login").send({
      email: "admin@rio.test",
      password: process.env.SEED_PASSWORD ?? "Rio-demo-2026",
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = adminLogin.body.token;

    const customerRegistration = await request(app)
      .post("/api/auth/register")
      .send({
        name: "FR-033 Customer",
        email: `fr033-${randomUUID()}@example.test`,
        password: "customer-password",
      });
    assert.equal(customerRegistration.status, 201);
    const customerToken = customerRegistration.body.token;

    const { rows: refs } = await pool.query(
      `SELECT movie.id AS movie_id, hall.id AS hall_id
       FROM movies AS movie
       CROSS JOIN halls AS hall
       WHERE movie.published = true
         AND hall.total_rows = 10
         AND hall.seats_per_row = 10
       ORDER BY movie.id, hall.id
       LIMIT 1`,
    );
    assert.equal(refs.length, 1);
    const { movie_id: movieId, hall_id: hallId } = refs[0];
    const { rows: otherHalls } = await pool.query(
      `SELECT id FROM halls
       WHERE id <> $1
       ORDER BY id
       LIMIT 1`,
      [hallId],
    );
    assert.equal(otherHalls.length, 1);

    const { rows: availableSeats } = await pool.query(
      `SELECT seat.id
       FROM seats AS seat
       WHERE seat.hall_id = $1
         AND seat.type = 'normal'
         AND NOT EXISTS (
           SELECT 1 FROM tickets WHERE tickets.seat_id = seat.id
         )
       ORDER BY seat.pos_y, seat.pos_x
       LIMIT 8`,
      [hallId],
    );
    assert.equal(availableSeats.length, 8);
    const seatIds = availableSeats.map(({ id }) => id);
    changedSeatIds.push(...seatIds);
    const {
      rows: ownerSeats,
    } = await pool.query(
      "SELECT id FROM seats WHERE hall_id = $1 AND type = 'owner'",
      [hallId],
    );
    assert.equal(ownerSeats.length, 1);
    const { rows: foreignSeats } = await pool.query(
      "SELECT id FROM seats WHERE hall_id = $1 AND type = 'normal' ORDER BY id LIMIT 1",
      [otherHalls[0].id],
    );
    assert.equal(foreignSeats.length, 1);

    const futureScreeningId = await createScreening(
      movieId,
      hallId,
      new Date(Date.now() + 45 * 24 * 60 * 60_000),
    );
    const pastScreeningId = await createScreening(
      movieId,
      hallId,
      new Date(Date.now() - 24 * 60 * 60_000),
    );
    const auth = { Authorization: `Bearer ${adminToken}` };

    await t.test("requires the admin role for both endpoints", async () => {
      const endpoints = [
        () => request(app).get(`/api/admin/halls/${hallId}/seats`),
        () =>
          request(app)
            .put(`/api/admin/halls/${hallId}/blocked-seats`)
            .send({ seatIds: [] }),
      ];
      for (const call of endpoints) {
        const anonymous = await call();
        assert.equal(anonymous.status, 401);
        assert.equal(anonymous.body.error.code, "UNAUTHORIZED");
        const customer = await call().set(
          "Authorization",
          `Bearer ${customerToken}`,
        );
        assert.equal(customer.status, 403);
        assert.equal(customer.body.error.code, "FORBIDDEN");
      }
    });

    await t.test("returns hall seats and validates hall ids", async () => {
      const response = await request(app)
        .get(`/api/admin/halls/${hallId}/seats`)
        .set(auth);
      assert.equal(response.status, 200);
      assert.deepEqual(Object.keys(response.body).sort(), ["hall", "seats"]);
      assert.deepEqual(Object.keys(response.body.hall).sort(), [
        "id",
        "name",
        "theatre",
      ]);
      assert.deepEqual(Object.keys(response.body.hall.theatre).sort(), [
        "city",
        "id",
        "name",
      ]);
      assert.equal(response.body.seats.length, 100);
      assert.deepEqual(
        response.body.seats.map(({ posY, posX }) => [posY, posX]),
        [...response.body.seats]
          .sort((a, b) => a.posY - b.posY || a.posX - b.posX)
          .map(({ posY, posX }) => [posY, posX]),
      );

      for (const path of [
        `/api/admin/halls/abc/seats`,
        `/api/admin/halls/0/seats`,
      ]) {
        const invalid = await request(app).get(path).set(auth);
        assert.equal(invalid.status, 400);
        assert.equal(invalid.body.error.code, "INVALID_ID");
      }
      const missing = await request(app)
        .get("/api/admin/halls/999999/seats")
        .set(auth);
      assert.equal(missing.status, 404);
      assert.equal(missing.body.error.code, "HALL_NOT_FOUND");
    });

    await t.test("validates the complete blocked-seat list", async () => {
      const invalidBodies = [
        {},
        { seatIds: "1" },
        { seatIds: [0] },
        { seatIds: [-1] },
        { seatIds: [1.5] },
        { seatIds: ["1"] },
        { seatIds: [seatIds[0], seatIds[0]] },
        { seatIds: [foreignSeats[0].id] },
        { seatIds: [ownerSeats[0].id] },
      ];
      for (const body of invalidBodies) {
        const response = await request(app)
          .put(`/api/admin/halls/${hallId}/blocked-seats`)
          .set(auth)
          .send(body);
        assert.equal(response.status, 400);
        assert.equal(response.body.error.code, "VALIDATION_ERROR");
        assert.equal(
          typeof response.body.error.details.fields.seatIds,
          "string",
        );
      }

      const invalidId = await request(app)
        .put("/api/admin/halls/999999/blocked-seats")
        .set(auth)
        .send({ seatIds: [] });
      assert.equal(invalidId.status, 404);
      assert.equal(invalidId.body.error.code, "HALL_NOT_FOUND");

      const invalidPath = await request(app)
        .put("/api/admin/halls/nope/blocked-seats")
        .set(auth)
        .send({ seatIds: [] });
      assert.equal(invalidPath.status, 400);
      assert.equal(invalidPath.body.error.code, "INVALID_ID");
    });

    await t.test("blocks and unblocks seats across hall and seat-map APIs", async () => {
      const targetSeatId = seatIds[0];
      const before = await request(app).get("/api/admin/halls").set(auth);
      assert.equal(before.status, 200);
      const hallBefore = before.body.find(({ id }) => id === hallId);
      assert.equal(hallBefore.seats, 100);

      const blocked = await request(app)
        .put(`/api/admin/halls/${hallId}/blocked-seats`)
        .set(auth)
        .send({ seatIds: [targetSeatId] });
      assert.equal(blocked.status, 200);
      assert.equal(blocked.body.seats.find(({ id }) => id === targetSeatId).type, "blocked");

      const afterBlock = await request(app).get("/api/admin/halls").set(auth);
      assert.equal(afterBlock.body.find(({ id }) => id === hallId).seats, 99);

      const seatMap = await request(app).get(
        `/api/screenings/${futureScreeningId}/seats`,
      );
      assert.equal(seatMap.status, 200);
      assert.equal(
        seatMap.body.seats.find(({ id }) => id === targetSeatId).state,
        "blocked",
      );

      const hold = await request(app).post("/api/bookings").send({
        screeningId: futureScreeningId,
        seatIds: [targetSeatId],
        email: "fr033-blocked-hold@example.test",
      });
      assert.equal(hold.status, 409);
      assert.equal(hold.body.error.code, "SEATS_UNAVAILABLE");
      assert.deepEqual(hold.body.error.details.seatIds, [targetSeatId]);

      const unblocked = await request(app)
        .put(`/api/admin/halls/${hallId}/blocked-seats`)
        .set(auth)
        .send({ seatIds: [] });
      assert.equal(unblocked.status, 200);
      assert.equal(unblocked.body.seats.find(({ id }) => id === targetSeatId).type, "normal");
      const afterUnblock = await request(app).get("/api/admin/halls").set(auth);
      assert.equal(afterUnblock.body.find(({ id }) => id === hallId).seats, 100);
    });

    await t.test("rejects blocking a seat with an active future ticket", async () => {
      for (const [index, status] of ["paid", "held", "reserved"].entries()) {
        const targetSeatId = seatIds[index + 1];
        await insertBookingWithTicket(
          futureScreeningId,
          targetSeatId,
          status,
          true,
        );
        const response = await request(app)
          .put(`/api/admin/halls/${hallId}/blocked-seats`)
          .set(auth)
          .send({ seatIds: [targetSeatId] });
        assert.equal(response.status, 409);
        assert.equal(response.body.error.code, "SEATS_HAVE_TICKETS");
        assert.deepEqual(response.body.error.details.seatIds, [targetSeatId]);
        const seat = await pool.query("SELECT type FROM seats WHERE id = $1", [
          targetSeatId,
        ]);
        assert.equal(seat.rows[0].type, "normal");
      }
    });

    await t.test("allows past screenings and cleans expired holds and reservations", async () => {
      const pastSeatId = seatIds[4];
      await insertBookingWithTicket(
        pastScreeningId,
        pastSeatId,
        "paid",
        true,
      );
      const pastResponse = await request(app)
        .put(`/api/admin/halls/${hallId}/blocked-seats`)
        .set(auth)
        .send({ seatIds: [pastSeatId] });
      assert.equal(pastResponse.status, 200);
      assert.equal(
        pastResponse.body.seats.find(({ id }) => id === pastSeatId).type,
        "blocked",
      );

      for (const [index, status] of ["held", "reserved"].entries()) {
        const targetSeatId = seatIds[index + 5];
        const reference = await insertBookingWithTicket(
          futureScreeningId,
          targetSeatId,
          status,
          false,
        );
        const response = await request(app)
          .put(`/api/admin/halls/${hallId}/blocked-seats`)
          .set(auth)
          .send({ seatIds: [targetSeatId] });
        assert.equal(response.status, 200);
        assert.equal(
          response.body.seats.find(({ id }) => id === targetSeatId).type,
          "blocked",
        );
        const cleaned = await pool.query(
          `SELECT booking.status, ticket.id AS ticket_id
           FROM bookings AS booking
           LEFT JOIN tickets AS ticket ON ticket.booking_id = booking.id
           WHERE booking.reference = $1`,
          [reference],
        );
        assert.equal(cleaned.rows[0].status, "expired");
        assert.equal(cleaned.rows[0].ticket_id, null);
      }
    });

    await t.test("serializes blocking against a concurrent hold on the same seat", async () => {
      const targetSeatId = seatIds[7];
      const [blockResponse, holdResponse] = await Promise.all([
        request(app)
          .put(`/api/admin/halls/${hallId}/blocked-seats`)
          .set(auth)
          .send({ seatIds: [targetSeatId] }),
        request(app).post("/api/bookings").send({
          screeningId: futureScreeningId,
          seatIds: [targetSeatId],
          email: `fr033-race-${randomUUID()}@example.test`,
        }),
      ]);
      const { rows } = await pool.query(
        "SELECT count(*)::integer AS count FROM tickets WHERE screening_id = $1 AND seat_id = $2",
        [futureScreeningId, targetSeatId],
      );
      const seat = await pool.query("SELECT type FROM seats WHERE id = $1", [
        targetSeatId,
      ]);

      if (blockResponse.status === 200) {
        assert.equal(holdResponse.status, 409);
        assert.equal(holdResponse.body.error.code, "SEATS_UNAVAILABLE");
        assert.equal(rows[0].count, 0);
        assert.equal(seat.rows[0].type, "blocked");
      } else {
        assert.equal(blockResponse.status, 409);
        assert.equal(blockResponse.body.error.code, "SEATS_HAVE_TICKETS");
        assert.equal(holdResponse.status, 201);
        assert.equal(rows[0].count, 1);
        assert.equal(seat.rows[0].type, "normal");
      }
      assert.equal(
        Number(blockResponse.status === 200) + Number(holdResponse.status === 201),
        1,
      );
    });
  },
);
