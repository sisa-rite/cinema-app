import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { getHallSeats, saveBlockedSeats } from "../api/adminHalls.js";
import SeatLegend from "../components/SeatLegend.jsx";
import SeatMap from "../components/SeatMap.jsx";
import StateMessage from "../components/StateMessage.jsx";
import Toast from "../components/Toast.jsx";
import { seatLabels } from "../utils/seats.js";

const PAGE_TITLE = "Hall seats — Admin — Rio Theatres";
const DEFAULT_TITLE = "Rio Theatres";
const NOT_FOUND_CODES = ["HALL_NOT_FOUND", "INVALID_ID"];
const HAS_TICKETS_MESSAGE =
  "These seats have tickets for upcoming screenings and cannot be blocked";
const SAVE_ERROR_MESSAGE = "The changes could not be saved. Please try again.";
const GOLD_BUTTON_CLASSES =
  "rounded-full bg-rio-gold px-6 py-2.5 font-semibold text-rio-black transition-colors hover:bg-rio-gold-light disabled:cursor-not-allowed disabled:opacity-50";
const OUTLINE_BUTTON_CLASSES =
  "rounded-full border border-rio-gold/50 px-6 py-2.5 font-semibold text-rio-gold-light transition-colors hover:border-rio-gold hover:text-rio-gold disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-rio-gold/50 disabled:hover:text-rio-gold-light";
const TEXT_LINK_CLASSES =
  "rounded-sm font-semibold text-rio-gold underline-offset-4 hover:underline";
const LEGEND = [
  { state: "available", label: "Normal" },
  { state: "blocked", label: "Blocked" },
  { state: "owner", label: "Owner’s seat (cannot be blocked)" },
];

function blockedIdsOf(seats) {
  return new Set(seats.filter(({ type }) => type === "blocked").map(({ id }) => id));
}

function countChanges(saved, draft) {
  let count = 0;
  for (const id of draft) if (!saved.has(id)) count += 1;
  for (const id of saved) if (!draft.has(id)) count += 1;
  return count;
}

function BackLink() {
  return (
    <Link to="/admin/halls" className={TEXT_LINK_CLASSES}>
      ← All halls
    </Link>
  );
}

function AdminHallSeatsPage() {
  const { id } = useParams();
  const [attempt, setAttempt] = useState(0);
  // data = { hall, seats } from the API; draft = the blocked seat IDs shown on the map.
  const [result, setResult] = useState({ key: null, data: null, error: null });
  const [draft, setDraft] = useState(new Set());
  const [conflictIds, setConflictIds] = useState([]);
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState("");
  const dismissToast = useCallback(() => setToast(""), []);
  const loadKey = `${id}#${attempt}`;
  const isLoading = result.key !== loadKey;

  const seats = result.data?.seats ?? [];
  const saved = blockedIdsOf(seats);
  const changes = isLoading ? 0 : countChanges(saved, draft);

  useEffect(() => {
    document.title = PAGE_TITLE;
    return () => {
      document.title = DEFAULT_TITLE;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    getHallSeats(id, { signal: controller.signal })
      .then((data) => {
        setResult({ key: loadKey, data, error: null });
        setDraft(blockedIdsOf(data.seats));
        setConflictIds([]);
        setSaveError("");
      })
      .catch((error) => {
        if (!controller.signal.aborted) setResult({ key: loadKey, data: null, error });
      });
    return () => controller.abort();
  }, [id, loadKey]);

  // The browser's own "Leave site?" dialog; in-app navigation is not guarded.
  useEffect(() => {
    if (changes === 0) return undefined;
    const warn = (event) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changes]);

  function toggleSeat(seatId) {
    setDraft((current) => {
      const next = new Set(current);
      if (next.has(seatId)) next.delete(seatId);
      else next.add(seatId);
      return next;
    });
    // An unblocked seat no longer conflicts.
    setConflictIds((current) => current.filter((conflictId) => conflictId !== seatId));
  }

  function reset() {
    setDraft(saved);
    setConflictIds([]);
    setSaveError("");
  }

  async function save() {
    setSaving(true);
    setSaveError("");
    try {
      const data = await saveBlockedSeats(id, [...draft].sort((a, b) => a - b));
      setResult((current) => ({ ...current, data }));
      setDraft(blockedIdsOf(data.seats));
      setConflictIds([]);
      setToast("Changes saved");
    } catch (error) {
      if (error.code === "SEATS_HAVE_TICKETS") {
        const ids = error.details?.seatIds ?? [];
        setConflictIds(ids);
        setSaveError(`${HAS_TICKETS_MESSAGE}: ${seatLabels(seats, ids).join(", ")}.`);
      } else if (error.code === "HALL_NOT_FOUND") {
        setResult((current) => ({ ...current, data: null, error }));
      } else {
        setSaveError(SAVE_ERROR_MESSAGE);
      }
    } finally {
      setSaving(false);
    }
  }

  let content;
  if (isLoading) {
    content = (
      <>
        <p role="status" className="sr-only">
          Loading the hall…
        </p>
        <div aria-hidden="true" className="space-y-4">
          <div className="h-10 w-48 rounded-xl bg-white/10 motion-safe:animate-pulse" />
          <div className="h-96 rounded-2xl bg-white/10 motion-safe:animate-pulse" />
        </div>
      </>
    );
  } else if (result.error && NOT_FOUND_CODES.includes(result.error.code)) {
    content = (
      <StateMessage title="Hall not found" headingAs="h1">
        <p className="text-white/75">This hall does not exist.</p>
        <BackLink />
      </StateMessage>
    );
  } else if (result.error) {
    content = (
      <StateMessage title="We couldn’t load the hall" headingAs="h1" role="alert">
        <p className="text-white/75">
          Something went wrong on our side or your connection dropped. Please try again in a
          moment.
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
  } else {
    const { hall } = result.data;
    const mapSeats = seats.map((seat) => ({
      ...seat,
      state: seat.type === "owner" ? "owner" : draft.has(seat.id) ? "blocked" : "available",
    }));

    content = (
      <>
        <BackLink />
        <h1 className="mt-4 font-display text-3xl font-bold text-rio-gold sm:text-4xl">
          {hall.name}
        </h1>
        <p className="mt-1 text-white/75">{hall.theatre.name}</p>
        <div className="mt-4 max-w-3xl space-y-1 text-sm text-white/75">
          <p>Click a seat to block or unblock it, then save.</p>
          <p>
            Blocked seats cannot be booked in any screening of this hall. Seats with tickets for
            upcoming screenings can only be blocked after those screenings.
          </p>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <p role="status" className="w-full font-semibold text-rio-gold-light sm:mr-auto sm:w-auto">
            {changes === 0
              ? "No unsaved changes"
              : `${changes} unsaved ${changes === 1 ? "change" : "changes"}`}
          </p>
          <button
            type="button"
            onClick={reset}
            disabled={saving || (changes === 0 && conflictIds.length === 0)}
            className={OUTLINE_BUTTON_CLASSES}
          >
            Reset
          </button>
          <button
            type="button"
            onClick={save}
            disabled={saving || changes === 0}
            className={GOLD_BUTTON_CLASSES}
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
        {saveError && (
          <p role="alert" className="mt-3 text-sm text-red-300">
            {saveError}
          </p>
        )}

        <div className="mt-6 sm:rounded-2xl sm:border sm:border-rio-gold/20 sm:bg-rio-surface/60 sm:p-6">
          <SeatMap
            mode="admin"
            seats={mapSeats}
            onToggle={toggleSeat}
            hallName={`${hall.name}, ${hall.theatre.name}`}
            highlightedIds={conflictIds}
          />
          <SeatLegend items={LEGEND} />
          {conflictIds.length > 0 && (
            <p className="mt-3 text-center text-sm text-red-300">
              Seats with a red ring have tickets for upcoming screenings.
            </p>
          )}
        </div>
      </>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      {content}
      <Toast message={toast} onDismiss={dismissToast} />
    </div>
  );
}

export default AdminHallSeatsPage;
