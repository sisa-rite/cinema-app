import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getAdminHalls } from "../api/adminScreenings.js";
import StateMessage from "../components/StateMessage.jsx";

const PAGE_TITLE = "Halls — Admin — Rio Theatres";
const DEFAULT_TITLE = "Rio Theatres";
const SKELETON_COUNT = 4;
const GOLD_BUTTON_CLASSES =
  "rounded-full bg-rio-gold px-6 py-2.5 font-semibold text-rio-black transition-colors hover:bg-rio-gold-light disabled:cursor-not-allowed disabled:opacity-50";
const ACTION_CLASSES =
  "inline-block rounded-full border border-rio-gold/50 px-3 py-1 text-sm font-semibold text-rio-gold-light transition-colors hover:border-rio-gold hover:text-rio-gold";

function hallLabel(hall) {
  return `${hall.name}, ${hall.theatre.name}`;
}

function SeatsLink({ hall }) {
  return (
    <Link
      to={`/admin/halls/${hall.id}`}
      aria-label={`Block seats in ${hallLabel(hall)}`}
      className={ACTION_CLASSES}
    >
      Block seats
    </Link>
  );
}

function HallsTable({ halls }) {
  return (
    <table className="hidden w-full text-left text-sm md:table">
      <thead className="text-xs tracking-wide text-white/60 uppercase">
        <tr>
          <th scope="col" className="py-3 pr-4 font-semibold">Theatre</th>
          <th scope="col" className="py-3 pr-4 font-semibold">Hall</th>
          <th scope="col" className="py-3 pr-4 text-right font-semibold">Seats</th>
          <th scope="col" className="py-3 font-semibold">
            <span className="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {halls.map((hall) => (
          <tr key={hall.id} data-testid="hall-row" className="border-t border-rio-gold/15 align-middle">
            <td className="py-3 pr-4 text-white/75">{hall.theatre.name}</td>
            <th scope="row" className="py-3 pr-4 font-semibold text-rio-gold-light">
              {hall.name}
            </th>
            <td className="py-3 pr-4 text-right text-white/75 tabular-nums">{hall.seats}</td>
            <td className="py-3 text-right">
              <SeatsLink hall={hall} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function HallsCards({ halls }) {
  return (
    <ul className="space-y-3 md:hidden">
      {halls.map((hall) => (
        <li
          key={hall.id}
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rio-gold/20 bg-rio-surface p-4"
        >
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-rio-gold-light">{hall.name}</h2>
            <p className="text-sm text-white/75">
              {hall.theatre.name} · <span className="tabular-nums">{hall.seats}</span> seats
            </p>
          </div>
          <SeatsLink hall={hall} />
        </li>
      ))}
    </ul>
  );
}

function AdminHallsPage() {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState({ key: null, halls: [], failed: false });
  const isLoading = result.key !== attempt;

  useEffect(() => {
    document.title = PAGE_TITLE;
    return () => {
      document.title = DEFAULT_TITLE;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    getAdminHalls({ signal: controller.signal })
      .then((halls) => setResult({ key: attempt, halls, failed: false }))
      .catch(() => {
        if (!controller.signal.aborted) setResult({ key: attempt, halls: [], failed: true });
      });
    return () => controller.abort();
  }, [attempt]);

  let content;
  if (isLoading) {
    content = (
      <>
        <p role="status" className="sr-only">
          Loading halls…
        </p>
        <div aria-hidden="true" className="space-y-3">
          {Array.from({ length: SKELETON_COUNT }, (_, index) => (
            <div key={index} className="h-14 rounded-xl bg-white/10 motion-safe:animate-pulse" />
          ))}
        </div>
      </>
    );
  } else if (result.failed) {
    content = (
      <StateMessage title="We couldn’t load the halls" role="alert">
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
    content = (
      <>
        <HallsTable halls={result.halls} />
        <HallsCards halls={result.halls} />
        <p className="mt-4 text-sm text-white/70">Blocked seats are not counted.</p>
      </>
    );
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      <h1 className="font-display text-3xl font-bold text-rio-gold sm:text-4xl">Halls</h1>
      <p className="mt-3 text-white/75">
        Hall layouts are fixed. Open a hall to block seats that must not be sold, for example
        broken ones.
      </p>
      <div className="mt-8">{content}</div>
    </div>
  );
}

export default AdminHallsPage;
