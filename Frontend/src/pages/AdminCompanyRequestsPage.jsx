import { useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { getCompanyRequests, updateCompanyRequest } from "../api/adminCompanyRequests.js";
import CompanyRequestStatusBadge from "../components/CompanyRequestStatusBadge.jsx";
import StateMessage from "../components/StateMessage.jsx";
import { formatDateTime } from "../utils/format.js";
import { phoneHref } from "../utils/reservations.js";

const PAGE_TITLE = "Requests — Admin — Rio Theatres";
const DEFAULT_TITLE = "Rio Theatres";
const SKELETON_COUNT = 4;
const GOLD_BUTTON_CLASSES =
  "rounded-full bg-rio-gold px-6 py-2.5 font-semibold text-rio-black transition-colors hover:bg-rio-gold-light disabled:cursor-not-allowed disabled:opacity-50";
const OUTLINE_BUTTON_CLASSES =
  "whitespace-nowrap rounded-full border border-rio-gold/50 px-4 py-1.5 text-sm font-semibold text-rio-gold-light transition-colors hover:border-rio-gold hover:text-rio-gold disabled:cursor-wait disabled:opacity-50";
const LINK_CLASSES =
  "rounded-sm text-rio-gold-light underline-offset-4 hover:text-rio-gold hover:underline";

function countNew(requests) {
  return requests.filter((request) => request.status === "new").length;
}

function StatusButton({ request, status, onToggle }) {
  const label = request.status === "new" ? "Mark as handled" : "Mark as new";
  return (
    <button
      type="button"
      onClick={() => onToggle(request)}
      disabled={status?.pending}
      aria-label={`${label}: ${request.name}`}
      className={OUTLINE_BUTTON_CLASSES}
    >
      {label}
    </button>
  );
}

function RowError({ status }) {
  if (!status?.error) return null;
  return (
    <p role="alert" className="text-sm text-red-300">
      {status.error}
    </p>
  );
}

function Contact({ request }) {
  return (
    <div className="space-y-0.5">
      <p className="font-semibold break-words text-white">{request.name}</p>
      <p className="break-all">
        <a href={`mailto:${request.email}`} className={LINK_CLASSES}>
          {request.email}
        </a>
      </p>
      <p>
        <a href={phoneHref(request.phone)} className={`whitespace-nowrap ${LINK_CLASSES}`}>
          {request.phone}
        </a>
      </p>
      {request.purpose && <p className="break-words text-white/75">{request.purpose}</p>}
    </div>
  );
}

// The selected screening and/or the free-text wish; a deleted screening leaves neither.
function Wanted({ request }) {
  const { screening, wish } = request;
  return (
    <div className="space-y-2">
      {screening && (
        <p>
          <Link to={`/admin/screenings/${screening.id}`} className={`font-semibold ${LINK_CLASSES}`}>
            {screening.movie.title}
          </Link>
          <span className="block text-white/75">
            {formatDateTime(screening.startsAt)} · {screening.hall.name}
          </span>
        </p>
      )}
      {!screening && !wish && <p className="text-white/60 italic">Screening deleted</p>}
      {wish && (
        <p className="break-words whitespace-pre-line text-white/75">
          <span className="font-semibold text-white">Wish: </span>
          {wish}
        </p>
      )}
    </div>
  );
}

function RequestsTable({ requests, rowStatus, onToggle }) {
  return (
    <table className="hidden w-full text-left text-sm md:table">
      <thead className="text-xs uppercase tracking-wide text-white/60">
        <tr>
          <th scope="col" className="py-3 pr-4 font-semibold">Received</th>
          <th scope="col" className="py-3 pr-4 font-semibold">Theatre</th>
          <th scope="col" className="py-3 pr-4 font-semibold">Contact</th>
          <th scope="col" className="py-3 pr-4 font-semibold">Screening or wish</th>
          <th scope="col" className="py-3 font-semibold">
            <span className="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {requests.map((request) => (
          <tr
            key={request.id}
            data-testid="company-request-row"
            className="border-t border-rio-gold/15 align-top"
          >
            <th scope="row" className="space-y-1 py-3 pr-4 font-normal">
              <p className="whitespace-nowrap text-white">{formatDateTime(request.createdAt)}</p>
              <CompanyRequestStatusBadge request={request} />
            </th>
            <td className="py-3 pr-4 text-white/75">{request.theatre.name}</td>
            <td className="py-3 pr-4">
              <Contact request={request} />
            </td>
            <td className="max-w-md py-3 pr-4">
              <Wanted request={request} />
            </td>
            <td className="space-y-1 py-3 text-right">
              <StatusButton request={request} status={rowStatus[request.id]} onToggle={onToggle} />
              <RowError status={rowStatus[request.id]} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function RequestsCards({ requests, rowStatus, onToggle }) {
  return (
    <ul className="space-y-3 md:hidden">
      {requests.map((request) => (
        <li
          key={request.id}
          className="space-y-3 rounded-2xl border border-rio-gold/20 bg-rio-surface p-4 text-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CompanyRequestStatusBadge request={request} />
            <span className="text-white/60">{formatDateTime(request.createdAt)}</span>
          </div>
          <p className="text-white/75">{request.theatre.name}</p>
          <Contact request={request} />
          <Wanted request={request} />
          <StatusButton request={request} status={rowStatus[request.id]} onToggle={onToggle} />
          <RowError status={rowStatus[request.id]} />
        </li>
      ))}
    </ul>
  );
}

function AdminCompanyRequestsPage() {
  const { setNewRequestCount } = useOutletContext();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState({ key: null, requests: [], failed: false });
  const [rowStatus, setRowStatus] = useState({});
  const isLoading = result.key !== attempt;

  useEffect(() => {
    document.title = PAGE_TITLE;
    return () => {
      document.title = DEFAULT_TITLE;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    getCompanyRequests({ signal: controller.signal })
      .then((requests) => setResult({ key: attempt, requests, failed: false }))
      .catch(() => {
        if (!controller.signal.aborted) {
          setResult({ key: attempt, requests: [], failed: true });
        }
      });
    return () => controller.abort();
  }, [attempt]);

  // Keeps the nav badge in step with the list.
  useEffect(() => {
    if (result.key !== null && !result.failed) setNewRequestCount(countNew(result.requests));
  }, [result, setNewRequestCount]);

  // The row is updated in place; it moves to its sorted position on the next load.
  async function toggleStatus(request) {
    const status = request.status === "new" ? "handled" : "new";
    setRowStatus((current) => ({ ...current, [request.id]: { pending: true, error: "" } }));
    try {
      const updated = await updateCompanyRequest(request.id, status);
      setResult((current) => ({
        ...current,
        requests: current.requests.map((item) => (item.id === updated.id ? updated : item)),
      }));
      setRowStatus((current) => ({ ...current, [request.id]: { pending: false, error: "" } }));
    } catch {
      setRowStatus((current) => ({
        ...current,
        [request.id]: { pending: false, error: "The change could not be saved. Please try again." },
      }));
    }
  }

  let content;
  if (isLoading) {
    content = (
      <>
        <p role="status" className="sr-only">
          Loading requests…
        </p>
        <div aria-hidden="true" className="space-y-3">
          {Array.from({ length: SKELETON_COUNT }, (_, index) => (
            <div key={index} className="h-24 rounded-xl bg-white/10 motion-safe:animate-pulse" />
          ))}
        </div>
      </>
    );
  } else if (result.failed) {
    content = (
      <StateMessage title="We couldn’t load the requests" role="alert">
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
  } else if (result.requests.length === 0) {
    content = <StateMessage title="No requests yet." role="status" />;
  } else {
    content = (
      <>
        <RequestsTable requests={result.requests} rowStatus={rowStatus} onToggle={toggleStatus} />
        <RequestsCards requests={result.requests} rowStatus={rowStatus} onToggle={toggleStatus} />
      </>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <h1 className="font-display text-3xl font-bold text-rio-gold sm:text-4xl">Requests</h1>
      <p className="mt-2 max-w-2xl text-white/75">
        Requests for a whole screening. Contact the customer by e-mail or phone, then mark the
        request as handled.
      </p>
      <div className="mt-8">{content}</div>
    </div>
  );
}

export default AdminCompanyRequestsPage;
