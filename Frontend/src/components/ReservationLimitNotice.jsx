import { ReservationLimitText } from "./CallTheatre.jsx";

// Information, not an error: a customer can still pay more than 6 tickets right away.
function ReservationLimitNotice({ theatre }) {
  return (
    <p
      role="status"
      data-testid="reservation-limit-notice"
      className="flex items-start gap-3 rounded-lg border border-rio-gold/40 bg-rio-gold/10 px-4 py-3 text-sm text-white/85"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="mt-0.5 size-5 shrink-0 text-rio-gold"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v5M12 8h.01" />
      </svg>
      <span>
        <ReservationLimitText theatre={theatre} />
      </span>
    </p>
  );
}

export default ReservationLimitNotice;
