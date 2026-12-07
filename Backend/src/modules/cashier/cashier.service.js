import pool from "../../db.js";
import { findBookingResponseById } from "../bookings/bookings.db.js";
import {
  createCashierSale,
  toBookingResponse,
} from "../bookings/bookings.service.js";
import { ticketPrices } from "../bookings/pricing.js";
import {
  findCashierBookings,
  findCashierScreenings,
  lockCashierBookingForPayment,
} from "./cashier.db.js";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class CashierServiceError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    if (details) this.details = details;
  }
}

function validationError(fields) {
  return new CashierServiceError(
    400,
    "VALIDATION_ERROR",
    "Request validation failed.",
    { fields },
  );
}

function parseDate(value) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    Number(value.slice(0, 4)) < 1
  ) {
    return null;
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
    ? value
    : null;
}

function helsinkiToday() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Helsinki",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  );
  return `${values.year}-${values.month}-${values.day}`;
}

export async function listCashierScreenings(query, theatreId) {
  let date = helsinkiToday();
  if (query.date !== undefined) {
    date = parseDate(query.date);
    if (!date) {
      throw validationError({ date: "Date must be in YYYY-MM-DD format" });
    }
  }

  const rows = await findCashierScreenings({ theatreId, date });
  return {
    screenings: rows.map((row) => ({
      id: row.id,
      startsAt: new Date(row.starts_at).toISOString(),
      theatreName: row.theatre_name,
      hallName: row.hall_name,
      basePrice: Number(row.base_price),
      isPremiere: row.is_premiere,
      privateFor: row.private_for ?? null,
      prices: ticketPrices(row.base_price, row.is_premiere),
      movie: {
        id: row.movie_id,
        title: row.movie_title,
        ageRating: row.age_rating,
      },
      hall: { id: row.hall_id, name: row.hall_name },
    })),
  };
}

function validateBookingSearch(query) {
  const hasReference = query.reference !== undefined;
  const hasEmail = query.email !== undefined;
  if (hasReference === hasEmail) {
    throw validationError({ reference: "Give a reference or an e-mail" });
  }

  if (hasReference) {
    if (typeof query.reference !== "string") {
      throw validationError({ reference: "Invalid reference" });
    }
    return { reference: query.reference.trim().toUpperCase() };
  }

  if (
    typeof query.email !== "string" ||
    query.email.length > 254 ||
    !EMAIL_PATTERN.test(query.email)
  ) {
    throw validationError({ email: "Invalid e-mail address" });
  }
  return { email: query.email };
}

export async function sellCashierBooking(body, user) {
  return createCashierSale(body, user);
}

export async function searchCashierBookings(query, theatreId) {
  const search = validateBookingSearch(query);
  const rows = await findCashierBookings({ theatreId, ...search });
  const bookings = [];
  let bookingRows = [];
  let bookingId;

  for (const row of rows) {
    if (bookingId !== row.id) {
      if (bookingRows.length > 0) {
        bookings.push(toCashierBookingResponse(bookingRows));
      }
      bookingRows = [];
      bookingId = row.id;
    }
    bookingRows.push(row);
  }
  if (bookingRows.length > 0) {
    bookings.push(toCashierBookingResponse(bookingRows));
  }
  return { bookings };
}

function toCashierBookingResponse(rows) {
  const [booking] = rows;
  return {
    ...toBookingResponse(booking, rows, true),
    customerName: booking.customer_name ?? null,
    screening: {
      id: booking.response_screening_id,
      startsAt: new Date(booking.response_starts_at).toISOString(),
      movie: {
        id: booking.movie_id,
        title: booking.movie_title,
      },
      hall: { name: booking.hall_name },
    },
  };
}

export async function markCashierBookingPaid(reference, user) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const booking = await lockCashierBookingForPayment(
      client,
      reference,
      user.theatreId,
    );
    if (!booking) {
      throw new CashierServiceError(
        404,
        "BOOKING_NOT_FOUND",
        "The requested booking was not found.",
      );
    }

    if (booking.status === "paid") {
      const rows = await findBookingResponseById(client, booking.id);
      await client.query("COMMIT");
      return toBookingResponse(rows[0], rows, true);
    }

    if (booking.status === "reserved" && booking.reservation_expired) {
      throw new CashierServiceError(
        409,
        "RESERVATION_EXPIRED",
        "The reservation payment deadline has passed.",
      );
    }

    if (booking.status !== "reserved") {
      throw new CashierServiceError(
        409,
        "NOT_A_RESERVATION",
        "Only reservations can be marked as paid.",
        { status: booking.status },
      );
    }

    await client.query("UPDATE bookings SET status = 'paid' WHERE id = $1", [
      booking.id,
    ]);
    await client.query(
      `INSERT INTO payments (booking_id, method, amount, paid_at, cashier_id)
       VALUES ($1, 'cashier', $2, now(), $3)`,
      [booking.id, booking.total_price, user.id],
    );

    const rows = await findBookingResponseById(client, booking.id);
    await client.query("COMMIT");
    return toBookingResponse(rows[0], rows, true);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
