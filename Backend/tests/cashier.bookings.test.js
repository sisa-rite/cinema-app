import "dotenv/config";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import request from "supertest";

process.env.JWT_SECRET = "fr027-cashier-bookings-test-secret";

const { default: app } = await import("../src/app.js");
const { default: pool } = await import("../src/db.js");
const hasDatabase = Boolean(process.env.DATABASE_URL);
const createdReferences = [];
const createdScreeningIds = [];
const createdUserEmails = [];
let fixture;
let nextScreeningDay = 5;

function makeToken(id, role, theatreId) {
  return jwt.sign(
    { sub: String(id), role, theatreId },
    process.env.JWT_SECRET,
    { algorithm: "HS256", expiresIn: "1h" },
  );
}

before(async () => {
  if (!hasDatabase) return;

  const { rows: halls } = await pool.query(
    `SELECT DISTINCT ON (theatre.id)
            theatre.id AS theatre_id, hall.id AS hall_id
     FROM theatres AS theatre
     JOIN halls AS hall ON hall.theatre_id = theatre.id
     ORDER BY theatre.id, hall.id`,
  );
  assert.ok(halls.length >= 2, "expected halls in two theatres");

  const cashierEmail = `fr027-cashier-${randomUUID()}@example.test`;
  createdUserEmails.push(cashierEmail);
  const { rows: cashiers } = await pool.query(
    `INSERT INTO users (name, email, password_hash, role, theatre_id)
     VALUES ('FR-027 Cashier', $1, 'not-used', 'cashier', $2)
     RETURNING id`,
    [cashierEmail, halls[0].theatre_id],
  );

  const customerEmail = `fr027-customer-${randomUUID()}@example.test`;
  createdUserEmails.push(customerEmail);
  const customer = await request(app).post("/api/auth/register").send({
    name: "FR-027 Customer",
    email: customerEmail,
    password: "cashier-test-password",
  });
  assert.equal(customer.status, 201);

  const { rows: admins } = await pool.query(
    "SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1",
  );
  assert.equal(admins.length, 1, "expected a seeded admin");

  fixture = {
    theatreId: halls[0].theatre_id,
    otherTheatreId: halls[1].theatre_id,
    hallByTheatre: new Map(
      halls.map(({ theatre_id: theatreId, hall_id: hallId }) => [
        theatreId,
        hallId,
      ]),
    ),
    cashierId: cashiers[0].id,
    cashierToken: makeToken(cashiers[0].id, "cashier", halls[0].theatre_id),
    customerId: customer.body.user.id,
    customerEmail,
    customerToken: customer.body.token,
    adminToken: makeToken(admins[0].id, "admin", null),
  };
});

after(async () => {
  if (!hasDatabase) return;

  if (createdReferences.length > 0) {
    await pool.query(
      `DELETE FROM payments
       WHERE booking_id IN (
         SELECT id FROM bookings WHERE reference = ANY($1::varchar[])
       )`,
      [createdReferences],
    );
    await pool.query(
      `DELETE FROM tickets
       WHERE booking_id IN (
         SELECT id FROM bookings WHERE reference = ANY($1::varchar[])
       )`,
      [createdReferences],
    );
    await pool.query(
      "DELETE FROM bookings WHERE reference = ANY($1::varchar[])",
      [createdReferences],
    );
  }
  if (createdScreeningIds.length > 0) {
    await pool.query(
      "DELETE FROM screenings WHERE id = ANY($1::integer[])",
      [createdScreeningIds],
    );
  }
  if (createdUserEmails.length > 0) {
    await pool.query("DELETE FROM users WHERE email = ANY($1::text[])", [
      createdUserEmails,
    ]);
  }
  await pool.end();
});

async function createBooking({
  status = "reserved",
  theatreId = fixture.theatreId,
  email = `fr027-guest-${randomUUID()}@example.test`,
  userId = null,
  startsAt = null,
  paymentDeadline = undefined,
  holdExpiresAt = undefined,
} = {}) {
  const hallId = fixture.hallByTheatre.get(theatreId);
  assert.ok(hallId, "expected a hall for the booking theatre");
  const { rows: screenings } = await pool.query(
    `INSERT INTO screenings
       (movie_id, hall_id, starts_at, base_price, is_premiere, published)
     SELECT source.movie_id, $1,
            CASE
              WHEN $3::timestamptz IS NULL
                THEN now() + ($2::integer * INTERVAL '1 day')
              ELSE $3::timestamptz
            END,
            source.base_price, source.is_premiere, true
     FROM (
       SELECT screening.movie_id, screening.base_price, screening.is_premiere
       FROM screenings AS screening
       JOIN movies AS movie ON movie.id = screening.movie_id
       WHERE screening.published = true
         AND movie.published = true
         AND screening.starts_at > now()
       ORDER BY screening.starts_at
       LIMIT 1
     ) AS source
     RETURNING id, hall_id, starts_at`,
    [hallId, nextScreeningDay++, startsAt],
  );
  assert.equal(screenings.length, 1, "expected a published movie to copy");
  const screening = screenings[0];
  createdScreeningIds.push(screening.id);

  const reference = `RIO-${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`;
  const deadline =
    paymentDeadline ??
    (status === "reserved"
      ? new Date(screening.starts_at.getTime() - 2 * 60 * 60 * 1000)
      : null);
  const holdExpiry =
    holdExpiresAt ??
    (status === "held" ? new Date(Date.now() + 60 * 60 * 1000) : null);
  const { rows: bookings } = await pool.query(
    `INSERT INTO bookings
       (reference, user_id, guest_email, screening_id, status,
        hold_expires_at, payment_deadline, total_price)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 15.00)
     RETURNING id`,
    [
      reference,
      userId,
      userId === null ? email : null,
      screening.id,
      status,
      holdExpiry,
      deadline,
    ],
  );
  createdReferences.push(reference);

  const { rows: seats } = await pool.query(
    `SELECT id
     FROM seats
     WHERE hall_id = $1 AND type = 'normal'
     ORDER BY row_number, seat_number
     LIMIT 1`,
    [hallId],
  );
  assert.equal(seats.length, 1, "expected a normal seat");
  await pool.query(
    `INSERT INTO tickets
       (booking_id, screening_id, seat_id, ticket_type, price)
     VALUES ($1, $2, $3, 'adult', 15.00)`,
    [bookings[0].id, screening.id, seats[0].id],
  );

  if (status === "paid") {
    await pool.query(
      `INSERT INTO payments (booking_id, method, amount, paid_at)
       VALUES ($1, 'online', 15.00, now())`,
      [bookings[0].id],
    );
  }
  return {
    reference,
    email: userId === null ? email : null,
    screeningId: screening.id,
  };
}

async function getCashierBookings(query) {
  return request(app)
    .get("/api/cashier/bookings")
    .set("Authorization", `Bearer ${fixture.cashierToken}`)
    .query(query);
}

test(
  "cashier searches by reference and case-insensitive guest or account e-mail",
  { skip: !hasDatabase },
  async () => {
    const guestEmail = `find-guest-${randomUUID()}@example.test`;
    const guest = await createBooking({ email: guestEmail });
    const account = await createBooking({
      status: "paid",
      userId: fixture.customerId,
    });

    const byReference = await getCashierBookings({
      reference: ` ${guest.reference.toLowerCase()} `,
    });
    assert.equal(byReference.status, 200);
    assert.equal(byReference.body.bookings.length, 1);
    const [listedGuest] = byReference.body.bookings;
    assert.equal(listedGuest.reference, guest.reference);
    assert.equal(listedGuest.customerName, null);
    assert.equal(listedGuest.email, guestEmail);
    assert.deepEqual(Object.keys(listedGuest.screening).sort(), [
      "hall",
      "id",
      "movie",
      "startsAt",
    ]);
    assert.equal(typeof listedGuest.screening.movie.title, "string");
    assert.equal(listedGuest.seats.length, 1);

    const guestSearch = await getCashierBookings({
      email: guestEmail.toUpperCase(),
    });
    assert.equal(guestSearch.status, 200);
    assert.deepEqual(
      guestSearch.body.bookings.map(({ reference }) => reference),
      [guest.reference],
    );

    const accountByEmail = await getCashierBookings({
      email: fixture.customerEmail.toUpperCase(),
    });
    assert.equal(accountByEmail.status, 200);
    assert.equal(accountByEmail.body.bookings.length, 1);
    assert.equal(accountByEmail.body.bookings[0].reference, account.reference);
    assert.equal(accountByEmail.body.bookings[0].customerName, "FR-027 Customer");
  },
);

test(
  "cashier search scopes results and excludes started or expired bookings",
  { skip: !hasDatabase },
  async () => {
    const email = `filter-${randomUUID()}@example.test`;
    const valid = await createBooking({ email });
    const held = await createBooking({ status: "held", email });
    const expiredReservation = await createBooking({
      email,
      paymentDeadline: new Date(Date.now() - 60_000),
    });
    const expiredHold = await createBooking({
      status: "held",
      email,
      holdExpiresAt: new Date(Date.now() - 60_000),
    });
    const expired = await createBooking({ status: "expired", email });
    const cancelled = await createBooking({ status: "cancelled", email });
    const started = await createBooking({
      status: "paid",
      email,
      startsAt: new Date(Date.now() - 60_000),
    });
    const otherTheatre = await createBooking({
      theatreId: fixture.otherTheatreId,
      email,
    });

    const response = await getCashierBookings({ email });
    assert.equal(response.status, 200);
    assert.deepEqual(
      response.body.bookings.map(({ reference }) => reference).sort(),
      [valid.reference, held.reference].sort(),
    );
    for (const hidden of [
      expiredReservation,
      expiredHold,
      expired,
      cancelled,
      started,
      otherTheatre,
    ]) {
      assert.equal(
        response.body.bookings.some(
          ({ reference }) => reference === hidden.reference,
        ),
        false,
      );
    }

    const crossTheatreByReference = await getCashierBookings({
      reference: otherTheatre.reference,
    });
    assert.deepEqual(crossTheatreByReference.body, { bookings: [] });
    const noMatch = await getCashierBookings({
      reference: "RIO-NOTFOUND",
    });
    assert.equal(noMatch.status, 200);
    assert.deepEqual(noMatch.body, { bookings: [] });
  },
);

test(
  "cashier search validates exclusive query parameters and caps results",
  { skip: !hasDatabase },
  async () => {
    const neither = await getCashierBookings({});
    assert.equal(neither.status, 400);
    assert.deepEqual(neither.body.error.details.fields, {
      reference: "Give a reference or an e-mail",
    });

    const both = await getCashierBookings({
      reference: "RIO-EXAMPLE",
      email: "valid@example.test",
    });
    assert.equal(both.status, 400);
    assert.deepEqual(both.body.error.details.fields, {
      reference: "Give a reference or an e-mail",
    });

    const invalidEmail = await getCashierBookings({ email: "invalid" });
    assert.equal(invalidEmail.status, 400);
    assert.equal(
      invalidEmail.body.error.details.fields.email,
      "Invalid e-mail address",
    );

    const email = `limit-${randomUUID()}@example.test`;
    for (let index = 0; index < 21; index += 1) {
      await createBooking({ email });
    }
    const response = await getCashierBookings({ email });
    assert.equal(response.status, 200);
    assert.equal(response.body.bookings.length, 20);
    const starts = response.body.bookings.map(({ screening }) =>
      Date.parse(screening.startsAt),
    );
    assert.deepEqual(starts, [...starts].sort((a, b) => a - b));
  },
);

test(
  "cashier marks reservations paid once and returns the shared booking shape",
  { skip: !hasDatabase },
  async () => {
    const booking = await createBooking();
    const path = `/api/cashier/bookings/${booking.reference}/mark-paid`;
    const first = await request(app)
      .post(path)
      .set("Authorization", `Bearer ${fixture.cashierToken}`);
    assert.equal(first.status, 200);
    assert.equal(first.body.status, "paid");
    assert.ok(first.body.paidAt);
    assert.equal(first.body.screeningId, booking.screeningId);

    const second = await request(app)
      .post(path)
      .set("Authorization", `Bearer ${fixture.cashierToken}`);
    assert.equal(second.status, 200);
    assert.equal(second.body.status, "paid");
    assert.equal(second.body.paidAt, first.body.paidAt);

    const { rows: payments } = await pool.query(
      `SELECT payment.method, payment.cashier_id
       FROM payments AS payment
       JOIN bookings AS booking ON booking.id = payment.booking_id
       WHERE booking.reference = $1`,
      [booking.reference],
    );
    assert.deepEqual(payments, [
      { method: "cashier", cashier_id: fixture.cashierId },
    ]);

    const paidOnline = await createBooking({ status: "paid" });
    const onlinePaidResponse = await request(app)
      .post(`/api/cashier/bookings/${paidOnline.reference}/mark-paid`)
      .set("Authorization", `Bearer ${fixture.cashierToken}`);
    assert.equal(onlinePaidResponse.status, 200);
    assert.equal(onlinePaidResponse.body.status, "paid");
    const { rows: onlinePayments } = await pool.query(
      `SELECT payment.method, payment.cashier_id
       FROM payments AS payment
       JOIN bookings AS booking ON booking.id = payment.booking_id
       WHERE booking.reference = $1`,
      [paidOnline.reference],
    );
    assert.deepEqual(onlinePayments, [{ method: "online", cashier_id: null }]);
  },
);

test(
  "cashier rejects expired reservations, non-reservations, and other theatres",
  { skip: !hasDatabase },
  async () => {
    const expired = await createBooking();
    await pool.query(
      "UPDATE bookings SET payment_deadline = now() - INTERVAL '1 second' WHERE reference = $1",
      [expired.reference],
    );
    const expiredResponse = await request(app)
      .post(`/api/cashier/bookings/${expired.reference}/mark-paid`)
      .set("Authorization", `Bearer ${fixture.cashierToken}`);
    assert.equal(expiredResponse.status, 409);
    assert.equal(expiredResponse.body.error.code, "RESERVATION_EXPIRED");

    for (const status of ["held", "expired", "cancelled"]) {
      const booking = await createBooking({ status });
      const response = await request(app)
        .post(`/api/cashier/bookings/${booking.reference}/mark-paid`)
        .set("Authorization", `Bearer ${fixture.cashierToken}`);
      assert.equal(response.status, 409);
      assert.equal(response.body.error.code, "NOT_A_RESERVATION");
      assert.equal(response.body.error.details.status, status);
    }

    const otherTheatre = await createBooking({
      theatreId: fixture.otherTheatreId,
    });
    const response = await request(app)
      .post(`/api/cashier/bookings/${otherTheatre.reference}/mark-paid`)
      .set("Authorization", `Bearer ${fixture.cashierToken}`);
    assert.equal(response.status, 404);
    assert.equal(response.body.error.code, "BOOKING_NOT_FOUND");
  },
);

test(
  "online payment and cashier marking paid create one payment",
  { skip: !hasDatabase },
  async () => {
    const booking = await createBooking();
    const [online, cashier] = await Promise.all([
      request(app)
        .post(`/api/bookings/${booking.reference}/pay`)
        .send({ email: booking.email, acceptNoRefund: true }),
      request(app)
        .post(`/api/cashier/bookings/${booking.reference}/mark-paid`)
        .set("Authorization", `Bearer ${fixture.cashierToken}`),
    ]);
    assert.equal(online.status, 200);
    assert.equal(cashier.status, 200);

    const { rows: payments } = await pool.query(
      `SELECT payment.method
       FROM payments AS payment
       JOIN bookings AS booking ON booking.id = payment.booking_id
       WHERE booking.reference = $1`,
      [booking.reference],
    );
    assert.equal(payments.length, 1);
    assert.ok(["online", "cashier"].includes(payments[0].method));
  },
);

test(
  "cashier router enforces authentication, role, and theatre assignment",
  { skip: !hasDatabase },
  async () => {
    const anonymous = await request(app).get("/api/cashier/bookings");
    assert.equal(anonymous.status, 401);
    assert.equal(anonymous.body.error.code, "UNAUTHORIZED");

    for (const token of [fixture.customerToken, fixture.adminToken]) {
      const response = await request(app)
        .get("/api/cashier/bookings")
        .set("Authorization", `Bearer ${token}`);
      assert.equal(response.status, 403);
      assert.equal(response.body.error.code, "FORBIDDEN");
    }

    const noTheatreToken = makeToken(fixture.cashierId, "cashier", null);
    const noTheatre = await request(app)
      .get("/api/cashier/bookings")
      .set("Authorization", `Bearer ${noTheatreToken}`);
    assert.equal(noTheatre.status, 403);
    assert.equal(noTheatre.body.error.code, "FORBIDDEN");
  },
);
