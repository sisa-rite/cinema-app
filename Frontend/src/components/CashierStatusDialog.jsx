import { useEffect, useId, useRef } from "react";

const CONFIRM = "confirm";
const GOLD_BUTTON_CLASSES =
  "rounded-full bg-rio-gold px-6 py-2 text-lg font-semibold text-rio-black transition-colors hover:bg-rio-gold-light";
const SECONDARY_BUTTON_CLASSES =
  "rounded-full border border-rio-gold/60 px-6 py-2 text-lg font-semibold text-rio-gold transition-colors hover:border-rio-gold hover:bg-rio-gold/10";

// Native modal with the openRequest pattern of MarkPaidDialog. Deactivates an active cashier
// or reactivates a deactivated one; "Back" gets focus.
function CashierStatusDialog({ openRequest, cashier, onConfirm }) {
  const titleId = useId();
  const textId = useId();
  const dialogRef = useRef(null);
  const backRef = useRef(null);
  // Starts at the current value so a remount does not reopen an old request.
  const handledRequest = useRef(openRequest);
  const deactivating = cashier?.active ?? true;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (openRequest === handledRequest.current) return;
    handledRequest.current = openRequest;
    if (!dialog.open) {
      dialog.returnValue = "";
      dialog.showModal();
      backRef.current.focus();
    }
  }, [openRequest]);

  // Esc, backdrop click and "Back" all close without the confirm value.
  function handleClose() {
    if (dialogRef.current.returnValue === CONFIRM) onConfirm();
  }

  function handleBackdropClick(event) {
    if (event.target === dialogRef.current) dialogRef.current.close();
  }

  return (
    <dialog
      ref={dialogRef}
      data-testid="cashier-status-dialog"
      aria-labelledby={titleId}
      aria-describedby={textId}
      onClose={handleClose}
      onClick={handleBackdropClick}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-rio-gold/40 bg-rio-surface p-0 text-white shadow-rio-glow backdrop:bg-rio-black/80"
    >
      <div className="space-y-4 p-6">
        <h2 id={titleId} className="font-display text-xl font-bold break-words text-rio-gold">
          {deactivating ? "Deactivate" : "Reactivate"} {cashier?.name}?
        </h2>
        <div id={textId} className="space-y-2 text-white/85">
          <p>
            {deactivating
              ? "A deactivated cashier cannot log in. A session that is already open ends at the next check."
              : "The cashier can log in again with their current password."}
          </p>
          <p className="text-sm text-white/70">
            Cashier accounts are never deleted: payments keep the record of who received the
            money.
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row-reverse sm:justify-start sm:gap-3">
          <button
            type="button"
            onClick={() => dialogRef.current.close(CONFIRM)}
            className={GOLD_BUTTON_CLASSES}
          >
            {deactivating ? "Deactivate" : "Reactivate"}
          </button>
          <button
            ref={backRef}
            type="button"
            onClick={() => dialogRef.current.close()}
            className={SECONDARY_BUTTON_CLASSES}
          >
            Back
          </button>
        </div>
      </div>
    </dialog>
  );
}

export default CashierStatusDialog;
