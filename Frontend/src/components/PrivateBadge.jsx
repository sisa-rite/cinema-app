// FR-037: the screening is reserved for a company. The text carries the meaning.
function PrivateBadge({ companyName }) {
  return (
    <span className="rounded-full border border-rio-gold-deep bg-rio-gold-deep/25 px-2.5 py-0.5 text-xs font-semibold break-words text-rio-gold-light">
      Private – {companyName}
    </span>
  );
}

export default PrivateBadge;
