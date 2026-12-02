// The text carries the status; the colour only repeats it.
function CashierStatusBadge({ active }) {
  return active ? (
    <span className="rounded-full border border-rio-gold/60 bg-rio-gold/15 px-2.5 py-0.5 text-xs font-semibold text-rio-gold">
      Active
    </span>
  ) : (
    <span className="rounded-full border border-white/30 px-2.5 py-0.5 text-xs font-semibold text-white/70">
      Deactivated
    </span>
  );
}

export default CashierStatusBadge;
