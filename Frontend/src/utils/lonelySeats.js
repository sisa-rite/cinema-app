// FR-011 / BR-014: a single empty seat between occupied seats only triggers a warning,
// the booking is never blocked.
const OCCUPIED_STATES = new Set(["sold", "held"]);
const UNBOOKABLE_STATES = new Set(["owner", "blocked"]);

// Occupancy before the customer's own selection: sold or held ÷ bookable seats.
export function isHallMoreThanHalfFull(seats) {
  const bookable = seats.filter((seat) => !UNBOOKABLE_STATES.has(seat.state));
  const occupied = bookable.filter((seat) => OCCUPIED_STATES.has(seat.state));
  return bookable.length > 0 && occupied.length / bookable.length > 0.5;
}

// Seats that are lonely with the selection but were not without it. Neighbours are found by
// position (same posY, posX ± 1): seat numbers are snake-ordered and skip 13.
// A side is closed by a seat that is not available, a selected seat or the end of the row.
//
// Examples (one row, x = occupied, numbers = posX of free seats):
//   x x x 4 5 6 x x x x, select 5      → [4, 6]  (both left alone)
//   x x x 4 5 6 x x x x, select 4 or 6 → []      (the other two stay together)
//   x x x 4 x x …,       select 4      → []      (fills an existing gap)
//   … x x 9 10 (row end), select 9     → [10]    (alone at the row end)
//   x 2 x 4 5 6 x …,     select 4      → []      (2 was already lonely)
export function findNewLonelySeats(seats, selectedIds) {
  const byPosition = new Map(seats.map((seat) => [`${seat.posY}:${seat.posX}`, seat]));
  const selected = new Set(selectedIds);

  const isLonely = (seat, closes) => {
    const isClosed = (posX) => {
      const neighbour = byPosition.get(`${seat.posY}:${posX}`);
      return !neighbour || neighbour.state !== "available" || closes(neighbour);
    };
    return isClosed(seat.posX - 1) && isClosed(seat.posX + 1);
  };

  return seats.filter(
    (seat) =>
      seat.state === "available" &&
      !selected.has(seat.id) &&
      isLonely(seat, (neighbour) => selected.has(neighbour.id)) &&
      !isLonely(seat, () => false),
  );
}
