// FR-010: shown on every screening page, whether or not sales are open.
function AccessibilityNotice() {
  return (
    <p
      role="note"
      data-testid="accessibility-notice"
      className="mx-auto flex max-w-xl items-start gap-3 rounded-lg border border-rio-gold/40 bg-rio-gold/10 px-4 py-3 text-sm text-white/85"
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
        This venue is not barrier-free. Wheelchair spaces are only in the ground row in front of
        row 1 and have no seat number.
      </span>
    </p>
  );
}

export default AccessibilityNotice;
