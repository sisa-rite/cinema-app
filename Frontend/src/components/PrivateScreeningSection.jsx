import { useState } from "react";
import { makeScreeningPrivate, releasePrivateScreening } from "../api/adminScreenings.js";
import PrivateBadge from "./PrivateBadge.jsx";
import PrivateScreeningDialog from "./PrivateScreeningDialog.jsx";
import ReleasePrivateScreeningDialog from "./ReleasePrivateScreeningDialog.jsx";

const STARTED_MESSAGE = "This screening has already started.";
const OUTLINE_BUTTON_CLASSES =
  "rounded-full border border-rio-gold/50 px-4 py-1.5 text-sm font-semibold text-rio-gold-light transition-colors hover:border-rio-gold hover:text-rio-gold disabled:cursor-wait disabled:opacity-50";
const LABEL_CLASSES = "block text-sm font-semibold text-rio-gold-light";

function ticketsText(count) {
  return count === 1 ? "1 ticket" : `${count} tickets`;
}

// Messages for a failed PUT: { field } goes under the company name, { alert } above it.
function saveErrorMessage(error) {
  switch (error.code) {
    case "SCREENING_HAS_TICKETS":
      return {
        alert: `This screening already has ${ticketsText(error.details?.ticketCount ?? 0)} and cannot be made private.`,
      };
    case "SALES_CLOSED":
      return { alert: STARTED_MESSAGE };
    case "VALIDATION_ERROR":
      if (error.details?.fields?.companyName) return { field: error.details.fields.companyName };
      break;
    case "SCREENING_NOT_FOUND":
      return { alert: "This screening no longer exists." };
    default:
  }
  return { alert: "The change could not be saved. Please try again in a moment." };
}

// FR-037 on the screening edit page: reserve the whole screening for a company, change the
// company, or release it back to the public programme.
function PrivateScreeningSection({ screening, onChanged }) {
  const [loadedAt] = useState(() => Date.now());
  const [startedByServer, setStartedByServer] = useState(false);
  const [editRequest, setEditRequest] = useState(0);
  const [releaseRequest, setReleaseRequest] = useState(0);
  const [releasing, setReleasing] = useState(false);
  const [releaseError, setReleaseError] = useState("");
  const companyName = screening.privateFor;
  const started = startedByServer || Date.parse(screening.startsAt) <= loadedAt;

  async function save(name) {
    try {
      onChanged(await makeScreeningPrivate(screening.id, name));
      setReleaseError("");
      return null;
    } catch (error) {
      if (error.code === "SALES_CLOSED") setStartedByServer(true);
      return saveErrorMessage(error);
    }
  }

  async function release() {
    setReleasing(true);
    setReleaseError("");
    try {
      onChanged(await releasePrivateScreening(screening.id));
    } catch {
      setReleaseError("The screening could not be released. Please try again in a moment.");
    }
    setReleasing(false);
  }

  return (
    <section
      aria-labelledby="private-screening-heading"
      data-testid="private-screening-section"
      className="max-w-3xl space-y-3 border-t border-rio-gold/20 pt-8"
    >
      <h2 id="private-screening-heading" className={LABEL_CLASSES}>
        Private screening
      </h2>
      {companyName ? (
        <>
          <p className="text-sm text-white/75">
            Reserved for a company: not in the public programme and not for sale online or at the
            cashier.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <PrivateBadge companyName={companyName} />
            {!started && (
              <button
                type="button"
                onClick={() => setEditRequest((count) => count + 1)}
                disabled={releasing}
                className={OUTLINE_BUTTON_CLASSES}
              >
                Change company
              </button>
            )}
            <button
              type="button"
              onClick={() => setReleaseRequest((count) => count + 1)}
              disabled={releasing}
              className={OUTLINE_BUTTON_CLASSES}
            >
              {releasing ? "Releasing…" : "Release"}
            </button>
          </div>
        </>
      ) : started ? (
        <p className="text-sm text-white/75">{STARTED_MESSAGE}</p>
      ) : (
        <>
          <p className="text-sm text-white/75">
            Reserve the whole screening for a company after arranging it with them. Only possible
            when the screening has no tickets.
          </p>
          <button
            type="button"
            onClick={() => setEditRequest((count) => count + 1)}
            className={OUTLINE_BUTTON_CLASSES}
          >
            Reserve for a company
          </button>
        </>
      )}
      {releaseError && (
        <p role="alert" className="text-sm text-red-300">
          {releaseError}
        </p>
      )}
      <PrivateScreeningDialog
        openRequest={editRequest}
        companyName={companyName ?? ""}
        onSave={save}
      />
      <ReleasePrivateScreeningDialog
        openRequest={releaseRequest}
        companyName={companyName}
        onConfirm={release}
      />
    </section>
  );
}

export default PrivateScreeningSection;
