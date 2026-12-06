import { phoneHref, RESERVATION_LIMIT } from "../utils/reservations.js";

const TEXT_LINK_CLASSES =
  "rounded-sm font-semibold text-rio-gold underline-offset-4 hover:underline";

// The theatre's phone number, for customers who need more than the reservation limit.
function CallTheatre({ theatre, children }) {
  if (!theatre) return <>{children}.</>;
  return (
    <>
      {children}:{" "}
      <a href={phoneHref(theatre.phone)} className={`whitespace-nowrap ${TEXT_LINK_CLASSES}`}>
        {theatre.phone}
      </a>
    </>
  );
}

// BR-011: more than RESERVATION_LIMIT tickets can be paid right away or reserved by phone.
export function ReservationLimitText({ theatre, atCheckout = false }) {
  return (
    <CallTheatre theatre={theatre}>
      Want to reserve more than {RESERVATION_LIMIT} seats? Pay right away{atCheckout ? "" : " at checkout"}, or call
      us to reserve them
    </CallTheatre>
  );
}

export default CallTheatre;
