import { useEffect, useState } from "react";
import { findCashierBookings, markBookingPaid } from "../api/cashier.js";
import CashierBookingCard from "../components/CashierBookingCard.jsx";
import MarkPaidDialog from "../components/MarkPaidDialog.jsx";
import StaffHeader from "../components/StaffHeader.jsx";
import StateMessage from "../components/StateMessage.jsx";
import TextField from "../components/TextField.jsx";

const PAGE_TITLE = "Cashier — Rio Theatres";
const DEFAULT_TITLE = "Rio Theatres";
const GOLD_BUTTON_CLASSES =
  "rounded-full bg-rio-gold px-8 py-3 text-lg font-semibold text-rio-black transition-colors hover:bg-rio-gold-light disabled:cursor-not-allowed disabled:opacity-50";
const SEARCH_MODES = [
  { id: "reference", label: "Booking reference" },
  { id: "email", label: "Customer e-mail" },
];
const EMPTY_INPUT_ERRORS = {
  reference: "Enter a booking reference.",
  email: "Enter the customer's e-mail address.",
};
const NOT_A_RESERVATION_MESSAGES = {
  held: "This booking is not a reservation. The customer is still paying online.",
  expired: "This reservation has expired.",
  cancelled: "This reservation was cancelled by the customer.",
};
// Mark-paid errors after which the booking may look different, so the search runs again.
const REFRESH_ERRORS = ["RESERVATION_EXPIRED", "NOT_A_RESERVATION", "BOOKING_NOT_FOUND"];

function markPaidErrorMessage(error) {
  if (error.code === "RESERVATION_EXPIRED") {
    return "The payment deadline has passed. The reservation has expired.";
  }
  if (error.code === "NOT_A_RESERVATION") {
    return NOT_A_RESERVATION_MESSAGES[error.details?.status] ?? error.message;
  }
  if (error.code === "BOOKING_NOT_FOUND") return "Booking not found in your theatre.";
  return "Marking as paid failed. Please try again.";
}

function CashierPage() {
  const [mode, setMode] = useState("reference");
  const [inputs, setInputs] = useState({ reference: "", email: "" });
  const [inputError, setInputError] = useState("");
  const [search, setSearch] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState({ key: null, bookings: [], error: null });
  const [dialog, setDialog] = useState({ request: 0, booking: null });
  const [markingReference, setMarkingReference] = useState(null);
  const [paidReference, setPaidReference] = useState(null);
  const [notice, setNotice] = useState("");
  const requestKey = search ? `${search.mode}:${search.value}#${attempt}` : null;
  const searching = search !== null && result.key !== requestKey;
  const fieldErrors =
    !searching && result.error?.code === "VALIDATION_ERROR" ? result.error.details?.fields : null;
  // Both or neither parameter is reported on "reference"; show it under the field that was used.
  const serverFieldError =
    fieldErrors && search.mode === mode ? fieldErrors[mode] ?? fieldErrors.reference : null;

  useEffect(() => {
    document.title = PAGE_TITLE;
    return () => {
      document.title = DEFAULT_TITLE;
    };
  }, []);

  useEffect(() => {
    if (search === null) return undefined;
    const controller = new AbortController();
    findCashierBookings({ [search.mode]: search.value }, { signal: controller.signal })
      .then(({ bookings }) => setResult({ key: requestKey, bookings, error: null }))
      .catch((error) => {
        if (!controller.signal.aborted) setResult({ key: requestKey, bookings: [], error });
      });
    return () => controller.abort();
  }, [search, requestKey]);

  function handleSubmit(event) {
    event.preventDefault();
    if (searching) return;
    const value = inputs[mode].trim();
    if (!value) {
      setInputError(EMPTY_INPUT_ERRORS[mode]);
      return;
    }
    setInputError("");
    setNotice("");
    setPaidReference(null);
    setSearch({ mode, value });
    setAttempt((count) => count + 1);
  }

  function changeMode(nextMode) {
    setMode(nextMode);
    setInputError("");
  }

  function changeInput(value) {
    setInputs((current) => ({
      ...current,
      [mode]: mode === "reference" ? value.toUpperCase() : value,
    }));
  }

  async function markPaid() {
    const { booking } = dialog;
    if (markingReference) return;
    setMarkingReference(booking.reference);
    setNotice("");
    setPaidReference(null);
    try {
      const paid = await markBookingPaid(booking.reference);
      setResult((current) => ({
        ...current,
        bookings: current.bookings.map((item) =>
          item.reference === paid.reference
            ? { ...item, status: paid.status, paidAt: paid.paidAt }
            : item,
        ),
      }));
      setPaidReference(paid.reference);
    } catch (error) {
      setNotice(markPaidErrorMessage(error));
      if (REFRESH_ERRORS.includes(error.code)) setAttempt((count) => count + 1);
    } finally {
      setMarkingReference(null);
    }
  }

  function renderResults() {
    if (search === null) {
      return <p className="text-white/75">Search by booking reference or customer e-mail.</p>;
    }
    if (searching) {
      return (
        <div>
          <p role="status" className="sr-only">
            Searching…
          </p>
          <div aria-hidden="true" className="h-56 rounded-2xl bg-white/10 motion-safe:animate-pulse" />
        </div>
      );
    }
    if (fieldErrors) return null;
    if (result.error) {
      return (
        <StateMessage title="The search failed" role="alert">
          <p className="text-white/75">
            Something went wrong on our side or the connection dropped. Please try again.
          </p>
          <button
            type="button"
            onClick={() => setAttempt((count) => count + 1)}
            className={GOLD_BUTTON_CLASSES}
          >
            Try again
          </button>
        </StateMessage>
      );
    }
    if (result.bookings.length === 0) {
      return (
        <p role="status" className="text-white/75">
          No upcoming booking found in your theatre.
        </p>
      );
    }
    return (
      <>
        <p role="status" className="sr-only">
          {result.bookings.length === 1 ? "1 booking found." : `${result.bookings.length} bookings found.`}
        </p>
        <ul className="space-y-4">
          {result.bookings.map((booking) => (
            <li key={booking.reference}>
              <CashierBookingCard
                booking={booking}
                marking={markingReference === booking.reference}
                paidMessage={
                  paidReference === booking.reference
                    ? `Booking ${booking.reference} marked as paid.`
                    : null
                }
                onMarkPaid={(target) =>
                  setDialog((current) => ({ request: current.request + 1, booking: target }))
                }
              />
            </li>
          ))}
        </ul>
      </>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <StaffHeader homePath="/cashier" title="Rio Theatres — Cashier" />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6">
        <h1 className="font-display text-3xl font-bold text-rio-gold sm:text-4xl">Find booking</h1>

        <form noValidate onSubmit={handleSubmit} className="mt-6 space-y-4">
          {/* Native radios: one choice only, arrow keys move between the segments. */}
          <fieldset className="inline-flex divide-x divide-rio-gold/50 rounded-lg border border-rio-gold/50">
            <legend className="sr-only">Search by</legend>
            {SEARCH_MODES.map((option) => (
              <label
                key={option.id}
                className="cursor-pointer px-4 py-2.5 font-semibold text-rio-gold-light transition-colors first:rounded-l-[7px] last:rounded-r-[7px] hover:bg-rio-gold/10 hover:text-rio-gold has-checked:bg-rio-gold has-checked:text-rio-black has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-rio-gold sm:px-6"
              >
                <input
                  type="radio"
                  name="cashier-search-mode"
                  value={option.id}
                  checked={mode === option.id}
                  onChange={() => changeMode(option.id)}
                  className="sr-only"
                />
                {option.label}
              </label>
            ))}
          </fieldset>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
            <div className="min-w-0 flex-1">
              {mode === "reference" ? (
                <TextField
                  key="reference"
                  id="cashier-reference"
                  label="Booking reference"
                  placeholder="RIO-M4P8TW"
                  autoComplete="off"
                  spellCheck={false}
                  value={inputs.reference}
                  onChange={(event) => changeInput(event.target.value)}
                  error={inputError || serverFieldError}
                />
              ) : (
                <TextField
                  key="email"
                  id="cashier-email"
                  type="email"
                  label="Customer e-mail"
                  autoComplete="off"
                  value={inputs.email}
                  onChange={(event) => changeInput(event.target.value)}
                  error={inputError || serverFieldError}
                />
              )}
            </div>
            <button type="submit" disabled={searching} className={`sm:mt-6 ${GOLD_BUTTON_CLASSES}`}>
              {searching ? "Finding…" : "Find"}
            </button>
          </div>
        </form>

        {notice && (
          <p
            role="alert"
            className="mt-6 rounded-lg border border-red-400 bg-rio-red/30 px-4 py-3 font-semibold text-red-200"
          >
            {notice}
          </p>
        )}

        <section aria-label="Bookings found" className="mt-8">
          {renderResults()}
        </section>
      </main>
      <MarkPaidDialog openRequest={dialog.request} booking={dialog.booking} onConfirm={markPaid} />
    </div>
  );
}

export default CashierPage;
