import { useEffect, useId, useRef, useState } from "react";

const COMPANY_NAME_MAX = 100;
const GOLD_BUTTON_CLASSES =
  "rounded-full bg-rio-gold px-6 py-2.5 font-semibold text-rio-black transition-colors hover:bg-rio-gold-light disabled:cursor-wait disabled:opacity-50";
const SECONDARY_BUTTON_CLASSES =
  "rounded-full border border-rio-gold/60 px-6 py-2.5 font-semibold text-rio-gold transition-colors hover:border-rio-gold hover:bg-rio-gold/10";
const INPUT_CLASSES =
  "w-full rounded-lg border border-rio-gold/40 bg-rio-black px-3 py-2 text-white focus:border-rio-gold aria-invalid:border-red-400";

function validate(companyName) {
  if (companyName.length < 1) return "Enter the company name";
  if (Array.from(companyName).length > COMPANY_NAME_MAX) {
    return `Use at most ${COMPANY_NAME_MAX} characters`;
  }
  return "";
}

// FR-037: reserve the screening for a company, or change the company of a private one.
// Native modal with the openRequest pattern of MarkPaidDialog. onSave(companyName) saves and
// resolves with null, or with { field } / { alert } messages to show in the dialog.
function PrivateScreeningDialog({ openRequest, companyName = "", onSave }) {
  const titleId = useId();
  const textId = useId();
  const inputId = useId();
  const dialogRef = useRef(null);
  const inputRef = useRef(null);
  const savingRef = useRef(false);
  // Starts at the current value so a remount does not reopen an old request.
  const handledRequest = useRef(openRequest);
  // Keyed by the open request: every opening starts from the current company name, without
  // old messages.
  const [form, setForm] = useState({ request: openRequest, value: companyName, fieldError: "", alert: "" });
  const [saving, setSaving] = useState(false);
  const changing = companyName !== "";
  const { value, fieldError, alert } =
    form.request === openRequest ? form : { value: companyName, fieldError: "", alert: "" };

  function updateForm(changes) {
    setForm((current) => ({
      ...(current.request === openRequest ? current : { value: companyName, fieldError: "", alert: "" }),
      request: openRequest,
      ...changes,
    }));
  }

  useEffect(() => {
    const dialog = dialogRef.current;
    if (openRequest === handledRequest.current) return;
    handledRequest.current = openRequest;
    if (!dialog.open) {
      dialog.showModal();
      inputRef.current.focus();
    }
  }, [openRequest]);

  function handleBackdropClick(event) {
    if (event.target === dialogRef.current && !savingRef.current) dialogRef.current.close();
  }

  function handleCancel(event) {
    if (savingRef.current) event.preventDefault();
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (savingRef.current) return;
    const trimmed = value.trim();
    const error = validate(trimmed);
    updateForm({ fieldError: error, alert: "" });
    if (error) {
      inputRef.current.focus();
      return;
    }

    savingRef.current = true;
    setSaving(true);
    const result = await onSave(trimmed);
    savingRef.current = false;
    setSaving(false);
    if (!result) {
      dialogRef.current.close();
      return;
    }
    updateForm({ fieldError: result.field ?? "", alert: result.alert ?? "" });
    if (result.field) inputRef.current.focus();
  }

  const errorId = `${inputId}-error`;

  return (
    <dialog
      ref={dialogRef}
      data-testid="private-screening-dialog"
      aria-labelledby={titleId}
      aria-describedby={textId}
      onCancel={handleCancel}
      onClick={handleBackdropClick}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-rio-gold/40 bg-rio-surface p-0 text-white shadow-rio-glow backdrop:bg-rio-black/80"
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4 p-6">
        <h2 id={titleId} className="font-display text-xl font-bold text-rio-gold">
          {changing ? "Change company" : "Reserve for a company"}
        </h2>
        <p id={textId} className="text-white/85">
          The screening disappears from the public programme, nobody can buy or reserve tickets
          online and the cashier cannot sell it. This is only possible when the screening has no
          tickets.
        </p>
        {alert && (
          <p
            role="alert"
            className="rounded-lg border border-red-400 bg-rio-red/30 px-4 py-3 text-sm font-semibold text-red-200"
          >
            {alert}
          </p>
        )}
        <div className="space-y-1">
          <label htmlFor={inputId} className="block text-sm font-semibold text-rio-gold-light">
            Company name
          </label>
          <input
            ref={inputRef}
            id={inputId}
            type="text"
            autoComplete="off"
            value={value}
            onChange={(event) => updateForm({ value: event.target.value })}
            aria-invalid={fieldError ? true : undefined}
            aria-describedby={fieldError ? errorId : undefined}
            className={INPUT_CLASSES}
          />
          {fieldError && (
            <p id={errorId} className="text-sm text-red-300">
              {fieldError}
            </p>
          )}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row-reverse sm:justify-start sm:gap-3">
          <button type="submit" disabled={saving} className={GOLD_BUTTON_CLASSES}>
            {saving ? "Saving…" : changing ? "Save company" : "Reserve screening"}
          </button>
          <button
            type="button"
            onClick={() => dialogRef.current.close()}
            disabled={saving}
            className={SECONDARY_BUTTON_CLASSES}
          >
            Back
          </button>
        </div>
      </form>
    </dialog>
  );
}

export default PrivateScreeningDialog;
