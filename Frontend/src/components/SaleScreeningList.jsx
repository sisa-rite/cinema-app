import { useEffect, useRef, useState } from "react";
import { getCashierScreenings } from "../api/cashier.js";
import { formatFullDate, formatTime } from "../utils/format.js";
import AgeRatingBadge from "./AgeRatingBadge.jsx";
import PrivateBadge from "./PrivateBadge.jsx";
import StateMessage from "./StateMessage.jsx";

const GOLD_BUTTON_CLASSES =
  "rounded-full bg-rio-gold px-8 py-2 text-lg font-semibold text-rio-black transition-colors hover:bg-rio-gold-light";

function ScreeningSummary({ screening, children }) {
  return (
    <>
      <time
        dateTime={screening.startsAt}
        className="w-16 shrink-0 font-display text-2xl font-bold text-white"
      >
        {formatTime(screening.startsAt)}
      </time>
      <span className="min-w-0 flex-1 space-y-1">
        <span className="flex flex-wrap items-center gap-2 font-semibold text-rio-gold-light">
          {screening.movie.title}
          {screening.movie.ageRating && <AgeRatingBadge rating={screening.movie.ageRating} />}
          {screening.isPremiere && (
            <span className="rounded-sm bg-rio-red px-1.5 py-0.5 text-[0.625rem] font-bold uppercase tracking-wide text-rio-gold">
              Premiere
            </span>
          )}
        </span>
        <span className="block text-sm text-white/70">{screening.hallName}</span>
        {children}
      </span>
    </>
  );
}

// FR-029 step 1: the cashier's own theatre's screenings of one Helsinki day that have not started.
function SaleScreeningList({
  date,
  minDate,
  maxDate,
  onDateChange,
  theatreName,
  onTheatreName,
  onSelect,
  notice = "",
  focusHeading = false,
}) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState({ key: null, screenings: [], error: null });
  const headingRef = useRef(null);
  const requestKey = `${date}#${attempt}`;
  const isLoading = result.key !== requestKey;

  useEffect(() => {
    const controller = new AbortController();
    getCashierScreenings(date, { signal: controller.signal })
      .then(({ screenings }) => {
        setResult({ key: requestKey, screenings, error: null });
        // An empty day keeps the name from an earlier one.
        if (screenings.length > 0) onTheatreName(screenings[0].theatreName);
      })
      .catch((error) => {
        if (!controller.signal.aborted) setResult({ key: requestKey, screenings: [], error });
      });
    return () => controller.abort();
  }, [date, requestKey, onTheatreName]);

  // The button that led back here is gone, so focus moves to the heading.
  useEffect(() => {
    if (focusHeading) headingRef.current?.focus();
  }, [focusHeading]);

  function changeDate(value) {
    // Typing in the native field can give an empty or out-of-range value on the way.
    if (value && value >= minDate && value <= maxDate) onDateChange(value);
  }

  function renderScreenings() {
    if (isLoading) {
      return (
        <div>
          <p role="status" className="sr-only">
            Loading screenings…
          </p>
          <div aria-hidden="true" className="h-56 rounded-2xl bg-white/10 motion-safe:animate-pulse" />
        </div>
      );
    }
    if (result.error) {
      return (
        <StateMessage title="We couldn’t load the screenings" role="alert">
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
    if (result.screenings.length === 0) {
      return (
        <p role="status" className="text-white/75">
          No screenings left on this day.
        </p>
      );
    }
    return (
      <ul className="space-y-3">
        {result.screenings.map((screening) => (
          <li key={screening.id}>
            {screening.privateFor ? (
              // FR-037: reserved for a company, so it is listed but cannot be opened for sale.
              <div
                data-testid="sale-screening-private"
                className="flex w-full items-center gap-4 rounded-xl border border-white/15 bg-rio-surface/60 px-4 py-3 sm:gap-6 sm:px-6"
              >
                <ScreeningSummary screening={screening}>
                  <span className="flex flex-wrap items-center gap-2 pt-1 text-sm text-white/70">
                    <PrivateBadge companyName={screening.privateFor} />
                    Reserved for a company — not for sale
                  </span>
                </ScreeningSummary>
              </div>
            ) : (
              <button
                type="button"
                data-testid="sale-screening"
                onClick={() => onSelect(screening)}
                className="flex w-full items-center gap-4 rounded-xl border border-rio-gold/30 bg-rio-surface px-4 py-3 text-left transition-colors hover:border-rio-gold focus-visible:border-rio-gold sm:gap-6 sm:px-6"
              >
                <ScreeningSummary screening={screening} />
                <span aria-hidden="true" className="text-2xl text-rio-gold">
                  ›
                </span>
              </button>
            )}
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h2
            ref={headingRef}
            tabIndex={-1}
            className="font-display text-2xl font-bold text-rio-gold focus:outline-none"
          >
            Screenings
          </h2>
          {theatreName && <p className="text-sm text-white/75">{theatreName}</p>}
        </div>
        <div className="space-y-1">
          <label htmlFor="sale-date" className="block text-sm font-semibold text-rio-gold-light">
            Date
          </label>
          <input
            id="sale-date"
            type="date"
            min={minDate}
            max={maxDate}
            value={date}
            onChange={(event) => changeDate(event.target.value)}
            className="rounded-lg border border-rio-gold/40 bg-rio-black px-3 py-2 text-white [color-scheme:dark] focus:border-rio-gold"
          />
        </div>
      </div>
      <p className="text-white/75">{formatFullDate(date)}</p>

      {notice && (
        <p
          role="alert"
          className="rounded-lg border border-red-400 bg-rio-red/30 px-4 py-3 font-semibold text-red-200"
        >
          {notice}
        </p>
      )}

      <section aria-label="Screenings on this day">{renderScreenings()}</section>
    </div>
  );
}

export default SaleScreeningList;
