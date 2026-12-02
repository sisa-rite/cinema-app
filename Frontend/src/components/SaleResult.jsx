import { useEffect, useRef } from "react";
import { formatDayLabel, formatPrice, formatTime } from "../utils/format.js";
import SeatChips from "./SeatChips.jsx";

const GOLD_BUTTON_CLASSES =
  "rounded-full bg-rio-gold px-8 py-2 text-lg font-semibold text-rio-black transition-colors hover:bg-rio-gold-light";
const SECONDARY_BUTTON_CLASSES =
  "rounded-full border border-rio-gold/60 px-8 py-2 text-lg font-semibold text-rio-gold transition-colors hover:border-rio-gold hover:bg-rio-gold/10";

function countTickets(seats, ticketType) {
  return seats.filter((seat) => seat.ticketType === ticketType).length;
}

// FR-029: the finished sale; the reference is what the customer shows at the door.
function SaleResult({ sale, screening, onNewSale, onBack }) {
  const headingRef = useRef(null);
  const adult = countTickets(sale.seats, "adult");
  const child = countTickets(sale.seats, "child");
  const ticketTypes = [
    adult > 0 && `${adult} × Adult`,
    child > 0 && `${child} × Child`,
    sale.wheelchairSpaces > 0 && `${sale.wheelchairSpaces} × Wheelchair space`,
  ].filter(Boolean);

  // The "Sell" button is gone, so focus moves to the heading.
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <section
      aria-labelledby="sale-result-title"
      data-testid="sale-result"
      className="mx-auto max-w-2xl space-y-6 rounded-2xl border border-rio-gold/40 bg-rio-surface p-6 sm:p-8"
    >
      <h2
        id="sale-result-title"
        ref={headingRef}
        tabIndex={-1}
        className="font-display text-2xl font-bold text-rio-gold focus:outline-none"
      >
        Sale completed
      </h2>
      <div>
        <p className="text-sm font-semibold uppercase tracking-wide text-white/70">Booking reference</p>
        <p
          data-testid="sale-reference"
          className="font-display text-5xl font-bold tracking-wider text-rio-gold-light sm:text-6xl"
        >
          {sale.reference}
        </p>
      </div>
      <div className="space-y-1 text-white/85">
        <p className="font-semibold text-white">{screening.movie.title}</p>
        <p>
          <time dateTime={screening.startsAt}>
            {formatDayLabel(screening.startsAt)} · {formatTime(screening.startsAt)}
          </time>{" "}
          · {screening.hallName}
        </p>
        {sale.email && <p>E-mail: {sale.email}</p>}
      </div>
      <SeatChips seats={sale.seats} wheelchairSpaces={sale.wheelchairSpaces} label="Seats" />
      <div className="flex flex-wrap items-baseline justify-between gap-4 border-t border-rio-gold/20 pt-4">
        <p data-testid="sale-ticket-types" className="text-white/85">
          {ticketTypes.join(" · ")}
        </p>
        <p className="text-2xl font-semibold text-rio-gold-light">
          <span className="sr-only">Total: </span>
          <span data-testid="sale-total">{formatPrice(sale.totalPrice)}</span>
        </p>
      </div>
      <div className="flex flex-col gap-3 sm:flex-row">
        <button type="button" onClick={onNewSale} className={GOLD_BUTTON_CLASSES}>
          New sale
        </button>
        <button type="button" onClick={onBack} className={SECONDARY_BUTTON_CLASSES}>
          Back to screenings
        </button>
      </div>
    </section>
  );
}

export default SaleResult;
