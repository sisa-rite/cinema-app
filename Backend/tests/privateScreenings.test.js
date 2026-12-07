import "dotenv/config";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import request from "supertest";

process.env.JWT_SECRET = "fr037-private-screenings-test-secret";

const { default: app } = await import("../src/app.js");
const { default: pool } = await import("../src/db.js");
const hasDatabase = Boolean(process.env.DATABASE_URL);
const createdScreeningIds = [];
const createdMovieIds = [];
let fixture;

function token(role, theatreId = null) {
  return jwt.sign(
    { sub: "370037", role, theatreId },
    process.env.JWT_SECRET,
    { algorithm: "HS256", expiresIn: "1h" },
  );
}

function futureStart(days = 5) {
  return new Date(Date.now() + days * 86_400_000);
}

function helsinkiDate(value) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Helsinki",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const fields = Object.fromEntries(
    parts.map(({ type, value: partValue }) => [type, partValue]),
  );
  return `${fields.year}-${fields.month}-${fields.day}`;
}

async function createScreening({
  movieId = fixture.movieId,
  startsAt = futureStart(),
} = {}) {
  const { rows } = await pool.query(
    `INSERT INTO screenings
       (movie_id, hall_id, starts_at, base_price, published)
     VALUES ($1, $2, $3, 12.5, true)
     RETURNING id`,
    [movieId, fixture.hall_id, startsAt],
  );
  createdScreeningIds.push(rows[0].id);
  return rows[0].id;
}

async function makePrivate(screeningId, companyName = "FR-037 Company") {
  return request(app)
    .put(`/api/admin/screenings/${screeningId}/private`)
    .set("Authorization", `Bearer ${fixture.adminToken}`)
    .send({ companyName });
}

async function findSeat(screeningId) {
  const { rows } = await pool.query(
    `SELECT seat.id
     FROM seats AS seat
     WHERE seat.hall_id = (
       SELECT hall_id FROM screenings WHERE id = $1
     )
       AND seat.type = 'normal'
     ORDER BY seat.id
     LIMIT 1`,
    [screeningId],
  );
  assert.equal(rows.length, 1);
  return rows[0].id;
}

async function insertTicketBooking(screeningId, status, expired = false) {
  const reference = `FR037-${randomUUID()}`;
  const seatId = await findSeat(screeningId);
  const { rows } = await pool.query(
    `INSERT INTO bookings
       (reference, guest_email, screening_id, status,
        hold_expires_at, payment_deadline, total_price)
     VALUES (
       $1, $2, $3, $4,
       CASE WHEN $4::booking_status = 'held'
         THEN now() + CASE WHEN $5 THEN INTERVAL '-1 minute'
                           ELSE INTERVAL '15 minutes' END
       END,
       CASE WHEN $4::booking_status = 'reserved'
         THEN now() + CASE WHEN $5 THEN INTERVAL '-1 minute'
                           ELSE INTERVAL '1 day' END
       END,
       12.5
     )
     RETURNING id`,
    [reference, `${reference}@example.test`, screeningId, status, expired],
  );
  await pool.query(
    `INSERT INTO tickets
       (booking_id, screening_id, seat_id, ticket_type, price)
     VALUES ($1, $2, $3, 'adult', 12.5)`,
    [rows[0].id, screeningId, seatId],
  );
  return rows[0].id;
}

before(async () => {
  if (!hasDatabase) return;
  const { rows: halls } = await pool.query(
    `SELECT hall.id AS hall_id, theatre.id AS theatre_id,
            LOWER(theatre.city) AS city
     FROM halls AS hall
     JOIN theatres AS theatre ON theatre.id = hall.theatre_id
     ORDER BY hall.id
     LIMIT 1`,
  );
  const { rows: admins } = await pool.query(
    "SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1",
  );
  assert.equal(halls.length, 1);
  assert.equal(admins.length, 1);
  const { rows: movies } = await pool.query(
    `INSERT INTO movies (title, duration_minutes, published)
     VALUES ($1, 100, true)
     RETURNING id`,
    [`FR-037 private screening ${randomUUID()}`],
  );
  createdMovieIds.push(movies[0].id);
  fixture = {
    ...halls[0],
    movieId: movies[0].id,
    adminToken: token("admin"),
    cashierToken: token("cashier", halls[0].theatre_id),
  };
});

after(async () => {
  if (hasDatabase) {
    if (createdScreeningIds.length > 0) {
      await pool.query(
        `DELETE FROM payments
         WHERE booking_id IN (
           SELECT id FROM bookings WHERE screening_id = ANY($1::integer[])
         )`,
        [createdScreeningIds],
      );
      await pool.query(
        "DELETE FROM tickets WHERE screening_id = ANY($1::integer[])",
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
    if (createdMovieIds.length > 0) {
      await pool.query("DELETE FROM movies WHERE id = ANY($1::integer[])", [
        createdMovieIds,
      ]);
    }
    await pool.end();
  }
});

test(
  "admin can make a screening private, rename it, and release it",
  { skip: !hasDatabase },
  async () => {
    const screeningId = await createScreening();
    const madePrivate = await makePrivate(screeningId, "  Acme Ltd  ");
    assert.equal(madePrivate.status, 200);
    assert.equal(madePrivate.body.privateFor, "Acme Ltd");

    const renamed = await makePrivate(screeningId, "Example Oy");
    assert.equal(renamed.status, 200);
    assert.equal(renamed.body.privateFor, "Example Oy");

    const maximumName = "x".repeat(100);
    const maximum = await makePrivate(screeningId, maximumName);
    assert.equal(maximum.status, 200);
    assert.equal(maximum.body.privateFor, maximumName);

    const released = await request(app)
      .delete(`/api/admin/screenings/${screeningId}/private`)
      .set("Authorization", `Bearer ${fixture.adminToken}`);
    assert.equal(released.status, 200);
    assert.equal(released.body.privateFor, null);

    const unchanged = await request(app)
      .delete(`/api/admin/screenings/${screeningId}/private`)
      .set("Authorization", `Bearer ${fixture.adminToken}`);
    assert.equal(unchanged.status, 200);
    assert.equal(unchanged.body.privateFor, null);
  },
);

test(
  "private screening endpoints validate input and enforce admin roles",
  { skip: !hasDatabase },
  async () => {
    const screeningId = await createScreening();
    const invalidId = await request(app)
      .put("/api/admin/screenings/not-an-id/private")
      .set("Authorization", `Bearer ${fixture.adminToken}`)
      .send({ companyName: "Example" });
    assert.equal(invalidId.status, 400);
    const missing = await makePrivate(2147483647);
    assert.equal(missing.status, 404);
    assert.equal(missing.body.error.code, "SCREENING_NOT_FOUND");

    for (const companyName of ["", "  ", "x".repeat(101), 3, null]) {
      const invalid = await makePrivate(screeningId, companyName);
      assert.equal(invalid.status, 400);
      assert.equal(invalid.body.error.code, "VALIDATION_ERROR");
      assert.equal(
        typeof invalid.body.error.details.fields.companyName,
        "string",
      );
    }

    for (const method of ["put", "delete"]) {
      let call = request(app)[method](
        `/api/admin/screenings/${screeningId}/private`,
      );
      if (method === "put") call = call.send({ companyName: "Example" });
      const anonymous = await call;
      assert.equal(anonymous.status, 401);

      call = request(app)
        [method](`/api/admin/screenings/${screeningId}/private`)
        .set("Authorization", `Bearer ${fixture.cashierToken}`);
      if (method === "put") call = call.send({ companyName: "Example" });
      const forbidden = await call;
      assert.equal(forbidden.status, 403);
    }
  },
);

test(
  "valid paid, held, and reserved tickets prevent making a screening private",
  { skip: !hasDatabase },
  async () => {
    for (const status of ["paid", "held", "reserved"]) {
      const screeningId = await createScreening();
      await insertTicketBooking(screeningId, status);
      const response = await makePrivate(screeningId);
      assert.equal(response.status, 409);
      assert.equal(response.body.error.code, "SCREENING_HAS_TICKETS");
      assert.equal(response.body.error.details.ticketCount, 1);
    }
  },
);

test(
  "making private cleans up expired holds before checking tickets",
  { skip: !hasDatabase },
  async () => {
    const screeningId = await createScreening();
    const bookingId = await insertTicketBooking(screeningId, "held", true);
    const response = await makePrivate(screeningId);
    assert.equal(response.status, 200);
    assert.equal(response.body.privateFor, "FR-037 Company");
    const { rows } = await pool.query(
      `SELECT booking.status, COUNT(ticket.id)::integer AS ticket_count
       FROM bookings AS booking
       LEFT JOIN tickets AS ticket ON ticket.booking_id = booking.id
       WHERE booking.id = $1
       GROUP BY booking.id`,
      [bookingId],
    );
    assert.equal(rows[0].status, "expired");
    assert.equal(rows[0].ticket_count, 0);
  },
);

test(
  "making an already started screening private returns SALES_CLOSED",
  { skip: !hasDatabase },
  async () => {
    const screeningId = await createScreening({
      startsAt: new Date(Date.now() - 60_000),
    });
    const response = await makePrivate(screeningId);
    assert.equal(response.status, 409);
    assert.equal(response.body.error.code, "SALES_CLOSED");
  },
);

test(
  "private screenings are absent from public programmes and inaccessible online",
  { skip: !hasDatabase },
  async () => {
    const programmeMovieId = await (async () => {
      const { rows } = await pool.query(
        `INSERT INTO movies (title, duration_minutes, published)
         VALUES ($1, 100, true)
         RETURNING id`,
        [`FR-037 programme ${randomUUID()}`],
      );
      createdMovieIds.push(rows[0].id);
      return rows[0].id;
    })();
    const screeningId = await createScreening({
      movieId: programmeMovieId,
      startsAt: futureStart(),
    });
    await makePrivate(screeningId, "Programme Co");

    const movies = await request(app).get(
      `/api/movies?city=${fixture.city}`,
    );
    assert.equal(movies.status, 200);
    assert.equal(
      movies.body.some(({ id }) => id === programmeMovieId),
      false,
    );

    const programme = await request(app).get(
      `/api/movies/${programmeMovieId}?city=${fixture.city}`,
    );
    assert.equal(programme.status, 200);
    assert.deepEqual(programme.body.screenings, []);

    const seatMap = await request(app).get(
      `/api/screenings/${screeningId}/seats`,
    );
    assert.equal(seatMap.status, 404);
    assert.equal(seatMap.body.error.code, "SCREENING_NOT_FOUND");

    const hold = await request(app)
      .post("/api/bookings")
      .send({
        screeningId,
        seatIds: [await findSeat(screeningId)],
        email: "private-screening@example.test",
      });
    assert.equal(hold.status, 404);
    assert.equal(hold.body.error.code, "SCREENING_NOT_FOUND");
  },
);

test(
  "admin and cashier screening objects expose privateFor and cashiers cannot sell",
  { skip: !hasDatabase },
  async () => {
    const startsAt = futureStart();
    const screeningId = await createScreening({ startsAt });
    await makePrivate(screeningId, "Cashier Co");

    const details = await request(app)
      .get(`/api/admin/screenings/${screeningId}`)
      .set("Authorization", `Bearer ${fixture.adminToken}`);
    assert.equal(details.status, 200);
    assert.equal(details.body.privateFor, "Cashier Co");

    const date = helsinkiDate(startsAt);
    const adminList = await request(app)
      .get(`/api/admin/screenings?from=${date}&to=${date}`)
      .set("Authorization", `Bearer ${fixture.adminToken}`);
    assert.equal(adminList.status, 200);
    assert.equal(
      adminList.body.find(({ id }) => id === screeningId).privateFor,
      "Cashier Co",
    );

    const cashierList = await request(app)
      .get(`/api/cashier/screenings?date=${date}`)
      .set("Authorization", `Bearer ${fixture.cashierToken}`);
    assert.equal(cashierList.status, 200);
    assert.equal(
      cashierList.body.screenings.find(({ id }) => id === screeningId)
        .privateFor,
      "Cashier Co",
    );

    const sale = await request(app)
      .post("/api/cashier/sales")
      .set("Authorization", `Bearer ${fixture.cashierToken}`)
      .send({
        screeningId,
        seatIds: [await findSeat(screeningId)],
        email: "cashier-private@example.test",
      });
    assert.equal(sale.status, 409);
    assert.equal(sale.body.error.code, "SCREENING_PRIVATE");
  },
);

test(
  "making a screening private races safely with an online hold",
  { skip: !hasDatabase },
  async () => {
    const screeningId = await createScreening();
    const seatId = await findSeat(screeningId);
    const [privateResponse, holdResponse] = await Promise.all([
      makePrivate(screeningId, "Race Co"),
      request(app)
        .post("/api/bookings")
        .send({
          screeningId,
          seatIds: [seatId],
          email: "private-race@example.test",
        }),
    ]);

    assert.equal(
      [privateResponse, holdResponse].filter(({ status }) =>
        [200, 201].includes(status),
      ).length,
      1,
    );
    if (privateResponse.status === 200) {
      assert.equal(privateResponse.body.privateFor, "Race Co");
      assert.equal(holdResponse.status, 404);
      assert.equal(holdResponse.body.error.code, "SCREENING_NOT_FOUND");
      const { rows } = await pool.query(
        "SELECT COUNT(*)::integer AS count FROM tickets WHERE screening_id = $1",
        [screeningId],
      );
      assert.equal(rows[0].count, 0);
    } else {
      assert.equal(privateResponse.status, 409);
      assert.equal(
        privateResponse.body.error.code,
        "SCREENING_HAS_TICKETS",
      );
      assert.equal(holdResponse.status, 201);
      const { rows } = await pool.query(
        "SELECT COUNT(*)::integer AS count FROM tickets WHERE screening_id = $1",
        [screeningId],
      );
      assert.equal(rows[0].count, 1);
    }
  },
);
