import { useEffect, useRef, useState } from "react";
import { createCashierSale } from "../api/cashier.js";
import { ApiError } from "../api/client.js";
import { useLonelySeatCheck } from "../hooks/useLonelySeatCheck.js";
import { useScreeningSeats } from "../hooks/useScreeningSeats.js";
import { useSeatSelection } from "../hooks/useSeatSelection.js";
import { requiresAgeCheck } from "../utils/ageRating.js";
import { formatDayLabel, formatPrice, formatTime } from "../utils/format.js";
import { seatLabels } from "../utils/seats.js";
import { ticketsTotal } from "../utils/tickets.js";
import AgeRatingBadge from "./AgeRatingBadge.jsx";
import ConfirmSaleDialog from "./ConfirmSaleDialog.jsx";
import LonelySeatDialog from "./LonelySeatDialog.jsx";
import ScreeningTimes from "./ScreeningTimes.jsx";
import SeatLegend from "./SeatLegend.jsx";
import SeatMap from "./SeatMap.jsx";
import StateMessage from "./StateMessage.jsx";
import TextField from "./TextField.jsx";
import TicketSelection from "./TicketSelection.jsx";

const GOLD_BUTTON_CLASSES =
  "rounded-full bg-rio-gold px-6 py-2.5 font-semibold text-rio-black transition-colors hover:bg-rio-gold-light disabled:cursor-not-allowed disabled:opacity-50";
const TEXT_BUTTON_CLASSES =
  "rounded-sm text-sm font-semibold text-rio-gold underline-offset-4 hover:underline";
const IDLE_SALE = { submitting: false, fieldErrors: {}, alert: null };
const NOT_FOUND_CODES = new Set(["SCREENING_NOT_FOUND", "INVALID_ID"]);

function takenSeatsMessage(seats, takenIds) {
  const names = seatLabels(seats, takenIds);
  if (names.length === 0) return "Some of the selected seats were just taken. Choose other seats.";
  const verb = names.length === 1 ? "was" : "were";
  return `${names.join(", ")} ${verb} just taken. Choose other seats.`;
}

function wheelchairUnavailableMessage(available) {
  if (available === 0) return "No wheelchair spaces are left for this screening.";
  return available === 1
    ? "Only 1 wheelchair space is left."
    : `Only ${available} wheelchair spaces are left.`;
}

function SummaryLine({ count, label, price }) {
  if (count === 0) return null;
  return (
    <li className="flex justify-between gap-4">
      <span>
        {count} × {label}
      </span>
      <span>{formatPrice(count * price)}</span>
    </li>
  );
}

function SaleCheckout({ initialData, initialLoadedAt, onSold, onSalesClosed, onPrivate, onBack }) {
  const selection = useSeatSelection(initialData, initialLoadedAt);
  const [step, setStep] = useState("seats");
  const [email, setEmail] = useState("");
  const [sale, setSale] = useState(IDLE_SALE);
  const [confirmRequest, setConfirmRequest] = useState(0);
  const salePending = useRef(false);
  const headingRef = useRef(null);

  const { screening, seats, selectedSeats, ticketTypes, wheelchairSpaces } = selection;
  const { movie, theatre, hall, prices } = screening;
  const ticketCount = selectedSeats.length + wheelchairSpaces;
  const canContinue =
    ticketCount > 0 && ticketTypes.adult + ticketTypes.child === selectedSeats.length;
  const showCheckout = step === "checkout" && canContinue;
  const total = ticketsTotal(prices, ticketTypes, wheelchairSpaces);
  const salesClosed = Date.parse(screening.startsAt) <= selection.loadedAt;
  const availableSeatCount = seats.filter((seat) => seat.state === "available").length;
  const allSeatsSelected =
    availableSeatCount > 0 && selectedSeats.length === availableSeatCount;
  const lonelyCheck = useLonelySeatCheck({
    screeningId: screening.id,
    seats: selectedSeats,
    lonelySeats: selection.lonelySeats,
    onContinue: () => setStep("checkout"),
  });

  // The screening button that led here is gone, so focus moves to the heading.
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  function toggleSeat(seatId) {
    if (sale.submitting) return;
    setSale((current) => (current.alert ? { ...current, alert: null } : current));
    selection.toggleSeat(seatId);
  }

  function selectAllSeats(selectAll) {
    if (sale.submitting) return;
    setSale((current) => (current.alert ? { ...current, alert: null } : current));
    selection.selectAllSeats(selectAll);
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (!sale.submitting) setConfirmRequest((n) => n + 1);
  }

  async function sell() {
    // The ref blocks a second sale before the disabled button has rendered.
    if (salePending.current) return;
    salePending.current = true;
    setSale({ ...IDLE_SALE, submitting: true });

    try {
      const booking = await createCashierSale({
        screeningId: screening.id,
        seatIds: selectedSeats.map((seat) => seat.id),
        childTickets: ticketTypes.child,
        wheelchairSpaces,
        email: email.trim() || null,
      });
      onSold(booking);
    } catch (error) {
      salePending.current = false;
      const code = error instanceof ApiError ? error.code : null;

      if (code === "SALES_CLOSED") {
        onSalesClosed();
      } else if (code === "SCREENING_PRIVATE") {
        onPrivate();
      } else if (code === "SEATS_UNAVAILABLE") {
        const takenIds = error.details?.seatIds ?? [];
        setSale({ ...IDLE_SALE, alert: { text: takenSeatsMessage(seats, takenIds), retry: false } });
        setStep("seats");
        selection.dropSeats(takenIds);
        selection.refreshSeats();
      } else if (code === "WHEELCHAIR_SPACES_UNAVAILABLE") {
        const left = error.details?.available ?? 0;
        setSale({ ...IDLE_SALE, alert: { text: wheelchairUnavailableMessage(left), retry: false } });
        setStep("seats");
        selection.limitWheelchairSpaces(left);
        selection.refreshSeats();
      } else if (code === "VALIDATION_ERROR" && (error.details?.fields?.email || error.details?.fields?.seatIds)) {
        setSale({ ...IDLE_SALE, fieldErrors: error.details.fields });
      } else {
        setSale({ ...IDLE_SALE, alert: { text: "The sale failed. Please try again.", retry: true } });
      }
    }
  }

  return (
    <div className="space-y-6">
      <button type="button" onClick={onBack} className={TEXT_BUTTON_CLASSES}>
        ← Back to screenings
      </button>

      <header className="space-y-2">
        <h2
          ref={headingRef}
          tabIndex={-1}
          className="font-display text-2xl font-bold text-rio-gold focus:outline-none sm:text-3xl"
        >
          {movie.title}
        </h2>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-rio-gold-light">
          <time dateTime={screening.startsAt}>
            {formatDayLabel(screening.startsAt)} · {formatTime(screening.startsAt)}
          </time>
          {movie.ageRating && <AgeRatingBadge rating={movie.ageRating} />}
        </p>
        <ScreeningTimes startsAt={screening.startsAt} />
        <p className="text-sm text-white/75">
          {theatre.name} · {hall.name}
        </p>
        {/* FR-016 at the counter: no pop-up, the cashier checks the ID in person. */}
        {requiresAgeCheck(movie.ageRating) && (
          <p
            data-testid="check-id-note"
            className="inline-block rounded-lg border border-rio-gold bg-rio-gold/10 px-4 py-2 font-semibold text-rio-gold-light"
          >
            Check ID: {movie.ageRating}
          </p>
        )}
      </header>

      {salesClosed ? (
        <p className="rounded-lg border border-rio-gold bg-rio-gold/10 px-4 py-3 font-semibold text-rio-gold-light">
          Sales for this screening are closed.
        </p>
      ) : (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
          <section aria-label="Seats" className="min-w-0 space-y-6">
            <p role="status" className="min-h-5 text-sm text-rio-gold-light">
              {selection.refreshMessage}
            </p>
            <div className="space-y-1">
              <label className="flex items-center gap-2 font-semibold text-white/85">
                <input
                  id="sell-all-tickets"
                  type="checkbox"
                  checked={allSeatsSelected}
                  onChange={(event) => selectAllSeats(event.target.checked)}
                  disabled={sale.submitting || availableSeatCount === 0}
                  aria-describedby="sell-all-tickets-hint"
                  className="accent-rio-gold"
                />
                Sell all tickets
              </label>
              <p id="sell-all-tickets-hint" className="text-xs text-white/60">
                {availableSeatCount === 0
                  ? "No seats are left for this screening."
                  : `Selects all ${availableSeatCount} available seats. Add wheelchair spaces in the summary.`}
              </p>
            </div>
            <SeatMap
              seats={seats}
              selectedIds={selection.selectedIds}
              onToggle={toggleSeat}
              hallName={hall.name}
            />
            <SeatLegend />
          </section>

          <aside
            aria-labelledby="sale-summary-title"
            className="space-y-3 rounded-2xl border border-rio-gold/30 bg-rio-surface p-4 sm:p-6 lg:sticky lg:top-6"
          >
            <TicketSelection
              titleId="sale-summary-title"
              title="Tickets"
              seats={selectedSeats}
              prices={prices}
              childMaxAge={screening.childMaxAge}
              ticketTypes={ticketTypes}
              onTicketTypesChange={selection.changeTicketTypes}
              wheelchairSpaces={wheelchairSpaces}
              wheelchairAvailable={screening.wheelchairSpaces.available}
              onWheelchairSpacesChange={selection.setWheelchairSpaces}
              disabled={sale.submitting}
              seatError={sale.fieldErrors.seatIds}
            />

            {sale.alert && (
              <p role="alert" className="text-sm text-red-300">
                {sale.alert.text}
              </p>
            )}

            {showCheckout ? (
              <form onSubmit={handleSubmit} noValidate className="space-y-3 border-t border-rio-gold/20 pt-3">
                <ul data-testid="sale-summary" className="space-y-1 text-sm text-white/85">
                  <SummaryLine count={ticketTypes.adult} label="Adult" price={prices.adult} />
                  <SummaryLine count={ticketTypes.child} label="Child" price={prices.child} />
                  <SummaryLine count={wheelchairSpaces} label="Wheelchair space" price={prices.adult} />
                  <li className="flex justify-between gap-4 font-semibold text-rio-gold-light">
                    <span>Total</span>
                    <span>{formatPrice(total)}</span>
                  </li>
                </ul>
                <TextField
                  id="sale-email"
                  type="email"
                  label="Customer e-mail"
                  hint="Optional — only to find the booking later. Purchases at the counter are not added to the customer's account."
                  autoComplete="off"
                  // The "Continue" button that had focus is gone once this step shows.
                  autoFocus
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  error={sale.fieldErrors.email}
                />
                <div className="flex items-center gap-4 lg:flex-col lg:items-stretch lg:gap-2">
                  <button
                    type="submit"
                    disabled={sale.submitting}
                    className={`${GOLD_BUTTON_CLASSES} disabled:cursor-wait`}
                  >
                    {sale.submitting ? "Selling…" : sale.alert?.retry ? "Try again" : "Sell"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep("seats")}
                    disabled={sale.submitting}
                    className={`${TEXT_BUTTON_CLASSES} disabled:opacity-50`}
                  >
                    Change seats
                  </button>
                </div>
              </form>
            ) : (
              <button
                type="button"
                onClick={lonelyCheck.handleContinue}
                disabled={!canContinue}
                className={`w-full ${GOLD_BUTTON_CLASSES}`}
              >
                Continue
              </button>
            )}
          </aside>
        </div>
      )}

      <LonelySeatDialog {...lonelyCheck.dialogProps} />
      <ConfirmSaleDialog
        openRequest={confirmRequest}
        ticketCount={ticketCount}
        total={total}
        onConfirm={sell}
      />
    </div>
  );
}

// FR-029 steps 2 and 3: the public seat map of the screening, ticket types, optional e-mail, sale.
function SaleSeatStep({ screeningId, onSold, onSalesClosed, onPrivate, onBack }) {
  const seatMap = useScreeningSeats(screeningId);

  if (seatMap.isLoading) {
    return (
      <div>
        <p role="status" className="sr-only">
          Loading seats…
        </p>
        <div aria-hidden="true" className="mx-auto h-96 max-w-xl rounded-2xl bg-white/10 motion-safe:animate-pulse" />
      </div>
    );
  }

  if (seatMap.error) {
    const isNotFound =
      seatMap.error instanceof ApiError && NOT_FOUND_CODES.has(seatMap.error.code);
    return (
      <StateMessage title={isNotFound ? "Screening not found" : "We couldn’t load the seats"} role="alert">
        <p className="text-white/75">
          {isNotFound
            ? "This screening is no longer on sale."
            : "Something went wrong on our side or the connection dropped. Please try again."}
        </p>
        {isNotFound ? (
          <button type="button" onClick={onBack} className={GOLD_BUTTON_CLASSES}>
            Back to screenings
          </button>
        ) : (
          <button type="button" onClick={seatMap.retry} className={GOLD_BUTTON_CLASSES}>
            Try again
          </button>
        )}
      </StateMessage>
    );
  }

  return (
    <SaleCheckout
      key={seatMap.requestKey}
      initialData={seatMap.data}
      initialLoadedAt={seatMap.loadedAt}
      onSold={onSold}
      onSalesClosed={onSalesClosed}
      onPrivate={onPrivate}
      onBack={onBack}
    />
  );
}

export default SaleSeatStep;
