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

// Gaps: runs of seats that were available before the selection, next to each other in one
// row. Found by position (same posY, posX + 1): seat numbers are snake-ordered and skip 13.
function findGaps(seats) {
  const free = seats
    .filter((seat) => seat.state === "available")
    .sort((a, b) => a.posY - b.posY || a.posX - b.posX);
  const gaps = [];
  let previous = null;
  for (const seat of free) {
    if (previous?.posY === seat.posY && previous.posX === seat.posX - 1) gaps.at(-1).push(seat);
    else gaps.push([seat]);
    previous = seat;
  }
  return gaps;
}

// The single empty seats the selection leaves that the customer could have avoided by
// sitting at one end of the gap. A gap with exactly one seat left over always leaves one,
// so it never warns. Each gap is judged on its own.
//
// Examples (one row, x = occupied, numbers = posX of free seats):
//   x 2 3 4 5 x, 3 tickets         → []      (one seat left over, unavoidable)
//   x 2 3 4 5 x, select 3 and 4    → [2, 5]
//   x 2 3 4 x,   select 3          → [2, 4]
//   x 2 3 4 x,   2 tickets         → []      (one seat left over, unavoidable)
//   x 2 x,       select 2          → []      (fills the gap)
//   x x x 4 5 6 7 x x x, select 5  → [4]     (6 and 7 stay together)
//   … x 8 9 10 (row end), select 9 → [8, 10]
//   x 2 x 4 5 6 x …, select 4      → []      (2 was already lonely, in another gap)
export function findNewLonelySeats(seats, selectedIds) {
  const selected = new Set(selectedIds);

  return findGaps(seats).flatMap((gap) => {
    const isSelected = (index) => selected.has(gap[index].id);
    const selectedCount = gap.filter((_, index) => isSelected(index)).length;
    if (selectedCount === 0 || gap.length - selectedCount === 1) return [];

    // Both sides closed: the gap's own end or a selected seat.
    return gap.filter(
      (_, index) =>
        !isSelected(index) &&
        (index === 0 || isSelected(index - 1)) &&
        (index === gap.length - 1 || isSelected(index + 1)),
    );
  });
}
