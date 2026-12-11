import { useEffect, useState } from "react";
import { getMyLoyalty } from "../api/me.js";
import { useAuth } from "../auth/useAuth.js";
import { requiresAgeCheck } from "../utils/ageRating.js";
import { useLonelySeatCheck } from "../hooks/useLonelySeatCheck.js";
import { RESERVATION_LIMIT } from "../utils/reservations.js";
import { loyaltyDiscounts } from "../utils/tickets.js";
import AgeRatingDialog from "./AgeRatingDialog.jsx";
import LonelySeatDialog from "./LonelySeatDialog.jsx";
import ReservationLimitNotice from "./ReservationLimitNotice.jsx";
import TicketSelection from "./TicketSelection.jsx";

const GOLD_BUTTON_CLASSES =
  "rounded-full bg-rio-gold px-6 py-2.5 font-semibold text-rio-black transition-colors hover:bg-rio-gold-light disabled:cursor-not-allowed disabled:opacity-50";
const TEXT_BUTTON_CLASSES =
  "rounded-sm text-sm font-semibold text-rio-gold underline-offset-4 hover:underline";

// OQ-005: the total includes the discounts the backend will give; the hold's price is the real one.
function loyaltyHintText(ticketsUntilDiscount, discounts) {
  if (discounts.applied > 1) {
    return `${discounts.applied} tickets in this order get 50 % off (every 10th ticket). The total includes the discount.`;
  }
  if (discounts.applied === 1) {
    return "One ticket in this order gets 50 % off (every 10th ticket). The total includes the discount.";
  }
  if (discounts.positions > 0) {
    // Child tickets count toward the position but never get the discount.
    return "Child tickets don't get the 10th-ticket discount — add an adult ticket to use it.";
  }
  return ticketsUntilDiscount === 1
    ? "Your next ticket is 50 % off"
    : `${ticketsUntilDiscount} more tickets until 50 % off`;
}

// Only for customers; a guest or a failed request has no loyalty and no hint.
function useLoyalty(enabled) {
  const [loyalty, setLoyalty] = useState(null);

  useEffect(() => {
    if (!enabled) return undefined;
    const controller = new AbortController();
    getMyLoyalty({ signal: controller.signal }).then(setLoyalty, () => {});
    return () => controller.abort();
  }, [enabled]);

  return enabled ? loyalty : null;
}

function SelectionSummary({
  screeningId,
  movieTitle,
  ageRating = null,
  theatre = null,
  seats,
  lonelySeats = [],
  prices,
  childMaxAge,
  ticketTypes,
  onTicketTypesChange,
  wheelchairSpaces,
  wheelchairAvailable,
  onWheelchairSpacesChange,
  onHold,
  submitting = false,
  fieldErrors = {},
  alert = null,
}) {
  const [step, setStep] = useState("seats");
  const { user } = useAuth("customer");
  // The server books a customer under the account e-mail, so customers skip the e-mail field.
  const accountEmail = user?.email ?? null;
  const [email, setEmail] = useState("");
  // A counter, not a boolean: the dialog closes natively and its close event arrives
  // asynchronously, so a mirrored "open" state could still be true when Continue is clicked again.
  const [ageDialogRequest, setAgeDialogRequest] = useState(0);
  // Storing the screening id (not a boolean) makes the confirmation reset for another screening.
  const [ageConfirmedFor, setAgeConfirmedFor] = useState(null);
  const loyalty = useLoyalty(accountEmail !== null);
  const discounts = loyalty
    ? loyaltyDiscounts(loyalty.ticketsUntilDiscount, ticketTypes, wheelchairSpaces)
    : null;
  const ticketCount = seats.length + wheelchairSpaces;
  const assignedSeats = ticketTypes.adult + ticketTypes.child;
  const unassignedSeats = seats.length - assignedSeats;
  const canContinue = ticketCount > 0 && unassignedSeats === 0;
  const showEmailStep = step === "email" && canContinue;
  const needsAgeCheck = requiresAgeCheck(ageRating) && ageConfirmedFor !== screeningId;
  const lonelyCheck = useLonelySeatCheck({
    screeningId,
    seats,
    lonelySeats,
    onContinue: continueAfterLonelyCheck,
  });

  function continueAfterLonelyCheck() {
    if (needsAgeCheck) setAgeDialogRequest((n) => n + 1);
    else setStep("email");
  }

  function confirmAgeRating() {
    setAgeConfirmedFor(screeningId);
    setStep("email");
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (!submitting) onHold((accountEmail ?? email).trim());
  }

  return (
    <aside
      aria-labelledby="selection-summary-title"
      // With the ticket counters the summary is too tall to stick over the seat map on a phone.
      className="space-y-3 rounded-2xl border border-rio-gold/30 bg-rio-surface p-4 sm:p-6 lg:sticky lg:top-6"
    >
      <TicketSelection
        titleId="selection-summary-title"
        title="Your tickets"
        seats={seats}
        prices={prices}
        childMaxAge={childMaxAge}
        ticketTypes={ticketTypes}
        onTicketTypesChange={onTicketTypesChange}
        wheelchairSpaces={wheelchairSpaces}
        wheelchairAvailable={wheelchairAvailable}
        onWheelchairSpacesChange={onWheelchairSpacesChange}
        disabled={submitting}
        seatError={fieldErrors.seatIds}
        loyaltyDiscounts={discounts?.applied ?? 0}
        seatNotice={
          accountEmail && ticketCount > RESERVATION_LIMIT ? <ReservationLimitNotice theatre={theatre} /> : null
        }
      />

      {loyalty && (
        <p role="status" data-testid="loyalty-hint" className="text-xs text-rio-gold-light">
          {loyaltyHintText(loyalty.ticketsUntilDiscount, discounts)}
        </p>
      )}

      {alert && (
        <p role="alert" className="text-sm text-red-300">
          {alert.text}
        </p>
      )}

      {showEmailStep ? (
        <form onSubmit={handleSubmit} noValidate className="space-y-3">
          {!accountEmail && (
            <div className="space-y-1">
              <label htmlFor="booking-email" className="block text-sm font-semibold text-rio-gold-light">
                E-mail for your tickets
              </label>
              <input
                id="booking-email"
                type="email"
                autoComplete="email"
                // The "Continue" button that had focus is gone once this step shows.
                autoFocus
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                aria-invalid={fieldErrors.email ? true : undefined}
                aria-describedby={fieldErrors.email ? "booking-email-error" : undefined}
                className="w-full rounded-lg border border-rio-gold/40 bg-rio-black px-3 py-2 text-white focus:border-rio-gold"
              />
              {fieldErrors.email && (
                <p id="booking-email-error" className="text-sm text-red-300">
                  {fieldErrors.email}
                </p>
              )}
            </div>
          )}
          <div className="flex items-center gap-4 lg:flex-col lg:items-stretch lg:gap-2">
            <button
              type="submit"
              // Without the e-mail field, focus moves here from the "Continue" button.
              autoFocus={accountEmail !== null}
              disabled={submitting}
              className={`${GOLD_BUTTON_CLASSES} disabled:cursor-wait`}
            >
              {submitting ? "Holding your seats…" : alert?.retry ? "Try again" : "Hold my seats"}
            </button>
            <button
              type="button"
              onClick={() => setStep("seats")}
              disabled={submitting}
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

      <LonelySeatDialog {...lonelyCheck.dialogProps} />
      {requiresAgeCheck(ageRating) && (
        <AgeRatingDialog
          openRequest={ageDialogRequest}
          rating={ageRating}
          movieTitle={movieTitle}
          onConfirm={confirmAgeRating}
        />
      )}
    </aside>
  );
}

export default SelectionSummary;
