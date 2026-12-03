import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { getAdminCashiers } from "../api/adminCashiers.js";
import { getAdminHalls } from "../api/adminScreenings.js";
import CashierForm from "../components/CashierForm.jsx";
import StateMessage from "../components/StateMessage.jsx";
import { theatresFromHalls } from "../utils/adminScreenings.js";

const ADMIN_TITLE_SUFFIX = "Admin — Rio Theatres";
const DEFAULT_TITLE = "Rio Theatres";
const CONTAINER_CLASSES = "mx-auto max-w-7xl px-4 py-8 sm:px-6";
const H1_CLASSES = "font-display text-3xl font-bold text-rio-gold sm:text-4xl";
const TEXT_LINK_CLASSES =
  "rounded-sm text-sm font-semibold text-rio-gold underline-offset-4 hover:underline";
const GOLD_BUTTON_CLASSES =
  "rounded-full bg-rio-gold px-6 py-2.5 font-semibold text-rio-black transition-colors hover:bg-rio-gold-light";

function useDocumentTitle(title) {
  useEffect(() => {
    if (!title) return undefined;
    document.title = `${title} — ${ADMIN_TITLE_SUFFIX}`;
    return () => {
      document.title = DEFAULT_TITLE;
    };
  }, [title]);
}

// There is no GET by id: the edit page finds the cashier in the list. Theatres come from the
// halls list (no separate theatres endpoint).
function useCashierFormData(id) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState({ key: null, theatres: [], cashier: null, error: null });

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    Promise.all([
      getAdminHalls({ signal }),
      id === undefined ? Promise.resolve(null) : getAdminCashiers({ signal }),
    ])
      .then(([halls, cashiers]) => {
        const cashier = cashiers?.find((item) => String(item.id) === id) ?? null;
        const theatres = theatresFromHalls(halls);
        // A theatre without halls is missing from the halls list; keep the cashier's own.
        if (cashier && !theatres.some((theatre) => theatre.id === cashier.theatreId)) {
          theatres.push({ id: cashier.theatreId, name: cashier.theatreName });
        }
        setResult({ key: attempt, theatres, cashier, error: null });
      })
      .catch((error) => {
        if (!signal.aborted) setResult({ key: attempt, theatres: [], cashier: null, error });
      });
    return () => controller.abort();
  }, [id, attempt]);

  return {
    ...result,
    isLoading: result.key !== attempt,
    retry: () => setAttempt((count) => count + 1),
    setCashier: (cashier) => setResult((current) => ({ ...current, cashier })),
  };
}

function Loading() {
  return (
    <div className={CONTAINER_CLASSES}>
      <p role="status" className="sr-only">
        Loading…
      </p>
      <div aria-hidden="true" className="h-96 max-w-3xl rounded-2xl bg-white/10 motion-safe:animate-pulse" />
    </div>
  );
}

function LoadError({ onRetry, backLink }) {
  return (
    <StateMessage title="We couldn’t load the form" headingAs="h1" role="alert">
      <p className="text-white/75">
        Something went wrong on our side or your connection dropped. Please try again in a moment.
      </p>
      <button type="button" onClick={onRetry} className={GOLD_BUTTON_CLASSES}>
        Try again
      </button>
      {backLink}
    </StateMessage>
  );
}

function NotFound({ backLink }) {
  return (
    <StateMessage title="Cashier not found" headingAs="h1">
      {backLink}
    </StateMessage>
  );
}

function NewCashier({ listSearch, backLink }) {
  const navigate = useNavigate();
  const { theatres, error, isLoading, retry } = useCashierFormData(undefined);
  useDocumentTitle("New cashier");

  if (isLoading) return <Loading />;
  if (error) return <LoadError onRetry={retry} backLink={backLink} />;

  return (
    <div className={CONTAINER_CLASSES}>
      {backLink}
      <h1 className={`mt-4 ${H1_CLASSES}`}>New cashier</h1>
      <div className="mt-8">
        <CashierForm
          theatres={theatres}
          onCreated={(cashier) =>
            navigate(`/admin/cashiers${listSearch}`, { state: { created: cashier.name } })
          }
        />
      </div>
    </div>
  );
}

function EditCashier({ id, backLink }) {
  const { theatres, cashier, error, isLoading, retry, setCashier } = useCashierFormData(id);
  const [notFound, setNotFound] = useState(false);
  useDocumentTitle(isLoading ? null : cashier?.name);

  if (isLoading) return <Loading />;
  if (error) return <LoadError onRetry={retry} backLink={backLink} />;
  if (notFound || !cashier) return <NotFound backLink={backLink} />;

  return (
    <div className={CONTAINER_CLASSES}>
      {backLink}
      <h1 className={`mt-4 break-words ${H1_CLASSES}`}>{cashier.name}</h1>
      <p className="mt-2 text-white/75">{cashier.theatreName}</p>
      <div className="mt-8">
        <CashierForm
          cashier={cashier}
          theatres={theatres}
          onSaved={setCashier}
          onNotFound={() => setNotFound(true)}
        />
      </div>
    </div>
  );
}

function AdminCashierFormPage() {
  const { id } = useParams();
  const { state } = useLocation();
  const listSearch = state?.listSearch ?? "";
  const backLink = (
    <Link to={`/admin/cashiers${listSearch}`} className={TEXT_LINK_CLASSES}>
      ← All cashiers
    </Link>
  );

  if (id === undefined) return <NewCashier listSearch={listSearch} backLink={backLink} />;
  return <EditCashier key={id} id={id} backLink={backLink} />;
}

export default AdminCashierFormPage;
