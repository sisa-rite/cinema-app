import { useState } from "react";

// FR-011: "Continue" first warns about single empty seats; "Continue anyway" holds for exactly
// this screening and these seats, any change asks again. Spread dialogProps on LonelySeatDialog.
export function useLonelySeatCheck({ screeningId, seats, lonelySeats, onContinue }) {
  // A counter, not a boolean: the dialog closes natively and its close event arrives
  // asynchronously, so a mirrored "open" state could still be true when Continue is clicked again.
  const [dialogRequest, setDialogRequest] = useState(0);
  const selectionKey = `${screeningId}:${seats.map((seat) => seat.id).sort((a, b) => a - b).join(",")}`;
  const [confirmedFor, setConfirmedFor] = useState(null);
  const needsCheck = lonelySeats.length > 0 && confirmedFor !== selectionKey;

  function handleContinue() {
    if (needsCheck) setDialogRequest((n) => n + 1);
    else onContinue();
  }

  function confirm() {
    setConfirmedFor(selectionKey);
    onContinue();
  }

  return {
    handleContinue,
    dialogProps: { openRequest: dialogRequest, seats: lonelySeats, onContinue: confirm },
  };
}
