import pool from "../../db.js";
import {
  deleteTicketsForBookings,
  expireExpiredScreeningBookings,
} from "../bookings/bookings.db.js";
import {
  findAdminHallSeats,
  findHallScreeningIds,
  findSeatsWithActiveFutureTickets,
  lockHallSeats,
  replaceHallBlockedSeats,
} from "./adminHalls.db.js";

export class AdminHallsServiceError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    if (details) this.details = details;
  }
}

function validationError(fields) {
  return new AdminHallsServiceError(
    400,
    "VALIDATION_ERROR",
    "Request validation failed.",
    { fields },
  );
}

function serviceError(status, code, message, details) {
  return new AdminHallsServiceError(status, code, message, details);
}

function parsePathId(value) {
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) {
    throw serviceError(400, "INVALID_ID", "Hall id must be a positive integer.");
  }
  const id = Number(value);
  if (!Number.isSafeInteger(id)) {
    throw serviceError(400, "INVALID_ID", "Hall id must be a positive integer.");
  }
  return id;
}

function validateSeatIds(body) {
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    !Array.isArray(body.seatIds) ||
    !body.seatIds.every(
      (id) => Number.isSafeInteger(id) && id > 0,
    ) ||
    new Set(body.seatIds).size !== body.seatIds.length
  ) {
    throw validationError({
      seatIds: "Must be an array of unique positive integers",
    });
  }
  return body.seatIds;
}

async function inTransaction(action) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    try {
      const result = await action(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  } finally {
    client.release();
  }
}

export async function getHallSeats(pathId) {
  const id = parsePathId(pathId);
  const result = await findAdminHallSeats(id);
  if (!result) {
    throw serviceError(404, "HALL_NOT_FOUND", "The requested hall was not found.");
  }
  return result;
}

export async function setHallBlockedSeats(pathId, body) {
  const id = parsePathId(pathId);
  const seatIds = validateSeatIds(body);

  return inTransaction(async (client) => {
    const hall = await findAdminHallSeats(id, client);
    if (!hall) {
      throw serviceError(
        404,
        "HALL_NOT_FOUND",
        "The requested hall was not found.",
      );
    }

    const lockedSeats = await lockHallSeats(client, id);
    const seatsById = new Map(lockedSeats.map((seat) => [seat.id, seat]));
    if (
      seatIds.some(
        (seatId) =>
          !seatsById.has(seatId) || seatsById.get(seatId).type === "owner",
      )
    ) {
      throw validationError({
        seatIds: "Every seat must belong to this hall and must not be the owner seat",
      });
    }

    const screeningIds = await findHallScreeningIds(client, id);
    for (const screeningId of screeningIds) {
      const expiredBookingIds = await expireExpiredScreeningBookings(
        client,
        screeningId,
      );
      if (expiredBookingIds.length > 0) {
        await deleteTicketsForBookings(client, expiredBookingIds);
      }
    }

    const newlyBlockedSeatIds = seatIds.filter(
      (seatId) => seatsById.get(seatId).type !== "blocked",
    );
    const occupiedSeatIds = await findSeatsWithActiveFutureTickets(
      client,
      screeningIds,
      newlyBlockedSeatIds,
    );
    if (occupiedSeatIds.length > 0) {
      throw serviceError(
        409,
        "SEATS_HAVE_TICKETS",
        "Some seats have active tickets for upcoming screenings.",
        { seatIds: occupiedSeatIds },
      );
    }

    await replaceHallBlockedSeats(client, id, seatIds);
    return findAdminHallSeats(id, client);
  });
}
