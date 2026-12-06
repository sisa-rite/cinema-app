import "dotenv/config";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import request from "supertest";

process.env.JWT_SECRET = "fr029-cashier-sales-test-secret";

const { default: app } = await import("../src/app.js");
const { default: pool } = await import("../src/db.js");
const { ticketPrices } = await import("../src/modules/bookings/pricing.js");
const hasDatabase = Boolean(process.env.DATABASE_URL);
const createdReferences = [];
const createdScreeningIds = [];
const createdMovieIds = [];
const createdUserEmails = [];
let fixture;

function makeToken(id, role, theatreId) {
  return jwt.sign(
    { sub: String(id), role, theatreId },
    process.env.JWT_SECRET,
    { algorithm: "HS256", expiresIn: "1h" },
  );
}

function helsinkiDate(offset = 0) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Helsinki",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  );
  const date = new Date(
    Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day)),
  );
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function dateInHelsinki(instant) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Helsinki",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);
  const values = Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  );
  return `${values.year}-${values.month}-${values.day}`;
}

before(async () => {
  if (!hasDatabase) return;

  const { rows: halls } = await pool.query(
    `SELECT DISTINCT ON (theatre.id)
            theatre.id AS theatre_id, theatre.name AS theatre_name,
            hall.id AS hall_id,
            hall.wheelchair_spaces
     FROM theatres AS theatre
     JOIN halls AS hall ON hall.theatre_id = theatre.id
     WHERE hall.wheelchair_spaces > 0
     ORDER BY theatre.id, hall.id`,
  );
  assert.ok(halls.length >= 2, "expected wheelchair spaces in two theatres");

  const { rows: movies } = await pool.query(
    `SELECT id
     FROM movies
     WHERE published = true
     ORDER BY id
     LIMIT 1`,
  );
  assert.equal(movies.length, 1, "expected a published movie");

  const cashierEmail = `fr029-cashier-${randomUUID()}@example.test`;
  const unassignedCashierEmail = `fr029-unassigned-${randomUUID()}@example.test`;
  createdUserEmails.push(cashierEmail, unassignedCashierEmail);
  const { rows: cashiers } = await pool.query(
    `INSERT INTO users (name, email, password_hash, role, theatre_id)
     VALUES
       ('FR-029 Cashier', $1, 'not-used', 'cashier', $3),
       ('FR-029 Unassigned Cashier', $2, 'not-used', 'cashier', NULL)
     RETURNING id, theatre_id`,
    [cashierEmail, unassignedCashierEmail, halls[0].theatre_id],
  );

  const customerEmail = `fr029-customer-${randomUUID()}@example.test`;
  createdUserEmails.push(customerEmail);
  const customer = await request(app).post("/api/auth/register").send({
    name: "FR-029 Customer",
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
    theatreName: halls[0].theatre_name,
    hallId: halls[0].hall_id,
    wheelchairSpaces: halls[0].wheelchair_spaces,
    otherTheatreId: halls[1].theatre_id,
    otherHallId: halls[1].hall_id,
    movieId: movies[0].id,
    cashierId: cashiers[0].id,
    cashierToken: makeToken(
      cashiers[0].id,
      "cashier",
      halls[0].theatre_id,
    ),
    unassignedCashierToken: makeToken(cashiers[1].id, "cashier", null),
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
  if (createdMovieIds.length > 0) {
    await pool.query(
      "DELETE FROM movies WHERE id = ANY($1::integer[])",
      [createdMovieIds],
    );
  }
  if (createdUserEmails.length > 0) {
    await pool.query("DELETE FROM users WHERE email = ANY($1::text[])", [
      createdUserEmails,
    ]);
  }
  await pool.end();
});

async function createScreening({
  theatreId = fixture.theatreId,
  hallId =
    theatreId === fixture.theatreId ? fixture.hallId : fixture.otherHallId,
  movieId = fixture.movieId,
  date = helsinkiDate(5),
  startTime = "20:00",
  basePrice = 12.5,
  isPremiere = false,
  published = true,
} = {}) {
  const { rows } = await pool.query(
    `INSERT INTO screenings
       (movie_id, hall_id, starts_at, base_price, is_premiere, published)
     VALUES (
       $1, $2,
       (($3::date + $4::time) AT TIME ZONE 'Europe/Helsinki'),
       $5, $6, $7
     )
     RETURNING id, hall_id, starts_at, base_price, is_premiere`,
    [movieId, hallId, date, startTime, basePrice, isPremiere, published],
  );
  createdScreeningIds.push(rows[0].id);
  return rows[0];
}

async function findSeats(screeningId, count) {
  const { rows } = await pool.query(
    `SELECT seat.id
     FROM seats AS seat
     WHERE seat.hall_id = (
       SELECT hall_id FROM screenings WHERE id = $1
     )
       AND seat.type = 'normal'
     ORDER BY seat.row_number, seat.seat_number
     LIMIT $2`,
    [screeningId, count],
  );
  assert.equal(rows.length, count, `expected ${count} normal seats`);
  return rows.map(({ id }) => id);
}

function getCashierScreenings(token = fixture.cashierToken) {
  return request(app)
    .get("/api/cashier/screenings")
    .set("Authorization", `Bearer ${token}`);
}

function postCashierSale(body, token = fixture.cashierToken) {
  return request(app)
    .post("/api/cashier/sales")
    .set("Authorization", `Bearer ${token}`)
    .send(body);
}

function postOnlineHold(screeningId, seatIds, email) {
  return request(app)
    .post("/api/bookings")
    .send({ screeningId, seatIds, email });
}

test(
  "migration permits cashier-only booking ownership and still rejects ownerless bookings",
  { skip: !hasDatabase },
  async () => {
    const screening = await createScreening();
    const reference = `RIO-${randomUUID().replaceAll("-", "").slice(0, 6).toUpperCase()}`;
    createdReferences.push(reference);

    const { rows } = await pool.query(
      `INSERT INTO bookings
         (reference, screening_id, status, total_price, sold_by_cashier_id)
       VALUES ($1, $2, 'paid', 10, $3)
       RETURNING sold_by_cashier_id`,
      [reference, screening.id, fixture.cashierId],
    );
    assert.equal(rows[0].sold_by_cashier_id, fixture.cashierId);

    const ownerlessReference = `RIO-${randomUUID().replaceAll("-", "").slice(0, 6).toUpperCase()}`;
    await assert.rejects(
      pool.query(
        `INSERT INTO bookings
           (reference, screening_id, status, total_price)
         VALUES ($1, $2, 'paid', 10)`,
        [ownerlessReference, screening.id],
      ),
      (error) => error.code === "23514" &&
        error.constraint === "booking_has_owner",
    );
  },
);

test(
  "cashier screenings are scoped, date-filtered, published, and omit started screenings",
  { skip: !hasDatabase },
  async () => {
    const date = helsinkiDate(5);
    const nextDate = helsinkiDate(6);
    const yesterday = helsinkiDate(-1);
    const own = await createScreening({ date });
    const nextDay = await createScreening({ date: nextDate });
    const otherTheatre = await createScreening({
      theatreId: fixture.otherTheatreId,
      date,
    });
    const unpublished = await createScreening({ date, published: false });
    const past = await createScreening({ date: yesterday });
    const started = await createScreening({
      date: yesterday,
      startTime: "23:59",
    });

    const { rows: movies } = await pool.query(
      `INSERT INTO movies (title, age_rating, published)
       VALUES ($1, 'K-12', false)
       RETURNING id`,
      [`FR-029 unpublished ${randomUUID()}`],
    );
    createdMovieIds.push(movies[0].id);
    const unpublishedMovie = await createScreening({
      date,
      movieId: movies[0].id,
    });

    const response = await request(app)
      .get("/api/cashier/screenings")
      .set("Authorization", `Bearer ${fixture.cashierToken}`)
      .query({ date });
    assert.equal(response.status, 200);
    const items = response.body.screenings;
    const ids = items.map(({ id }) => id);
    assert.ok(ids.includes(own.id));
    for (const hidden of [
      nextDay,
      otherTheatre,
      unpublished,
      past,
      started,
      unpublishedMovie,
    ]) {
      assert.equal(ids.includes(hidden.id), false);
    }
    for (const item of items) {
      assert.equal(item.theatreName, fixture.theatreName);
      assert.equal(dateInHelsinki(new Date(item.startsAt)), date);
      assert.ok(Date.parse(item.startsAt) > Date.now());
      assert.deepEqual(
        item.prices,
        ticketPrices(item.basePrice, item.isPremiere),
      );
      assert.deepEqual(Object.keys(item.movie).sort(), [
        "ageRating",
        "id",
        "title",
      ]);
      assert.deepEqual(Object.keys(item.hall).sort(), ["id", "name"]);
      assert.deepEqual(Object.keys(item.prices).sort(), ["adult", "child"]);
    }
    assert.deepEqual(
      items.map(({ startsAt }) => Date.parse(startsAt)),
      items
        .map(({ startsAt }) => Date.parse(startsAt))
        .sort((left, right) => left - right),
    );

    const pastDay = await request(app)
      .get("/api/cashier/screenings")
      .set("Authorization", `Bearer ${fixture.cashierToken}`)
      .query({ date: yesterday });
    assert.equal(pastDay.status, 200);
    assert.deepEqual(pastDay.body, { screenings: [] });

    const invalidDate = await request(app)
      .get("/api/cashier/screenings")
      .set("Authorization", `Bearer ${fixture.cashierToken}`)
      .query({ date: "2026-02-30" });
    assert.equal(invalidDate.status, 400);
    assert.equal(invalidDate.body.error.code, "VALIDATION_ERROR");
    assert.equal(typeof invalidDate.body.error.details.fields.date, "string");

    const today = await getCashierScreenings();
    assert.equal(today.status, 200);
    assert.ok(
      today.body.screenings.every(
        ({ startsAt }) => dateInHelsinki(new Date(startsAt)) === helsinkiDate(),
      ),
    );
  },
);

test(
  "cashier sale supports optional e-mail, shared ticket pricing, and lookup",
  { skip: !hasDatabase },
  async () => {
    const screening = await createScreening({ isPremiere: true });
    const seatIds = await findSeats(screening.id, 2);

    const historyScreening = await createScreening({
      theatreId: fixture.otherTheatreId,
    });
    const historySeatIds = await findSeats(historyScreening.id, 9);
    const historyReference = `RIO-${randomUUID().replaceAll("-", "").slice(0, 6).toUpperCase()}`;
    createdReferences.push(historyReference);
    const { rows: history } = await pool.query(
      `INSERT INTO bookings
         (reference, user_id, screening_id, status, total_price)
       VALUES ($1, $2, $3, 'paid', 112.5)
       RETURNING id`,
      [historyReference, fixture.customerId, historyScreening.id],
    );
    await pool.query(
      `INSERT INTO tickets
         (booking_id, screening_id, seat_id, ticket_type, price)
       SELECT $1, $2, seat_id, 'adult', 12.5
       FROM unnest($3::integer[]) AS seats(seat_id)`,
      [history[0].id, historyScreening.id, historySeatIds],
    );

    const sale = await postCashierSale({
      screeningId: screening.id,
      seatIds,
      childTickets: 1,
      wheelchairSpaces: 1,
      email: fixture.customerEmail.toUpperCase(),
    });
    assert.equal(sale.status, 201);
    createdReferences.push(sale.body.reference);
    assert.equal(sale.body.status, "paid");
    assert.equal(sale.body.email, fixture.customerEmail);
    assert.ok(sale.body.paidAt);
    assert.equal(sale.body.holdExpiresAt, null);
    assert.equal(sale.body.paymentDeadline, null);
    assert.equal(sale.body.wheelchairSpaces, 1);
    assert.equal(sale.body.wheelchairDiscounts, 0);
    assert.equal(Object.hasOwn(sale.body, "sold_by_cashier_id"), false);
    assert.equal(sale.body.seats[0].ticketType, "adult");
    assert.equal(sale.body.seats[1].ticketType, "child");
    const prices = ticketPrices(screening.base_price, true);
    assert.equal(sale.body.seats[0].price, prices.adult);
    assert.equal(sale.body.seats[1].price, prices.child);
    assert.ok(sale.body.seats.every(({ discountNote }) => discountNote === null));
    assert.equal(
      sale.body.totalPrice,
      prices.adult * 2 + prices.child,
    );
    const { rows: saleRows } = await pool.query(
      `SELECT booking.status, booking.user_id, booking.guest_email,
              booking.sold_by_cashier_id, booking.hold_expires_at,
              booking.payment_deadline, payment.method, payment.amount,
              payment.cashier_id
       FROM bookings AS booking
       JOIN payments AS payment ON payment.booking_id = booking.id
       WHERE booking.reference = $1`,
      [sale.body.reference],
    );
    assert.deepEqual(saleRows, [
      {
        status: "paid",
        user_id: null,
        guest_email: fixture.customerEmail,
        sold_by_cashier_id: fixture.cashierId,
        hold_expires_at: null,
        payment_deadline: null,
        method: "cashier",
        amount: String(sale.body.totalPrice),
        cashier_id: fixture.cashierId,
      },
    ]);

    const seatMap = await request(app).get(
      `/api/screenings/${screening.id}/seats`,
    );
    assert.equal(seatMap.status, 200);
    for (const seatId of seatIds) {
      assert.equal(
        seatMap.body.seats.find(({ id }) => id === seatId).state,
        "sold",
      );
    }

    const byReference = await request(app)
      .get("/api/cashier/bookings")
      .set("Authorization", `Bearer ${fixture.cashierToken}`)
      .query({ reference: sale.body.reference });
    assert.equal(byReference.status, 200);
    assert.equal(byReference.body.bookings[0].reference, sale.body.reference);

    const byEmail = await request(app)
      .get("/api/cashier/bookings")
      .set("Authorization", `Bearer ${fixture.cashierToken}`)
      .query({ email: fixture.customerEmail });
    assert.ok(
      byEmail.body.bookings.some(
        ({ reference }) => reference === sale.body.reference,
      ),
    );

    const publicLookup = await request(app)
      .get(`/api/bookings/${sale.body.reference}`)
      .query({ email: fixture.customerEmail });
    assert.equal(publicLookup.status, 200);
    assert.equal(publicLookup.body.status, "paid");

    const noEmailScreening = await createScreening();
    const [noEmailSeat] = await findSeats(noEmailScreening.id, 1);
    const noEmailSale = await postCashierSale({
      screeningId: noEmailScreening.id,
      seatIds: [noEmailSeat],
      email: "",
    });
    assert.equal(noEmailSale.status, 201);
    createdReferences.push(noEmailSale.body.reference);
    assert.equal(noEmailSale.body.email, null);
    assert.equal(noEmailSale.body.wheelchairDiscounts, 0);
  },
);

test(
  "cashier sale validates scope, start time, seats, ticket count, and wheelchair capacity",
  { skip: !hasDatabase },
  async () => {
    const ownScreening = await createScreening();
    const [seatId] = await findSeats(ownScreening.id, 1);
    const crossTheatreScreening = await createScreening({
      theatreId: fixture.otherTheatreId,
    });
    const [otherSeat] = await findSeats(crossTheatreScreening.id, 1);
    const crossTheatre = await postCashierSale({
      screeningId: crossTheatreScreening.id,
      seatIds: [otherSeat],
    });
    assert.equal(crossTheatre.status, 404);
    assert.equal(crossTheatre.body.error.code, "SCREENING_NOT_FOUND");

    const unpublished = await createScreening({ published: false });
    const [unpublishedSeat] = await findSeats(unpublished.id, 1);
    const hidden = await postCashierSale({
      screeningId: unpublished.id,
      seatIds: [unpublishedSeat],
    });
    assert.equal(hidden.status, 404);
    assert.equal(hidden.body.error.code, "SCREENING_NOT_FOUND");

    const started = await createScreening({
      date: helsinkiDate(),
      startTime: "00:01",
    });
    const [startedSeat] = await findSeats(started.id, 1);
    const closed = await postCashierSale({
      screeningId: started.id,
      seatIds: [startedSeat],
    });
    assert.equal(closed.status, 409);
    assert.equal(closed.body.error.code, "SALES_CLOSED");

    const noTickets = await postCashierSale({
      screeningId: ownScreening.id,
      seatIds: [],
    });
    assert.equal(noTickets.status, 400);
    assert.equal(noTickets.body.error.code, "VALIDATION_ERROR");
    assert.ok(noTickets.body.error.details.fields.seatIds);

    const invalidEmail = await postCashierSale({
      screeningId: ownScreening.id,
      seatIds: [seatId],
      email: "not-an-email",
    });
    assert.equal(invalidEmail.status, 400);
    assert.ok(invalidEmail.body.error.details.fields.email);

    const noWheelchairScreening = await createScreening();
    const firstWheelchairSale = await postCashierSale({
      screeningId: noWheelchairScreening.id,
      seatIds: [],
      wheelchairSpaces: 1,
    });
    assert.equal(firstWheelchairSale.status, 201);
    createdReferences.push(firstWheelchairSale.body.reference);
    const excessiveWheelchairCount = Math.min(10, fixture.wheelchairSpaces);
    const unavailableWheelchairs = await postCashierSale({
      screeningId: noWheelchairScreening.id,
      seatIds: [],
      wheelchairSpaces: excessiveWheelchairCount,
    });
    assert.equal(unavailableWheelchairs.status, 409);
    assert.equal(
      unavailableWheelchairs.body.error.code,
      "WHEELCHAIR_SPACES_UNAVAILABLE",
    );
    assert.equal(
      unavailableWheelchairs.body.error.details.available,
      fixture.wheelchairSpaces - 1,
    );

    const holdScreening = await createScreening();
    const [heldSeat] = await findSeats(holdScreening.id, 1);
    const hold = await postOnlineHold(
      holdScreening.id,
      [heldSeat],
      `fr029-hold-${randomUUID()}@example.test`,
    );
    assert.equal(hold.status, 201);
    createdReferences.push(hold.body.reference);
    const taken = await postCashierSale({
      screeningId: holdScreening.id,
      seatIds: [heldSeat],
    });
    assert.equal(taken.status, 409);
    assert.equal(taken.body.error.code, "SEATS_UNAVAILABLE");
    assert.deepEqual(taken.body.error.details.seatIds, [heldSeat]);
  },
);

test(
  "cashier sale has no ticket limit",
  { skip: !hasDatabase },
  async () => {
    const screening = await createScreening();
    const seatIds = await findSeats(screening.id, 30);
    const sale = await postCashierSale({ screeningId: screening.id, seatIds });

    assert.equal(sale.status, 201);
    createdReferences.push(sale.body.reference);
    assert.equal(sale.body.seats.length, 30);
  },
);

test(
  "cashier sale and online hold competing for one seat have exactly one winner",
  { skip: !hasDatabase },
  async () => {
    const screening = await createScreening();
    const [seatId] = await findSeats(screening.id, 1);
    const [sale, hold] = await Promise.all([
      postCashierSale({
        screeningId: screening.id,
        seatIds: [seatId],
      }),
      postOnlineHold(
        screening.id,
        [seatId],
        `fr029-concurrent-${randomUUID()}@example.test`,
      ),
    ]);

    assert.equal([sale, hold].filter(({ status }) => status === 201).length, 1);
    const conflict = [sale, hold].find(({ status }) => status === 409);
    assert.ok(conflict);
    assert.equal(conflict.body.error.code, "SEATS_UNAVAILABLE");
    assert.deepEqual(conflict.body.error.details.seatIds, [seatId]);
    if (sale.status === 201) createdReferences.push(sale.body.reference);
    if (hold.status === 201) createdReferences.push(hold.body.reference);

    const { rows } = await pool.query(
      `SELECT COUNT(*)::integer AS count
       FROM tickets
       WHERE screening_id = $1 AND seat_id = $2`,
      [screening.id, seatId],
    );
    assert.equal(rows[0].count, 1);
  },
);

test(
  "cashier endpoints enforce authentication, role, and theatre assignment",
  { skip: !hasDatabase },
  async () => {
    const anonymous = await request(app).get("/api/cashier/screenings");
    assert.equal(anonymous.status, 401);
    assert.equal(anonymous.body.error.code, "UNAUTHORIZED");

    for (const token of [fixture.customerToken, fixture.adminToken]) {
      const response = await getCashierScreenings(token);
      assert.equal(response.status, 403);
      assert.equal(response.body.error.code, "FORBIDDEN");
    }

    const noTheatre = await getCashierScreenings(
      fixture.unassignedCashierToken,
    );
    assert.equal(noTheatre.status, 403);
    assert.equal(noTheatre.body.error.code, "FORBIDDEN");

    const noTheatreSale = await postCashierSale({}, fixture.unassignedCashierToken);
    assert.equal(noTheatreSale.status, 403);
    assert.equal(noTheatreSale.body.error.code, "FORBIDDEN");
  },
);
