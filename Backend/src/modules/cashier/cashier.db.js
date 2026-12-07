import pool from "../../db.js";

export async function findCashierScreenings({ theatreId, date }) {
  const { rows } = await pool.query(
    `SELECT screening.id, screening.starts_at, theatre.name AS theatre_name,
            hall.name AS hall_name, screening.base_price,
            screening.is_premiere, screening.private_for,
            movie.id AS movie_id,
            movie.title AS movie_title, movie.age_rating,
            hall.id AS hall_id
     FROM screenings AS screening
     JOIN movies AS movie ON movie.id = screening.movie_id
     JOIN halls AS hall ON hall.id = screening.hall_id
     JOIN theatres AS theatre ON theatre.id = hall.theatre_id
     WHERE hall.theatre_id = $1
       AND (
         (screening.published = true AND movie.published = true)
         OR screening.private_for IS NOT NULL
       )
       AND screening.starts_at > now()
       AND screening.starts_at >= (
         $2::date::timestamp AT TIME ZONE 'Europe/Helsinki'
       )
       AND screening.starts_at < (
         ($2::date + 1)::timestamp AT TIME ZONE 'Europe/Helsinki'
       )
     ORDER BY screening.starts_at`,
    [theatreId, date],
  );
  return rows;
}

export async function findCashierBookings({ theatreId, reference, email }) {
  const { rows } = await pool.query(
    `WITH matching AS (
       SELECT booking.id, screening.starts_at, booking.reference
       FROM bookings AS booking
       JOIN screenings AS screening ON screening.id = booking.screening_id
       JOIN halls AS hall ON hall.id = screening.hall_id
       LEFT JOIN users AS account ON account.id = booking.user_id
       WHERE hall.theatre_id = $1
         AND screening.starts_at > now()
         AND (
           (booking.status = 'reserved' AND booking.payment_deadline > now())
           OR booking.status = 'paid'
           OR (booking.status = 'held' AND booking.hold_expires_at > now())
         )
         AND ($2::text IS NULL OR booking.reference = $2)
         AND (
           $3::text IS NULL
           OR LOWER(booking.guest_email) = LOWER($3)
           OR LOWER(account.email) = LOWER($3)
         )
       ORDER BY screening.starts_at, booking.reference
       LIMIT 20
     )
     SELECT booking.id, booking.reference, booking.status,
            booking.screening_id, booking.guest_email, booking.user_id,
            account.email AS user_email,
            COALESCE(account.email, booking.guest_email) AS response_email,
            account.name AS customer_name,
            booking.hold_expires_at, booking.payment_deadline,
            booking.total_price, payment.paid_at,
            ticket.seat_id, ticket.is_wheelchair, ticket.ticket_type,
            ticket.price AS ticket_price,
            ticket.discount_note AS ticket_discount_note,
            seat.row_number, seat.seat_number,
            screening.id AS response_screening_id,
            screening.starts_at AS response_starts_at,
            movie.id AS movie_id, movie.title AS movie_title,
            hall.name AS hall_name
     FROM matching
     JOIN bookings AS booking ON booking.id = matching.id
     JOIN screenings AS screening ON screening.id = booking.screening_id
     JOIN halls AS hall ON hall.id = screening.hall_id
     JOIN movies AS movie ON movie.id = screening.movie_id
     LEFT JOIN users AS account ON account.id = booking.user_id
     LEFT JOIN tickets AS ticket ON ticket.booking_id = booking.id
     LEFT JOIN seats AS seat ON seat.id = ticket.seat_id
     LEFT JOIN payments AS payment ON payment.booking_id = booking.id
     ORDER BY matching.starts_at, matching.reference,
              seat.row_number NULLS LAST, seat.seat_number NULLS LAST`,
    [theatreId, reference ?? null, email ?? null],
  );
  return rows;
}

export async function lockCashierBookingForPayment(
  client,
  reference,
  theatreId,
) {
  const { rows } = await client.query(
    `SELECT booking.id, booking.status, booking.screening_id,
            booking.total_price,
            booking.payment_deadline <= now() AS reservation_expired
     FROM bookings AS booking
     JOIN screenings AS screening ON screening.id = booking.screening_id
     JOIN halls AS hall ON hall.id = screening.hall_id
     WHERE booking.reference = $1
       AND hall.theatre_id = $2
     FOR UPDATE OF booking`,
    [reference, theatreId],
  );
  return rows[0] ?? null;
}
