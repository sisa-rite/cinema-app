import { useEffect, useId, useRef } from "react";

const CONTINUE = "continue";
const PRIMARY_BUTTON_CLASSES =
  "rounded-full bg-rio-gold px-6 py-2.5 font-semibold text-rio-black transition-colors hover:bg-rio-gold-light";
const SECONDARY_BUTTON_CLASSES =
  "rounded-full border border-rio-gold/60 px-6 py-2.5 font-semibold text-rio-gold transition-colors hover:border-rio-gold hover:bg-rio-gold/10";

// FR-011: same native modal and openRequest counter as AgeRatingDialog.
// Esc, backdrop click and "Change seats" close without the continue value.
function LonelySeatDialog({ openRequest, seats, onContinue }) {
  const titleId = useId();
  const textId = useId();
  const dialogRef = useRef(null);
  const changeRef = useRef(null);
  // Starts at the current value so a remount does not reopen an old request.
  const handledRequest = useRef(openRequest);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (openRequest === handledRequest.current) return;
    handledRequest.current = openRequest;
    if (!dialog.open) {
      dialog.returnValue = "";
      dialog.showModal();
      changeRef.current.focus();
    }
  }, [openRequest]);

  function handleClose() {
    if (dialogRef.current.returnValue === CONTINUE) onContinue();
  }

  function handleBackdropClick(event) {
    if (event.target === dialogRef.current) dialogRef.current.close();
  }

  return (
    <dialog
      ref={dialogRef}
      data-testid="lonely-seat-warning"
      aria-labelledby={titleId}
      aria-describedby={textId}
      onClose={handleClose}
      onClick={handleBackdropClick}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-rio-gold/40 bg-rio-surface p-0 text-white shadow-rio-glow backdrop:bg-rio-black/80"
    >
      <div className="space-y-4 p-6">
        <h2 id={titleId} className="font-display text-xl font-bold text-rio-gold">
          Please don’t leave single empty seats
        </h2>
        <div id={textId} className="space-y-2 text-white/85">
          <p>
            The screening is filling up. Your selection would leave{" "}
            {seats.length === 1
              ? "a single empty seat that is hard to sell"
              : "single empty seats that are hard to sell"}
            :{" "}
            <span className="font-semibold text-rio-gold-light">
              {seats.map((seat) => `Row ${seat.rowNumber} · Seat ${seat.seatNumber}`).join(", ")}
            </span>
            .
          </p>
          <p>Could you move your seats so that no single seat stays empty? Thank you!</p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row-reverse sm:justify-start sm:gap-3">
          <button
            ref={changeRef}
            type="button"
            onClick={() => dialogRef.current.close()}
            className={PRIMARY_BUTTON_CLASSES}
          >
            Change seats
          </button>
          <button
            type="button"
            onClick={() => dialogRef.current.close(CONTINUE)}
            className={SECONDARY_BUTTON_CLASSES}
          >
            Continue anyway
          </button>
        </div>
      </div>
    </dialog>
  );
}

export default LonelySeatDialog;
