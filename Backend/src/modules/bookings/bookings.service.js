import { randomInt } from "node:crypto";
import pool from "../../db.js";
import {
  countCustomerTickets,
  countReservedTicketsForScreening,
  countTakenWheelchairSpaces,
  deleteTicketsForBookings,
  expireExpiredScreeningBookings,
  findBookingsForCustomer,
  findBookingResponseById,
  findBookingByReferenceAndAccess,
  findPublishedScreening,
  findRequestedSeats,
  insertBooking,
  insertTickets,
  isScreeningSalesClosed,
  lockCustomer,
  lockBookingForCancellation,
  lockBookingForPayment,
  lockBookingForReservation,
  lockSeats,
  lockScreening,
  reserveBooking as updateBookingReservation,
} from "./bookings.db.js";
import {
  applyLoyaltyDiscount,
  ticketPrices,
  totalPrice,
} from "./pricing.js";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const REFERENCE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const MAX_RESERVED_TICKETS_PER_SCREENING = 6;

export class BookingsServiceError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    if (details) this.details = details;
  }
}

class TicketInsertConflict extends Error {}

function validationError(fields) {
  return new BookingsServiceError(
    400,
    "VALIDATION_ERROR",
    "Request validation failed.",
    { fields },
  );
}

function validateBookingBody(body, { isCustomer, cashierSale = false }) {
  if (!body || typeof body !== "object" || Array.isArray(body)) body = {};

  const fields = {};
  if (!Number.isSafeInteger(body.screeningId) || body.screeningId <= 0) {
    fields.screeningId = "Screening id must be a positive integer.";
  }
  const seatIdsValid =
    Array.isArray(body.seatIds) &&
    body.seatIds.every((id) => Number.isSafeInteger(id) && id > 0) &&
    new Set(body.seatIds).size === body.seatIds.length;
  const childTickets = body.childTickets ?? 0;
  const wheelchairSpaces = body.wheelchairSpaces ?? 0;
  const wheelchairValid =
    Number.isSafeInteger(wheelchairSpaces) &&
    wheelchairSpaces >= 0;

  if (!wheelchairValid) {
    fields.wheelchairSpaces = "Wheelchair spaces must be a whole number of 0 or more";
  }
  if (!seatIdsValid) {
    fields.seatIds = "Select unique seats";
  } else if (wheelchairValid) {
    const ticketCount = body.seatIds.length + wheelchairSpaces;
    if (ticketCount < 1) {
      fields.seatIds = "Select at least 1 ticket";
    }
  }
  if (
    !Number.isSafeInteger(childTickets) ||
    childTickets < 0 ||
    (seatIdsValid && childTickets > body.seatIds.length)
  ) {
    fields.childTickets = "Child tickets must be a whole number up to the number of seats";
  }
  let email = null;
  if (cashierSale) {
    const emailProvided =
      body.email !== undefined && body.email !== null && body.email !== "";
    if (
      emailProvided &&
      (typeof body.email !== "string" ||
        body.email.length > 254 ||
        !EMAIL_PATTERN.test(body.email))
    ) {
      fields.email = "Invalid e-mail address";
    } else if (emailProvided) {
      email = body.email.toLowerCase();
    }
  } else if (!isCustomer) {
    if (
      typeof body.email !== "string" ||
      body.email.length > 254 ||
      !EMAIL_PATTERN.test(body.email)
    ) {
      fields.email = "Invalid e-mail address";
    } else {
      email = body.email.toLowerCase();
    }
  }
  if (Object.keys(fields).length > 0) throw validationError(fields);

  return {
    screeningId: body.screeningId,
    seatIds: body.seatIds,
    childTickets,
    wheelchairSpaces,
    email,
  };
}

function validatePaymentBody(body, canOmitEmail) {
  if (!body || typeof body !== "object" || Array.isArray(body)) body = {};

  const fields = {};
  if (body.email === undefined && !canOmitEmail) {
    fields.email = "Invalid e-mail address";
  } else if (
    body.email !== undefined &&
    (typeof body.email !== "string" ||
      body.email.length > 254 ||
      !EMAIL_PATTERN.test(body.email))
  ) {
    fields.email = "Invalid e-mail address";
  }
  if (body.acceptNoRefund !== true) {
    fields.acceptNoRefund = "Confirm that paid tickets cannot be refunded";
  }
  if (Object.keys(fields).length > 0) throw validationError(fields);

  return { email: body.email?.toLowerCase() ?? null };
}

function generateReference() {
  let suffix = "";
  for (let index = 0; index < 6; index += 1) {
    suffix += REFERENCE_ALPHABET[randomInt(REFERENCE_ALPHABET.length)];
  }
  return `RIO-${suffix}`;
}

async function insertBookingWithReference(
  client,
  screeningId,
  userId,
  email,
  totalPrice,
  cashierId,
) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    // Keep a reference collision from aborting the surrounding transaction.
    await client.query("SAVEPOINT booking_reference");
    try {
      const booking = await insertBooking(
        client,
        screeningId,
        userId,
        email,
        totalPrice,
        generateReference(),
        cashierId,
      );
      await client.query("RELEASE SAVEPOINT booking_reference");
      return booking;
    } catch (error) {
      await client.query("ROLLBACK TO SAVEPOINT booking_reference");
      await client.query("RELEASE SAVEPOINT booking_reference");
      if (
        error.code !== "23505" ||
        error.constraint !== "bookings_reference_key" ||
        attempt === 2
      ) {
        throw error;
      }
    }
  }
}

function toBookingTicketResponse(tickets) {
  return {
    seats: tickets
      .filter((ticket) => ticket.seat_id !== null)
      .map((ticket) => ({
        id: ticket.seat_id,
        rowNumber: ticket.row_number,
        seatNumber: ticket.seat_number,
        ticketType: ticket.ticket_type,
        price: Number(ticket.ticket_price),
        discountNote: ticket.ticket_discount_note ?? null,
      })),
    wheelchairSpaces: tickets.filter((ticket) => ticket.is_wheelchair).length,
    wheelchairDiscounts: tickets.filter(
      (ticket) => ticket.is_wheelchair && ticket.ticket_discount_note != null,
    ).length,
  };
}

export function toBookingResponse(booking, seats, includePaidAt = false) {
  const response = {
    id: booking.id,
    reference: booking.reference,
    status: booking.response_status ?? booking.status,
    screeningId: booking.screening_id,
    email: booking.response_email ?? booking.user_email ?? booking.guest_email,
    holdExpiresAt: booking.hold_expires_at
      ? new Date(booking.hold_expires_at).toISOString()
      : null,
    paymentDeadline: booking.payment_deadline
      ? new Date(booking.payment_deadline).toISOString()
      : null,
    ...toBookingTicketResponse(seats),
    totalPrice: Number(booking.total_price),
  };
  if (includePaidAt) {
    response.paidAt = booking.paid_at
      ? new Date(booking.paid_at).toISOString()
      : null;
  }
  return response;
}

// The last `childTickets` seats become child tickets; seats are interchangeable for pricing.
function buildTickets(seatIds, seats, childTickets, wheelchairSpaces, prices) {
  const firstChildIndex = seatIds.length - childTickets;
  const seatsById = new Map(seats.map((seat) => [seat.id, seat]));
  const seatTickets = seatIds.map((seatId, index) => {
    const seat = seatsById.get(seatId);
    const ticketType = index < firstChildIndex ? "adult" : "child";
    return {
      seatId,
      isWheelchair: false,
      ticketType,
      rowNumber: seat.row_number,
      seatNumber: seat.seat_number,
      price: prices[ticketType],
      discountNote: null,
    };
  });
  const wheelchairTickets = Array.from({ length: wheelchairSpaces }, () => ({
    seatId: null,
    isWheelchair: true,
    ticketType: "adult",
    price: prices.adult,
    discountNote: null,
  }));
  return [...seatTickets, ...wheelchairTickets];
}

async function createBookingRecord({
  screening,
  screeningId,
  seatIds,
  childTickets,
  wheelchairSpaces,
  email,
  userId,
  cashierId = null,
}) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    try {
      if (userId !== null) await lockCustomer(client, userId);
      const lockedScreening = await lockScreening(client, screeningId);
      if (!lockedScreening) {
        throw new BookingsServiceError(
          404,
          "SCREENING_NOT_FOUND",
          "The requested screening was not found.",
        );
      }
      if (lockedScreening.private_for !== null) {
        throw new BookingsServiceError(
          cashierId === null ? 404 : 409,
          cashierId === null ? "SCREENING_NOT_FOUND" : "SCREENING_PRIVATE",
          cashierId === null
            ? "The requested screening was not found."
            : "This screening is private and cannot be sold.",
        );
      }
      if (lockedScreening.sales_closed) {
        throw new BookingsServiceError(
          409,
          "SALES_CLOSED",
          "Sales for this screening have closed.",
        );
      }
      await lockSeats(client, seatIds);

      const expiredBookingIds = await expireExpiredScreeningBookings(
        client,
        screeningId,
      );
      if (expiredBookingIds.length > 0) {
        await deleteTicketsForBookings(client, expiredBookingIds);
      }

      const seats = await findRequestedSeats(
        client,
        screeningId,
        screening.hall_id,
        seatIds,
      );
      const unavailableSeatIds = seats
        .filter((seat) => !seat.available)
        .map((seat) => seat.id);
      if (unavailableSeatIds.length > 0) {
        throw new BookingsServiceError(
          409,
          "SEATS_UNAVAILABLE",
          "Some seats are no longer available.",
          { seatIds: unavailableSeatIds },
        );
      }

      if (wheelchairSpaces > 0) {
        const taken = await countTakenWheelchairSpaces(client, screeningId);
        const available = Math.max(screening.wheelchair_spaces - taken, 0);
        if (wheelchairSpaces > available) {
          throw new BookingsServiceError(
            409,
            "WHEELCHAIR_SPACES_UNAVAILABLE",
            "Not enough wheelchair spaces are left.",
            { available },
          );
        }
      }

      const prices = ticketPrices(screening.base_price, screening.is_premiere);
      let tickets = buildTickets(seatIds, seats, childTickets, wheelchairSpaces, prices);
      if (userId !== null) {
        const ticketsSoFar = await countCustomerTickets(userId, client);
        tickets = applyLoyaltyDiscount({ ticketsSoFar, tickets, prices });
      }
      const booking = await insertBookingWithReference(
        client,
        screeningId,
        userId,
        email,
        totalPrice(tickets.map((ticket) => ticket.price)),
        cashierId,
      );
      try {
        await insertTickets(client, booking.id, screeningId, tickets);
      } catch (error) {
        if (error.code === "23505") throw new TicketInsertConflict();
        throw error;
      }

      if (cashierId !== null) {
        await client.query(
          `INSERT INTO payments (booking_id, method, amount, paid_at, cashier_id)
           VALUES ($1, 'cashier', $2, now(), $3)`,
          [booking.id, booking.total_price, cashierId],
        );
      }

      const rows = await findBookingResponseById(client, booking.id);
      await client.query("COMMIT");
      return toBookingResponse(rows[0], rows, cashierId !== null);
    } catch (error) {
      await client.query("ROLLBACK");
      if (error instanceof TicketInsertConflict) {
        const unavailableSeats = await findRequestedSeats(
          client,
          screeningId,
          screening.hall_id,
          seatIds,
        );
        throw new BookingsServiceError(
          409,
          "SEATS_UNAVAILABLE",
          "Some seats are no longer available.",
          {
            seatIds: unavailableSeats
              .filter((seat) => !seat.available)
              .map((seat) => seat.id),
          },
        );
      }
      throw error;
    }
  } finally {
    client.release();
  }
}

async function findScreeningForBooking(screeningId, theatreId = null) {
  const screening = await findPublishedScreening(screeningId, theatreId);
  if (!screening) {
    throw new BookingsServiceError(
      404,
      "SCREENING_NOT_FOUND",
      "The requested screening was not found.",
    );
  }
  return screening;
}

export async function createBooking(body, user) {
  const userId = user?.role === "customer" ? user.id : null;
  const booking = validateBookingBody(body, { isCustomer: userId !== null });
  const screening = await findScreeningForBooking(booking.screeningId);
  return createBookingRecord({ ...booking, screening, userId });
}

export async function createCashierSale(body, user) {
  const booking = validateBookingBody(body, {
    isCustomer: false,
    cashierSale: true,
  });
  const screening = await findScreeningForBooking(
    booking.screeningId,
    user.theatreId,
  );
  return createBookingRecord({
    ...booking,
    screening,
    userId: null,
    cashierId: user.id,
  });
}

function customerId(user) {
  return user?.role === "customer" ? user.id : null;
}

export async function getBooking(reference, email, user) {
  const rows = await findBookingByReferenceAndAccess(
    reference,
    email,
    customerId(user),
  );
  if (rows.length === 0) {
    throw new BookingsServiceError(
      404,
      "BOOKING_NOT_FOUND",
      "The requested booking was not found.",
    );
  }
  return toBookingResponse(rows[0], rows, true);
}

export async function payBooking(reference, body, user) {
  const ownerId = customerId(user);
  const { email } = validatePaymentBody(body, ownerId !== null);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const booking = await lockBookingForPayment(
      client,
      reference,
      email,
      ownerId,
    );
    if (!booking) {
      throw new BookingsServiceError(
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

    if (
      booking.status === "reserved" &&
      booking.reservation_expired
    ) {
      throw new BookingsServiceError(
        409,
        "RESERVATION_EXPIRED",
        "The reservation payment deadline has passed.",
      );
    }

    if (
      (booking.status !== "held" && booking.status !== "reserved") ||
      (booking.status === "held" && booking.hold_expired)
    ) {
      throw new BookingsServiceError(
        409,
        "HOLD_EXPIRED",
        "The booking hold has expired.",
      );
    }

    if (await isScreeningSalesClosed(client, booking.screening_id)) {
      throw new BookingsServiceError(
        409,
        "SALES_CLOSED",
        "Sales for this screening have closed.",
      );
    }

    await client.query(
      "UPDATE bookings SET status = 'paid' WHERE id = $1",
      [booking.id],
    );
    await client.query(
      `INSERT INTO payments (booking_id, method, amount, paid_at)
       VALUES ($1, 'online', $2, now())`,
      [booking.id, booking.total_price],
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

export async function reserveBooking(reference, userId) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    try {
      await lockCustomer(client, userId);
      const booking = await lockBookingForReservation(client, reference);
      if (!booking || booking.user_id !== userId) {
        throw new BookingsServiceError(
          404,
          "BOOKING_NOT_FOUND",
          "The requested booking was not found.",
        );
      }

      if (booking.status === "reserved") {
        if (booking.reservation_expired) {
          throw new BookingsServiceError(
            409,
            "RESERVATION_EXPIRED",
            "The reservation payment deadline has passed.",
          );
        }
        const rows = await findBookingResponseById(client, booking.id);
        await client.query("COMMIT");
        return toBookingResponse(rows[0], rows, true);
      }

      if (booking.status === "paid") {
        throw new BookingsServiceError(
          409,
          "BOOKING_ALREADY_PAID",
          "The booking has already been paid.",
        );
      }

      if (booking.status !== "held" || booking.hold_expired) {
        throw new BookingsServiceError(
          409,
          "HOLD_EXPIRED",
          "The booking hold has expired.",
        );
      }

      if (booking.sales_closed) {
        throw new BookingsServiceError(
          409,
          "SALES_CLOSED",
          "Sales for this screening have closed.",
        );
      }

      if (booking.reservation_closed) {
        throw new BookingsServiceError(
          409,
          "RESERVATION_CLOSED",
          "Reservations close 2 hours before the screening. Pay now instead.",
        );
      }

      const { alreadyReserved, requested } =
        await countReservedTicketsForScreening(
          client,
          userId,
          booking.screening_id,
          booking.id,
        );
      if (alreadyReserved + requested > MAX_RESERVED_TICKETS_PER_SCREENING) {
        throw new BookingsServiceError(
          409,
          "RESERVATION_LIMIT",
          "You can reserve at most 6 seats per screening. Pay now or call the theatre to reserve more.",
          {
            limit: MAX_RESERVED_TICKETS_PER_SCREENING,
            alreadyReserved,
            requested,
          },
        );
      }

      await updateBookingReservation(client, booking.id);
      const rows = await findBookingResponseById(client, booking.id);
      await client.query("COMMIT");
      return toBookingResponse(rows[0], rows, true);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  } finally {
    client.release();
  }
}

export async function cancelBooking(reference, userId) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const booking = await lockBookingForCancellation(
      client,
      reference,
      userId,
    );
    if (!booking) {
      throw new BookingsServiceError(
        404,
        "BOOKING_NOT_FOUND",
        "The requested booking was not found.",
      );
    }

    if (booking.status === "cancelled") {
      const rows = await findBookingResponseById(client, booking.id);
      await client.query("COMMIT");
      return toBookingResponse(rows[0], rows, true);
    }

    if (booking.response_status === "expired" || booking.status === "paid") {
      const status = booking.response_status;
      throw new BookingsServiceError(
        409,
        "BOOKING_NOT_CANCELLABLE",
        "The booking cannot be cancelled.",
        { status },
      );
    }

    await client.query(
      "UPDATE bookings SET status = 'cancelled' WHERE id = $1",
      [booking.id],
    );
    await deleteTicketsForBookings(client, [booking.id]);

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

export async function getMyBookings(userId) {
  const rows = await findBookingsForCustomer(userId);
  const bookingsById = new Map();
  for (const row of rows) {
    let booking = bookingsById.get(row.id);
    if (!booking) {
      booking = {
        upcoming: row.is_upcoming,
        item: {
          reference: row.reference,
          status: row.response_status,
          paymentDeadline: row.payment_deadline
            ? new Date(row.payment_deadline).toISOString()
            : null,
          paidAt: row.paid_at ? new Date(row.paid_at).toISOString() : null,
          totalPrice: Number(row.total_price),
          screening: {
            id: row.screening_id,
            startsAt: new Date(row.starts_at).toISOString(),
            movie: {
              id: row.movie_id,
              title: row.movie_title,
              posterUrl: row.poster_url,
            },
            theatre: { name: row.theatre_name, city: row.theatre_city },
            hall: { name: row.hall_name },
          },
        },
        tickets: [],
      };
      bookingsById.set(row.id, booking);
    }
    if (row.seat_id !== null || row.is_wheelchair) booking.tickets.push(row);
  }

  const result = { upcoming: [], past: [] };
  for (const booking of bookingsById.values()) {
    Object.assign(booking.item, toBookingTicketResponse(booking.tickets));
    result[booking.upcoming ? "upcoming" : "past"].push(booking.item);
  }
  return result;
}

export async function getMyLoyalty(userId) {
  const ticketsCounted = await countCustomerTickets(userId);
  return {
    ticketsCounted,
    ticketsUntilDiscount: 10 - (ticketsCounted % 10),
  };
}
