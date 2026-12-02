import pool from "../../db.js";

const CASHIER_SELECT = `SELECT users.id, users.name, users.email,
       users.theatre_id, theatres.name AS theatre_name, users.active
FROM users
JOIN theatres ON theatres.id = users.theatre_id
WHERE users.role = 'cashier'`;

export async function listAdminCashiers() {
  const { rows } = await pool.query(
    `${CASHIER_SELECT} ORDER BY theatres.name, users.name, users.id`,
  );
  return rows;
}

export async function findAdminCashier(id) {
  const { rows } = await pool.query(
    `${CASHIER_SELECT} AND users.id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

export async function findTheatre(id) {
  const { rows } = await pool.query("SELECT id FROM theatres WHERE id = $1", [
    id,
  ]);
  return rows[0] ?? null;
}

export async function insertAdminCashier({
  name,
  email,
  passwordHash,
  theatreId,
}) {
  const { rows } = await pool.query(
    `INSERT INTO users (name, email, password_hash, role, theatre_id)
     VALUES ($1, $2, $3, 'cashier', $4)
     RETURNING id`,
    [name, email, passwordHash, theatreId],
  );
  return rows[0].id;
}

export async function updateAdminCashier(id, fields) {
  const columnNames = {
    name: "name",
    passwordHash: "password_hash",
    theatreId: "theatre_id",
    active: "active",
  };
  const entries = Object.entries(fields);
  const assignments = entries.map(
    ([field], index) => `${columnNames[field]} = $${index + 2}`,
  );
  const values = entries.map(([, value]) => value);
  const { rowCount } = await pool.query(
    `UPDATE users
     SET ${assignments.join(", ")}
     WHERE id = $1 AND role = 'cashier'`,
    [id, ...values],
  );
  return rowCount > 0;
}
