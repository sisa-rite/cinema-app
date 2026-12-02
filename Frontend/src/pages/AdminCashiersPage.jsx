import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { getAdminCashiers, updateCashier } from "../api/adminCashiers.js";
import CashierStatusBadge from "../components/CashierStatusBadge.jsx";
import CashierStatusDialog from "../components/CashierStatusDialog.jsx";
import StateMessage from "../components/StateMessage.jsx";
import Toast from "../components/Toast.jsx";

const PAGE_TITLE = "Cashiers — Admin — Rio Theatres";
const DEFAULT_TITLE = "Rio Theatres";
const SKELETON_COUNT = 4;
const GOLD_BUTTON_CLASSES =
  "rounded-full bg-rio-gold px-6 py-2.5 font-semibold text-rio-black transition-colors hover:bg-rio-gold-light disabled:cursor-not-allowed disabled:opacity-50";
const OUTLINE_BUTTON_CLASSES =
  "rounded-full border border-rio-gold/50 px-4 py-1.5 text-sm font-semibold text-rio-gold-light transition-colors hover:border-rio-gold hover:text-rio-gold disabled:cursor-wait disabled:opacity-50";
const NAME_LINK_CLASSES =
  "rounded-sm font-semibold text-rio-gold-light underline-offset-4 hover:text-rio-gold hover:underline";

// Unique theatres in the order of the list (the API sorts by theatre name).
function theatresFromCashiers(cashiers) {
  const theatres = new Map();
  for (const { theatreId, theatreName } of cashiers) {
    if (!theatres.has(theatreId)) theatres.set(theatreId, { id: theatreId, label: theatreName });
  }
  return [...theatres.values()];
}

function StatusButton({ cashier, status, onRequest }) {
  return (
    <button
      type="button"
      onClick={() => onRequest(cashier)}
      disabled={status?.pending}
      aria-label={`${cashier.active ? "Deactivate" : "Reactivate"} ${cashier.name}`}
      className={OUTLINE_BUTTON_CLASSES}
    >
      {cashier.active ? "Deactivate" : "Reactivate"}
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

function CashierNameLink({ cashier, listSearch }) {
  return (
    <Link
      to={`/admin/cashiers/${cashier.id}`}
      state={{ listSearch }}
      className={`break-words ${NAME_LINK_CLASSES}`}
    >
      {cashier.name}
    </Link>
  );
}

// Deactivated cashiers stay listed but muted; the badge says the status in words.
function mutedClasses(cashier) {
  return cashier.active ? "" : "opacity-60";
}

function CashiersTable({ cashiers, rowStatus, listSearch, onRequest }) {
  return (
    <table className="hidden w-full text-left text-sm md:table">
      <thead className="text-xs uppercase tracking-wide text-white/60">
        <tr>
          <th scope="col" className="py-3 pr-4 font-semibold">Name</th>
          <th scope="col" className="py-3 pr-4 font-semibold">E-mail</th>
          <th scope="col" className="py-3 pr-4 font-semibold">Theatre</th>
          <th scope="col" className="py-3 pr-4 font-semibold">Status</th>
          <th scope="col" className="py-3 font-semibold">
            <span className="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {cashiers.map((cashier) => (
          <tr
            key={cashier.id}
            data-testid="cashier-row"
            className="border-t border-rio-gold/15 align-middle"
          >
            <th scope="row" className={`py-3 pr-4 font-normal ${mutedClasses(cashier)}`}>
              <CashierNameLink cashier={cashier} listSearch={listSearch} />
              <RowError status={rowStatus[cashier.id]} />
            </th>
            <td className={`py-3 pr-4 break-all text-white/75 ${mutedClasses(cashier)}`}>
              {cashier.email}
            </td>
            <td className={`py-3 pr-4 text-white/75 ${mutedClasses(cashier)}`}>
              {cashier.theatreName}
            </td>
            <td className="py-3 pr-4">
              <CashierStatusBadge active={cashier.active} />
            </td>
            <td className="py-3 text-right">
              <StatusButton
                cashier={cashier}
                status={rowStatus[cashier.id]}
                onRequest={onRequest}
              />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function CashiersCards({ cashiers, rowStatus, listSearch, onRequest }) {
  return (
    <ul className="space-y-3 md:hidden">
      {cashiers.map((cashier) => (
        <li
          key={cashier.id}
          className="space-y-2 rounded-2xl border border-rio-gold/20 bg-rio-surface p-4"
        >
          <div className={`space-y-1 ${mutedClasses(cashier)}`}>
            <h2 className="text-base">
              <CashierNameLink cashier={cashier} listSearch={listSearch} />
            </h2>
            <p className="text-sm break-all text-white/75">{cashier.email}</p>
            <p className="text-sm text-white/75">{cashier.theatreName}</p>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CashierStatusBadge active={cashier.active} />
            <StatusButton cashier={cashier} status={rowStatus[cashier.id]} onRequest={onRequest} />
          </div>
          <RowError status={rowStatus[cashier.id]} />
        </li>
      ))}
    </ul>
  );
}

function AdminCashiersPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const theatreId = searchParams.get("theatreId") ?? "";

  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState({ key: null, cashiers: [], failed: false });
  const [rowStatus, setRowStatus] = useState({});
  const [dialogCashier, setDialogCashier] = useState(null);
  const [openRequest, setOpenRequest] = useState(0);
  const [status, setStatus] = useState(() =>
    location.state?.created ? `Cashier ${location.state.created} created` : "",
  );
  const dismissStatus = useCallback(() => setStatus(""), []);
  const isLoading = result.key !== attempt;

  useEffect(() => {
    document.title = PAGE_TITLE;
    return () => {
      document.title = DEFAULT_TITLE;
    };
  }, []);

  // Show "Cashier … created" once, not again after a reload.
  useEffect(() => {
    if (location.state?.created) {
      navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    }
  }, [location.state, location.pathname, location.search, navigate]);

  useEffect(() => {
    const controller = new AbortController();
    getAdminCashiers({ signal: controller.signal })
      .then((cashiers) => setResult({ key: attempt, cashiers, failed: false }))
      .catch(() => {
        if (!controller.signal.aborted) {
          setResult({ key: attempt, cashiers: [], failed: true });
        }
      });
    return () => controller.abort();
  }, [attempt]);

  function selectTheatre(value) {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value === "") next.delete("theatreId");
        else next.set("theatreId", value);
        return next;
      },
      { replace: true },
    );
  }

  function requestStatusChange(cashier) {
    setDialogCashier(cashier);
    setOpenRequest((count) => count + 1);
  }

  async function changeStatus() {
    const cashier = dialogCashier;
    setRowStatus((current) => ({ ...current, [cashier.id]: { pending: true, error: "" } }));
    try {
      const updated = await updateCashier(cashier.id, { active: !cashier.active });
      setResult((current) => ({
        ...current,
        cashiers: current.cashiers.map((item) => (item.id === updated.id ? updated : item)),
      }));
      setRowStatus((current) => ({ ...current, [cashier.id]: { pending: false, error: "" } }));
      setStatus(`${updated.name} ${updated.active ? "reactivated" : "deactivated"}`);
    } catch {
      setRowStatus((current) => ({
        ...current,
        [cashier.id]: { pending: false, error: "The change could not be saved. Please try again." },
      }));
    }
  }

  const theatres = theatresFromCashiers(result.cashiers);
  const visibleCashiers = theatreId
    ? result.cashiers.filter((cashier) => String(cashier.theatreId) === theatreId)
    : result.cashiers;

  let content;
  if (isLoading) {
    content = (
      <>
        <p role="status" className="sr-only">
          Loading cashiers…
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
      <StateMessage title="We couldn’t load the cashiers" role="alert">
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
  } else if (result.cashiers.length === 0) {
    content = (
      <StateMessage title="No cashiers yet." role="status">
        <Link to="/admin/cashiers/new" className={GOLD_BUTTON_CLASSES}>
          Add cashier
        </Link>
      </StateMessage>
    );
  } else if (visibleCashiers.length === 0) {
    content = <StateMessage title="No cashiers in this theatre." role="status" />;
  } else {
    content = (
      <>
        <CashiersTable
          cashiers={visibleCashiers}
          rowStatus={rowStatus}
          listSearch={location.search}
          onRequest={requestStatusChange}
        />
        <CashiersCards
          cashiers={visibleCashiers}
          rowStatus={rowStatus}
          listSearch={location.search}
          onRequest={requestStatusChange}
        />
      </>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <Toast message={status} onDismiss={dismissStatus} />
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-3xl font-bold text-rio-gold sm:text-4xl">Cashiers</h1>
        <Link
          to="/admin/cashiers/new"
          state={{ listSearch: location.search }}
          className={GOLD_BUTTON_CLASSES}
        >
          Add cashier
        </Link>
      </div>

      {theatres.length > 1 && (
        <fieldset className="mt-6 flex w-fit flex-wrap divide-x divide-rio-gold/50 rounded-lg border border-rio-gold/50">
          <legend className="sr-only">Theatre</legend>
          {[{ id: "", label: "All" }, ...theatres].map((theatre) => (
            <label
              key={theatre.id}
              className="cursor-pointer px-5 py-2 text-sm font-semibold text-rio-gold-light transition-colors first:rounded-l-[7px] last:rounded-r-[7px] hover:bg-rio-gold/10 hover:text-rio-gold has-checked:bg-rio-gold has-checked:text-rio-black has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-rio-gold"
            >
              <input
                type="radio"
                name="cashiers-theatre"
                value={theatre.id}
                checked={theatreId === String(theatre.id)}
                onChange={() => selectTheatre(String(theatre.id))}
                className="sr-only"
              />
              {theatre.label}
            </label>
          ))}
        </fieldset>
      )}

      <div className="mt-8">{content}</div>
      <CashierStatusDialog
        openRequest={openRequest}
        cashier={dialogCashier}
        onConfirm={changeStatus}
      />
    </div>
  );
}

export default AdminCashiersPage;
