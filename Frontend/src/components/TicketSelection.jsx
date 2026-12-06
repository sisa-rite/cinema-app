import { formatPrice } from "../utils/format.js";
import { seatLabel } from "../utils/seats.js";
import { ticketsTotal } from "../utils/tickets.js";
import TicketCounter from "./TicketCounter.jsx";

// A whole hall would fill the summary, so only the first seats are listed.
const MAX_LISTED_SEATS = 18;
const CHIP_CLASSES =
  "rounded-full border border-rio-gold/50 px-3 py-1 text-xs font-semibold text-rio-gold-light";

// Selected seats, the adult/child split, wheelchair spaces and the total; shared by the
// customer's SelectionSummary and the cashier sale. A fragment, so it takes the parent's spacing.
function TicketSelection({
  titleId,
  title,
  seats,
  prices,
  childMaxAge,
  ticketTypes,
  onTicketTypesChange,
  wheelchairSpaces,
  wheelchairAvailable,
  onWheelchairSpacesChange,
  disabled = false,
  seatError = null,
  loyaltyDiscounts = 0,
  seatNotice = null,
}) {
  const ticketCount = seats.length + wheelchairSpaces;
  const unassignedSeats = seats.length - ticketTypes.adult - ticketTypes.child;
  const listedSeats = seats.slice(0, MAX_LISTED_SEATS);
  const hiddenSeats = seats.length - listedSeats.length;

  return (
    <>
      <div className="flex items-baseline justify-between gap-4">
        <h2 id={titleId} className="font-display text-lg font-bold text-rio-gold">
          {title} ({ticketCount})
        </h2>
        <p className="text-right">
          <span className="sr-only">Total: </span>
          <span data-testid="selection-total" className="text-lg font-semibold text-rio-gold-light">
            {formatPrice(ticketsTotal(prices, ticketTypes, wheelchairSpaces, loyaltyDiscounts))}
          </span>
        </p>
      </div>

      {seats.length === 0 ? (
        <p className="text-sm text-white/70">No seats selected yet.</p>
      ) : (
        <ul className="flex max-h-16 flex-wrap gap-2 overflow-y-auto lg:max-h-none">
          {listedSeats.map((seat) => (
            <li key={seat.id} className={CHIP_CLASSES}>
              {seatLabel(seat)}
            </li>
          ))}
          {hiddenSeats > 0 && (
            <li data-testid="more-seats" className={CHIP_CLASSES}>
              <span aria-hidden="true">…</span>
              <span className="sr-only">
                and {hiddenSeats} more {hiddenSeats === 1 ? "seat" : "seats"}
              </span>
            </li>
          )}
        </ul>
      )}
      {seatError && <p className="text-sm text-red-300">{seatError}</p>}
      {seatNotice}

      <div className="space-y-3 border-t border-rio-gold/20 pt-3">
        <TicketCounter
          id="adult-tickets"
          label="Adult ticket"
          description={formatPrice(prices.adult)}
          value={ticketTypes.adult}
          onChange={(adult) => onTicketTypesChange(adult, ticketTypes.child)}
          canDecrement={!disabled && ticketTypes.adult > 0}
          canIncrement={!disabled && unassignedSeats > 0}
        />
        <TicketCounter
          id="child-tickets"
          label="Child ticket"
          description={`Up to ${childMaxAge} years · ${formatPrice(prices.child)}`}
          value={ticketTypes.child}
          onChange={(child) => onTicketTypesChange(ticketTypes.adult, child)}
          canDecrement={!disabled && ticketTypes.child > 0}
          canIncrement={!disabled && unassignedSeats > 0}
        />
        {unassignedSeats > 0 && (
          <p role="status" className="text-xs text-rio-gold-light">
            Choose a ticket type for {unassignedSeats} more{" "}
            {unassignedSeats === 1 ? "seat" : "seats"}.
          </p>
        )}
      </div>

      <div className="space-y-2 border-t border-rio-gold/20 pt-3">
        <TicketCounter
          id="wheelchair-spaces"
          label="Wheelchair space"
          description={`In front of row 1, no seat needed · ${formatPrice(prices.adult)}`}
          value={wheelchairSpaces}
          onChange={onWheelchairSpacesChange}
          canDecrement={!disabled && wheelchairSpaces > 0}
          canIncrement={!disabled && wheelchairSpaces < wheelchairAvailable}
        />
        {wheelchairAvailable === 0 && (
          <p className="text-xs text-white/60">No wheelchair spaces are left for this screening.</p>
        )}
      </div>
    </>
  );
}

export default TicketSelection;
