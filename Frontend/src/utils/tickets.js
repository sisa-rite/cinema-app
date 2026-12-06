// Keeps the adult/child split in step with the selected seats: a new seat becomes an
// adult ticket, a removed seat takes an adult ticket first, then a child ticket.
export function fitTicketTypes(types, seatCount) {
  let { adult, child } = types;
  if (seatCount > types.seatCount) adult += seatCount - types.seatCount;

  const excess = adult + child - seatCount;
  if (excess > 0) {
    const fromAdult = Math.min(adult, excess);
    adult -= fromAdult;
    child -= excess - fromAdult;
  }
  return { adult, child, seatCount };
}

// Loyalty discounts (every 10th ticket −50 %) the order gets, as the backend counts them:
// every position divisible by 10 is one, but only adult tickets and wheelchair spaces
// can take it. `ticketsUntilDiscount` is from GET /api/me/loyalty (1–10).
export function loyaltyDiscounts(ticketsUntilDiscount, types, wheelchairSpaces) {
  const ticketCount = types.adult + types.child + wheelchairSpaces;
  const positions = Math.floor((10 - ticketsUntilDiscount + ticketCount) / 10);
  return { positions, applied: Math.min(positions, types.adult + wheelchairSpaces) };
}

// Wheelchair spaces cost an adult ticket (BR-014); a discounted ticket costs the child
// price, as on the backend. Cents avoid 0.1 + 0.2 style drift.
export function ticketsTotal(prices, types, wheelchairSpaces, discounts = 0) {
  const cents = (price) => Math.round(price * 100);
  return (
    ((types.adult + wheelchairSpaces - discounts) * cents(prices.adult) +
      (types.child + discounts) * cents(prices.child)) /
    100
  );
}
