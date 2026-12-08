import pool from "../../db.js";

export async function findTheatre(id) {
  const { rows } = await pool.query(
    `SELECT id
     FROM theatres
     WHERE id = $1 AND LOWER(city) IN ('oulu', 'tampere')`,
    [id],
  );
  return rows[0] ?? null;
}

export async function findEligibleScreening(id, theatreId) {
  const { rows } = await pool.query(
    `SELECT screening.id
     FROM screenings AS screening
     JOIN movies AS movie ON movie.id = screening.movie_id
     JOIN halls AS hall ON hall.id = screening.hall_id
     WHERE screening.id = $1
       AND hall.theatre_id = $2
       AND screening.published = true
       AND screening.private_for IS NULL
       AND movie.published = true
       AND screening.starts_at > now()`,
    [id, theatreId],
  );
  return rows[0] ?? null;
}

export async function insertCompanyRequest(values) {
  const { rows } = await pool.query(
    `INSERT INTO company_requests
       (theatre_id, name, email, phone, purpose, screening_id, wish)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id, status, created_at`,
    [
      values.theatreId,
      values.name,
      values.email,
      values.phone,
      values.purpose,
      values.screeningId,
      values.wish,
    ],
  );
  return rows[0];
}

const REQUEST_SELECT = `SELECT company_request.id, company_request.status,
       company_request.created_at, company_request.handled_at,
       company_request.name, company_request.email, company_request.phone,
       company_request.purpose, company_request.wish,
       theatre.id AS theatre_id, theatre.name AS theatre_name,
       LOWER(theatre.city) AS theatre_city,
       screening.id AS screening_id, screening.starts_at,
       hall.id AS hall_id, hall.name AS hall_name,
       movie.id AS movie_id, movie.title AS movie_title
FROM company_requests AS company_request
JOIN theatres AS theatre ON theatre.id = company_request.theatre_id
LEFT JOIN screenings AS screening
  ON screening.id = company_request.screening_id
LEFT JOIN halls AS hall ON hall.id = screening.hall_id
LEFT JOIN movies AS movie ON movie.id = screening.movie_id`;

export async function listCompanyRequests() {
  const { rows } = await pool.query(
    `${REQUEST_SELECT}
     ORDER BY CASE WHEN company_request.status = 'new' THEN 0 ELSE 1 END,
              company_request.created_at DESC, company_request.id DESC`,
  );
  return rows;
}

export async function findCompanyRequest(id) {
  const { rows } = await pool.query(
    `${REQUEST_SELECT}
     WHERE company_request.id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

export async function updateCompanyRequestStatus(id, status, adminId) {
  const { rows } = await pool.query(
    `UPDATE company_requests
     SET status = $2::varchar,
         handled_at = CASE
           WHEN $2::varchar = 'handled' THEN now()
           ELSE NULL
         END,
         handled_by = CASE
           WHEN $2::varchar = 'handled' THEN $3::integer
           ELSE NULL
         END
     WHERE id = $1
     RETURNING id`,
    [id, status, adminId],
  );
  return rows[0] ?? null;
}
