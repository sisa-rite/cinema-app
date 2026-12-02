import pool from "../../db.js";

export async function listHalls() {
  const { rows } = await pool.query(
    `SELECT hall.id, hall.name,
            COUNT(seat.id) FILTER (
              WHERE seat.type IN ('normal', 'owner')
            )::integer AS seats,
            theatre.id AS theatre_id, theatre.name AS theatre_name,
            LOWER(theatre.city) AS theatre_city
     FROM halls AS hall
     JOIN theatres AS theatre ON theatre.id = hall.theatre_id
     LEFT JOIN seats AS seat ON seat.hall_id = hall.id
     GROUP BY hall.id, theatre.id
     ORDER BY theatre.name, hall.name`,
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    seats: row.seats,
    theatre: {
      id: row.theatre_id,
      name: row.theatre_name,
      city: row.theatre_city,
    },
  }));
}

export async function findAdminHallSeats(id, client = pool) {
  const { rows } = await client.query(
    `SELECT hall.id AS hall_id, hall.name AS hall_name,
            theatre.id AS theatre_id, theatre.name AS theatre_name,
            LOWER(theatre.city) AS theatre_city,
            seat.id AS seat_id, seat.row_number, seat.seat_number,
            seat.pos_x, seat.pos_y, seat.type AS seat_type
     FROM halls AS hall
     JOIN theatres AS theatre ON theatre.id = hall.theatre_id
     LEFT JOIN seats AS seat ON seat.hall_id = hall.id
     WHERE hall.id = $1
     ORDER BY seat.pos_y, seat.pos_x`,
    [id],
  );
  if (rows.length === 0) return null;
  return {
    hall: {
      id: rows[0].hall_id,
      name: rows[0].hall_name,
      theatre: {
        id: rows[0].theatre_id,
        name: rows[0].theatre_name,
        city: rows[0].theatre_city,
      },
    },
    seats: rows
      .filter((row) => row.seat_id !== null)
      .map((row) => ({
        id: row.seat_id,
        rowNumber: row.row_number,
        seatNumber: row.seat_number,
        posX: row.pos_x,
        posY: row.pos_y,
        type: row.seat_type,
      })),
  };
}

export async function lockHallSeats(client, hallId) {
  const { rows } = await client.query(
    `SELECT id, type
     FROM seats
     WHERE hall_id = $1
     ORDER BY id
     FOR UPDATE`,
    [hallId],
  );
  return rows;
}

export async function findHallScreeningIds(client, hallId) {
  const { rows } = await client.query(
    "SELECT id FROM screenings WHERE hall_id = $1 ORDER BY id",
    [hallId],
  );
  return rows.map(({ id }) => id);
}

export async function findSeatsWithActiveFutureTickets(
  client,
  screeningIds,
  seatIds,
) {
  if (screeningIds.length === 0 || seatIds.length === 0) return [];
  const { rows } = await client.query(
    `SELECT DISTINCT ticket.seat_id
     FROM tickets AS ticket
     JOIN bookings AS booking
       ON booking.id = ticket.booking_id
      AND booking.screening_id = ticket.screening_id
     JOIN screenings AS screening ON screening.id = ticket.screening_id
     WHERE screening.id = ANY($1::integer[])
       AND ticket.seat_id = ANY($2::integer[])
       AND screening.starts_at > NOW()
       AND (
         booking.status = 'paid'
         OR (booking.status = 'held' AND booking.hold_expires_at > NOW())
         OR (
           booking.status = 'reserved'
           AND booking.payment_deadline > NOW()
         )
       )
     ORDER BY ticket.seat_id`,
    [screeningIds, seatIds],
  );
  return rows.map(({ seat_id: seatId }) => seatId);
}

export async function replaceHallBlockedSeats(client, hallId, seatIds) {
  await client.query(
    `UPDATE seats
     SET type = CASE
       WHEN id = ANY($2::integer[]) THEN 'blocked'::seat_type
       WHEN type = 'blocked' THEN 'normal'::seat_type
       ELSE type
     END
     WHERE hall_id = $1`,
    [hallId, seatIds],
  );
}
