import { useEffect, useRef } from "react";
import SeatChips from "./SeatChips.jsx";
import { formatDateTime, formatDayLabel, formatPrice, formatTime } from "../utils/format.js";
import { formatDeadline } from "../utils/reservations.js";

const MARK_PAID_BUTTON_CLASSES =
  "w-full rounded-full bg-rio-gold px-8 py-2 text-lg font-semibold text-rio-black transition-colors hover:bg-rio-gold-light disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto";
const STATUS_BADGES = {
  reserved: { label: "Reserved", classes: "border-rio-gold text-rio-gold-light" },
  paid: { label: "Paid", classes: "border-emerald-300 text-emerald-300" },
  held: { label: "Hold", classes: "border-white/40 text-white/75" },
};

function StatusBadge({ status }) {
  const badge = STATUS_BADGES[status];
  if (!badge) return null;
  return (
    <span
      data-testid="booking-status"
      className={`shrink-0 rounded-full border px-3 py-0.5 text-sm font-semibold ${badge.classes}`}
    >
      {badge.label}
    </span>
  );
}

function CashierBookingCard({ booking, marking, paidMessage, onMarkPaid }) {
  const { reference, status, screening } = booking;
  const titleId = `cashier-booking-${reference}-title`;
  const messageRef = useRef(null);

  // The button disappears after marking, so focus moves to the message.
  useEffect(() => {
    if (paidMessage) messageRef.current.focus();
  }, [paidMessage]);

  return (
    <article
      data-testid="cashier-booking-card"
      aria-labelledby={titleId}
      className="grid gap-4 rounded-2xl border border-rio-gold/30 bg-rio-surface p-4 sm:p-6 md:grid-cols-[minmax(0,1fr)_16rem] md:gap-8"
    >
      <div className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2
            id={titleId}
            data-testid="booking-reference"
            className="font-mono text-2xl font-bold tracking-widest text-rio-gold sm:text-3xl"
          >
            {reference}
          </h2>
          <StatusBadge status={status} />
        </div>
        <p className="break-words text-white/85">
          <span className="font-semibold">{booking.customerName ?? "Guest"}</span>
          {booking.email && <span className="text-white/70"> · {booking.email}</span>}
        </p>
        <p className="font-display text-lg font-bold text-rio-gold-light sm:text-xl">
          {screening.movie.title}
        </p>
        <p className="text-rio-gold-light">
          <time dateTime={screening.startsAt}>
            {formatDayLabel(screening.startsAt)} · {formatTime(screening.startsAt)}
          </time>
          <span className="text-white/75"> · {screening.hall.name}</span>
        </p>
        <SeatChips
          seats={booking.seats}
          wheelchairSpaces={booking.wheelchairSpaces}
          wheelchairDiscounts={booking.wheelchairDiscounts}
          label={`Seats for ${reference}`}
        />
      </div>

      <div className="space-y-3 border-t border-rio-gold/20 pt-4 md:border-t-0 md:border-l md:pt-0 md:pl-8">
        <p className="flex items-baseline justify-between gap-4">
          <span className="text-white/75">Total</span>
          <span className="text-2xl font-semibold text-rio-gold-light">
            {formatPrice(booking.totalPrice)}
          </span>
        </p>
        {status === "reserved" && (
          <>
            {booking.paymentDeadline && (
              <p className="text-sm text-white/75">
                Pay by{" "}
                <time dateTime={booking.paymentDeadline}>
                  {formatDeadline(booking.paymentDeadline)}
                </time>
              </p>
            )}
            <button
              type="button"
              onClick={() => onMarkPaid(booking)}
              disabled={marking}
              className={MARK_PAID_BUTTON_CLASSES}
            >
              {marking ? "Marking…" : "Mark as paid"}
              <span className="sr-only"> {reference}</span>
            </button>
          </>
        )}
        {status === "paid" && booking.paidAt && (
          <p className="font-semibold text-emerald-300">
            Paid <time dateTime={booking.paidAt}>{formatDateTime(booking.paidAt)}</time>
          </p>
        )}
        {status === "held" && (
          <p className="text-sm text-white/75">The customer is still paying online.</p>
        )}
        {paidMessage && (
          <p
            ref={messageRef}
            role="status"
            tabIndex={-1}
            className="text-sm font-semibold text-rio-gold-light focus:outline-none"
          >
            {paidMessage}
          </p>
        )}
      </div>
    </article>
  );
}

export default CashierBookingCard;
