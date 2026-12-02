import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { createBooking } from "../api/bookings.js";
import { ApiError } from "../api/client.js";
import AccessibilityNotice from "../components/AccessibilityNotice.jsx";
import AgeRatingBadge from "../components/AgeRatingBadge.jsx";
import ScreeningTimes from "../components/ScreeningTimes.jsx";
import SeatLegend from "../components/SeatLegend.jsx";
import SeatMap from "../components/SeatMap.jsx";
import SelectionSummary from "../components/SelectionSummary.jsx";
import StateMessage from "../components/StateMessage.jsx";
import { useScreeningSeats } from "../hooks/useScreeningSeats.js";
import { useSeatSelection } from "../hooks/useSeatSelection.js";
import { saveBookingEmail } from "../utils/bookingStorage.js";
import { formatDayLabel, formatTime } from "../utils/format.js";
import { seatLabels } from "../utils/seats.js";

const DEFAULT_TITLE = "Rio Theatres";
const NOT_FOUND_CODES = new Set(["SCREENING_NOT_FOUND", "INVALID_ID"]);
const CONTAINER_CLASSES = "mx-auto max-w-7xl px-4 py-8 sm:px-6";
const TEXT_LINK_CLASSES =
  "rounded-sm font-semibold text-rio-gold underline-offset-4 hover:underline";
const IDLE_HOLD = { submitting: false, fieldErrors: {}, alert: null };

function takenSeatsMessage(seats, takenIds) {
  const names = seatLabels(seats, takenIds);
  if (names.length === 0) return "Sorry, someone was faster: some of your seats are no longer available.";
  const verb = names.length === 1 ? "is" : "are";
  return `Sorry, someone was faster: ${names.join(", ")} ${verb} no longer available.`;
}

function wheelchairUnavailableMessage(available) {
  if (available === 0) return "Sorry, someone was faster: there are no wheelchair spaces left.";
  const spaces = available === 1 ? "1 wheelchair space is" : `${available} wheelchair spaces are`;
  return `Sorry, someone was faster: only ${spaces} left.`;
}

function SeatSelection({ initialData, initialLoadedAt }) {
  const selection = useSeatSelection(initialData, initialLoadedAt);
  const [hold, setHold] = useState(IDLE_HOLD);
  const [serverClosed, setServerClosed] = useState(false);
  const holdPending = useRef(false);
  const navigate = useNavigate();

  const { screening, seats, selectedSeats, ticketTypes: types, wheelchairSpaces } = selection;
  const { movie, theatre, hall } = screening;
  const salesClosed = serverClosed || Date.parse(screening.startsAt) <= selection.loadedAt;
  const screeningLabel = `${formatDayLabel(screening.startsAt)} ${formatTime(screening.startsAt)}`;

  useEffect(() => {
    document.title = `${movie.title} — ${screeningLabel} — ${DEFAULT_TITLE}`;
    return () => {
      document.title = DEFAULT_TITLE;
    };
  }, [movie.title, screeningLabel]);

  function toggleSeat(seatId) {
    setHold((current) => (current.alert ? { ...current, alert: null } : current));
    selection.toggleSeat(seatId);
  }

  async function holdSeats(email) {
    if (holdPending.current) return;
    holdPending.current = true;
    setHold({ ...IDLE_HOLD, submitting: true });

    try {
      const booking = await createBooking({
        screeningId: screening.id,
        seatIds: selectedSeats.map((seat) => seat.id),
        childTickets: types.child,
        wheelchairSpaces,
        email,
      });
      saveBookingEmail(booking.reference, email);
      navigate(`/checkout/${encodeURIComponent(booking.reference)}?city=${theatre.city}`);
    } catch (error) {
      holdPending.current = false;
      const code = error instanceof ApiError ? error.code : null;

      if (code === "SALES_CLOSED") {
        setHold(IDLE_HOLD);
        setServerClosed(true);
      } else if (code === "SEATS_UNAVAILABLE") {
        const takenIds = error.details?.seatIds ?? [];
        setHold({ ...IDLE_HOLD, alert: { text: takenSeatsMessage(seats, takenIds), retry: false } });
        selection.dropSeats(takenIds);
        selection.refreshSeats();
      } else if (code === "WHEELCHAIR_SPACES_UNAVAILABLE") {
        const left = error.details?.available ?? 0;
        setHold({ ...IDLE_HOLD, alert: { text: wheelchairUnavailableMessage(left), retry: false } });
        selection.limitWheelchairSpaces(left);
        selection.refreshSeats();
      } else if (code === "VALIDATION_ERROR" && (error.details?.fields?.email || error.details?.fields?.seatIds)) {
        setHold({ ...IDLE_HOLD, fieldErrors: error.details.fields });
      } else {
        setHold({
          ...IDLE_HOLD,
          alert: { text: "We couldn’t hold your seats. Please try again.", retry: true },
        });
      }
    }
  }

  return (
    <div className={CONTAINER_CLASSES}>
      <Link to={`/movies/${movie.id}?city=${theatre.city}`} className={`text-sm ${TEXT_LINK_CLASSES}`}>
        ← Back to {movie.title}
      </Link>

      <header className="mt-6 space-y-2">
        <h1 className="font-display text-3xl font-bold text-rio-gold sm:text-4xl">
          {movie.title}
        </h1>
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
      </header>

      <div
        className={`mt-8 grid gap-8 lg:items-start ${
          salesClosed ? "" : "lg:grid-cols-[minmax(0,1fr)_20rem]"
        }`}
      >
        <section aria-labelledby="seat-selection-title" className="min-w-0 space-y-6">
          <h2
            id="seat-selection-title"
            className="text-center font-display text-xl font-bold text-rio-gold-light"
          >
            {salesClosed ? "Seat map" : "Choose your seats"}
          </h2>
          {salesClosed ? (
            <p className="mx-auto max-w-xl rounded-lg border border-rio-gold bg-rio-gold/10 px-4 py-3 text-center font-semibold text-rio-gold-light">
              Sales for this screening are closed.
            </p>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <p role="status" className="min-h-5 text-sm text-rio-gold-light">
                {selection.refreshMessage}
              </p>
              <button
                type="button"
                onClick={selection.refreshSeats}
                disabled={selection.refreshing}
                className={`ml-auto text-sm disabled:cursor-wait disabled:opacity-60 ${TEXT_LINK_CLASSES}`}
              >
                Refresh seats
              </button>
            </div>
          )}
          <SeatMap
            seats={seats}
            selectedIds={selection.selectedIds}
            onToggle={toggleSeat}
            hallName={hall.name}
            maxSelected={selection.maxSeats}
            readOnly={salesClosed}
          />
          <SeatLegend />
          <AccessibilityNotice />
        </section>
        {!salesClosed && (
          <SelectionSummary
            screeningId={screening.id}
            movieTitle={movie.title}
            ageRating={movie.ageRating}
            seats={selectedSeats}
            lonelySeats={selection.lonelySeats}
            prices={screening.prices}
            childMaxAge={screening.childMaxAge}
            ticketTypes={types}
            onTicketTypesChange={selection.changeTicketTypes}
            wheelchairSpaces={wheelchairSpaces}
            wheelchairAvailable={screening.wheelchairSpaces.available}
            onWheelchairSpacesChange={selection.setWheelchairSpaces}
            onHold={holdSeats}
            submitting={hold.submitting}
            fieldErrors={hold.fieldErrors}
            alert={hold.alert}
          />
        )}
      </div>
    </div>
  );
}

function ScreeningPage() {
  const { id } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();

  const seatMap = useScreeningSeats(id);
  const apiCity = seatMap.isLoading ? undefined : seatMap.data?.screening.theatre.city;
  const urlCity = searchParams.get("city");

  useEffect(() => {
    if (apiCity && urlCity !== apiCity) {
      setSearchParams({ city: apiCity }, { replace: true });
    }
  }, [apiCity, urlCity, setSearchParams]);

  if (seatMap.isLoading) {
    return (
      <div className={CONTAINER_CLASSES}>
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

    if (isNotFound) {
      return (
        <StateMessage title="Screening not found" headingAs="h1">
          <p className="text-white/75">
            This screening is not available. It may have been removed from the
            programme.
          </p>
          <Link to="/" className={TEXT_LINK_CLASSES}>
            Back to the home page →
          </Link>
        </StateMessage>
      );
    }

    return (
      <StateMessage title="We couldn’t load the seats" headingAs="h1" role="alert">
        <p className="text-white/75">
          Something went wrong on our side or your connection dropped. Please
          try again in a moment.
        </p>
        <button
          type="button"
          onClick={seatMap.retry}
          className="rounded-full bg-rio-gold px-6 py-2 font-semibold text-rio-black transition-colors hover:bg-rio-gold-light"
        >
          Try again
        </button>
      </StateMessage>
    );
  }

  return (
    <SeatSelection
      key={seatMap.requestKey}
      initialData={seatMap.data}
      initialLoadedAt={seatMap.loadedAt}
    />
  );
}

export default ScreeningPage;
