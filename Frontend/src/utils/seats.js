export const bySeatPosition = (a, b) => a.rowNumber - b.rowNumber || a.seatNumber - b.seatNumber;
export const seatLabel = (seat) => `Row ${seat.rowNumber} · Seat ${seat.seatNumber}`;

// Labels of the given seat ids, in seat order, e.g. ["Row 5 · Seat 6"].
export function seatLabels(seats, seatIds) {
  const ids = new Set(seatIds);
  return seats.filter((seat) => ids.has(seat.id)).sort(bySeatPosition).map(seatLabel);
}
