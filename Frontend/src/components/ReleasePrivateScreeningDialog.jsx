import { useEffect, useId, useRef } from "react";

const CONFIRM = "confirm";
const GOLD_BUTTON_CLASSES =
  "rounded-full bg-rio-gold px-6 py-2.5 font-semibold text-rio-black transition-colors hover:bg-rio-gold-light";
const SECONDARY_BUTTON_CLASSES =
  "rounded-full border border-rio-gold/60 px-6 py-2.5 font-semibold text-rio-gold transition-colors hover:border-rio-gold hover:bg-rio-gold/10";

// Native modal with the openRequest pattern of MarkPaidDialog; "Back" gets focus because the
// screening goes on sale again right away.
function ReleasePrivateScreeningDialog({ openRequest, companyName, onConfirm }) {
  const titleId = useId();
  const textId = useId();
  const dialogRef = useRef(null);
  const backRef = useRef(null);
  // Starts at the current value so a remount does not reopen an old request.
  const handledRequest = useRef(openRequest);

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
      data-testid="release-private-dialog"
      aria-labelledby={titleId}
      aria-describedby={textId}
      onClose={handleClose}
      onClick={handleBackdropClick}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-rio-gold/40 bg-rio-surface p-0 text-white shadow-rio-glow backdrop:bg-rio-black/80"
    >
      <div className="space-y-4 p-6">
        <h2 id={titleId} className="font-display text-xl font-bold text-rio-gold">
          Release the screening from {companyName}?
        </h2>
        <p id={textId} className="text-white/85">
          The screening becomes public again: if it is published, it is back in the programme and
          tickets can be bought online and at the cashier.
        </p>
        <div className="flex flex-col gap-2 sm:flex-row-reverse sm:justify-start sm:gap-3">
          <button
            type="button"
            onClick={() => dialogRef.current.close(CONFIRM)}
            className={GOLD_BUTTON_CLASSES}
          >
            Release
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

export default ReleasePrivateScreeningDialog;
