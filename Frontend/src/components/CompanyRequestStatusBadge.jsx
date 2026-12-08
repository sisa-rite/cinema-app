import { formatDateTime } from "../utils/format.js";

// The text carries the status; the colour only repeats it.
function CompanyRequestStatusBadge({ request }) {
  if (request.status === "new") {
    return (
      <span className="rounded-full border border-rio-gold/60 bg-rio-gold/15 px-2.5 py-0.5 text-xs font-semibold text-rio-gold">
        New
      </span>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="rounded-full border border-white/30 px-2.5 py-0.5 text-xs font-semibold text-white/70">
        Handled
      </span>
      {request.handledAt && (
        <span className="text-xs text-white/60">{formatDateTime(request.handledAt)}</span>
      )}
    </span>
  );
}

export default CompanyRequestStatusBadge;
