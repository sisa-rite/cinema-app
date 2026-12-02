import { useCallback, useRef, useState } from "react";
import { createCashier, updateCashier } from "../api/adminCashiers.js";
import CashierStatusBadge from "./CashierStatusBadge.jsx";
import CashierStatusDialog from "./CashierStatusDialog.jsx";
import Toast from "./Toast.jsx";

// Order of the fields on the page: the first invalid one gets focus.
const FIELD_ORDER = ["name", "email", "password", "theatreId"];
const NAME_MAX = 100;
const PASSWORD_MIN_BYTES = 8;
const PASSWORD_MAX_BYTES = 72;
const GOLD_BUTTON_CLASSES =
  "rounded-full bg-rio-gold px-6 py-2.5 font-semibold text-rio-black transition-colors hover:bg-rio-gold-light disabled:cursor-not-allowed disabled:opacity-50";
const OUTLINE_BUTTON_CLASSES =
  "rounded-full border border-rio-gold/50 px-4 py-1.5 text-sm font-semibold text-rio-gold-light transition-colors hover:border-rio-gold hover:text-rio-gold disabled:cursor-wait disabled:opacity-50";
const INPUT_CLASSES =
  "w-full rounded-lg border border-rio-gold/40 bg-rio-black px-3 py-2 text-white focus:border-rio-gold aria-invalid:border-red-400";
const LABEL_CLASSES = "block text-sm font-semibold text-rio-gold-light";
const ALERT_CLASSES =
  "rounded-lg border border-red-400 bg-rio-red/30 px-4 py-3 text-sm font-semibold text-red-200";

function toValues(cashier) {
  return {
    name: cashier?.name ?? "",
    email: cashier?.email ?? "",
    password: "",
    theatreId: cashier ? String(cashier.theatreId) : "",
  };
}

function toPayload(values, creating) {
  const payload = {
    name: values.name.trim(),
    theatreId: values.theatreId ? Number(values.theatreId) : null,
  };
  if (creating) payload.email = values.email.trim();
  // An empty password on edit means "unchanged".
  if (creating || values.password) payload.password = values.password;
  return payload;
}

function changedFields(payload, cashier) {
  return Object.fromEntries(
    Object.entries(payload).filter(
      ([field, value]) => field === "password" || value !== cashier[field],
    ),
  );
}

// Mirrors the validation table in docs/api.md; the server stays the real check (also of the
// e-mail format).
function validate(payload, creating) {
  const errors = {};
  if (payload.name.length < 1) errors.name = "Enter a name";
  else if (payload.name.length > NAME_MAX) errors.name = `Use at most ${NAME_MAX} characters`;

  if (creating && payload.email.length < 1) errors.email = "Enter an e-mail";

  if (payload.password !== undefined) {
    const bytes = new TextEncoder().encode(payload.password).length;
    if (bytes < PASSWORD_MIN_BYTES) errors.password = "Use at least 8 characters";
    else if (bytes > PASSWORD_MAX_BYTES) errors.password = "The password is too long";
  }
  if (payload.theatreId === null) errors.theatreId = "Choose a theatre";
  return errors;
}

function fieldId(name) {
  return `cashier-${name}`;
}

function focusFirstInvalid(errors) {
  const first = FIELD_ORDER.find((field) => errors[field]);
  if (first) document.getElementById(fieldId(first))?.focus();
}

function FieldError({ name, errors }) {
  if (!errors[name]) return null;
  return (
    <p id={`${fieldId(name)}-error`} className="text-sm text-red-300">
      {errors[name]}
    </p>
  );
}

function errorProps(name, errors, extraDescribedBy) {
  const describedBy = [errors[name] && `${fieldId(name)}-error`, extraDescribedBy]
    .filter(Boolean)
    .join(" ");
  return {
    id: fieldId(name),
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": describedBy || undefined,
  };
}

// Deactivate / reactivate from the edit page. It is saved on its own, so unsaved field
// changes in the form stay as they are.
function AccountStatus({ cashier, onChanged }) {
  const [openRequest, setOpenRequest] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function changeStatus() {
    setPending(true);
    setError("");
    try {
      const updated = await updateCashier(cashier.id, { active: !cashier.active });
      onChanged(updated);
    } catch (changeError) {
      if (changeError.code === "USER_NOT_FOUND") {
        onChanged(null);
        return;
      }
      setError("The change could not be saved. Please try again.");
    }
    setPending(false);
  }

  return (
    <section aria-labelledby="cashier-status-heading" className="space-y-3">
      <h2 id="cashier-status-heading" className={LABEL_CLASSES}>
        Account status
      </h2>
      <div className="flex flex-wrap items-center gap-3">
        <CashierStatusBadge active={cashier.active} />
        <button
          type="button"
          onClick={() => setOpenRequest((count) => count + 1)}
          disabled={pending}
          className={OUTLINE_BUTTON_CLASSES}
        >
          {cashier.active ? "Deactivate" : "Reactivate"}
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-300">
          {error}
        </p>
      )}
      <CashierStatusDialog openRequest={openRequest} cashier={cashier} onConfirm={changeStatus} />
    </section>
  );
}

function CashierForm({ cashier = null, theatres, onCreated, onSaved, onNotFound }) {
  const creating = cashier === null;
  const [values, setValues] = useState(() => toValues(cashier));
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState({});
  const [alert, setAlert] = useState("");
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const dismissStatus = useCallback(() => setStatus(""), []);

  const payload = toPayload(values, creating);
  const changes = creating ? payload : changedFields(payload, cashier);
  const hasChanges = Object.keys(changes).length > 0;

  function setField(name, value) {
    setValues((current) => ({ ...current, [name]: value }));
    setStatus("");
  }

  function handleStatusChanged(updated) {
    if (!updated) {
      onNotFound();
      return;
    }
    setStatus(updated.active ? "Cashier reactivated" : "Cashier deactivated");
    onSaved(updated);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (savingRef.current || !hasChanges) return;

    setAlert("");
    setStatus("");
    const clientErrors = validate(payload, creating);
    setErrors(clientErrors);
    if (Object.keys(clientErrors).length > 0) {
      focusFirstInvalid(clientErrors);
      return;
    }

    savingRef.current = true;
    setSaving(true);
    try {
      if (creating) {
        onCreated(await createCashier(payload));
        return;
      }
      const updated = await updateCashier(cashier.id, changes);
      setValues(toValues(updated));
      setShowPassword(false);
      setStatus("Changes saved");
      onSaved(updated);
    } catch (error) {
      const fields = error.code === "VALIDATION_ERROR" ? error.details?.fields : null;
      if (fields) {
        setErrors(fields);
        const unknownField = Object.keys(fields).find((field) => !FIELD_ORDER.includes(field));
        if (unknownField) setAlert(fields[unknownField]);
        focusFirstInvalid(fields);
      } else if (error.code === "EMAIL_TAKEN") {
        const emailErrors = { email: "An account with this e-mail already exists." };
        setErrors(emailErrors);
        focusFirstInvalid(emailErrors);
      } else if (error.code === "USER_NOT_FOUND") {
        onNotFound();
        return;
      } else {
        setAlert("The cashier could not be saved. Please try again in a moment.");
      }
    }
    savingRef.current = false;
    setSaving(false);
  }

  return (
    <div className="max-w-3xl space-y-10">
      <Toast message={status} onDismiss={dismissStatus} />
      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        {alert && (
          <p role="alert" className={ALERT_CLASSES}>
            {alert}
          </p>
        )}

        <div className="space-y-1">
          <label htmlFor={fieldId("name")} className={LABEL_CLASSES}>
            Name
          </label>
          <input
            type="text"
            required
            autoComplete="off"
            value={values.name}
            onChange={(event) => setField("name", event.target.value)}
            className={INPUT_CLASSES}
            {...errorProps("name", errors)}
          />
          <FieldError name="name" errors={errors} />
        </div>

        <div className="space-y-1">
          <label htmlFor={fieldId("email")} className={LABEL_CLASSES}>
            E-mail
          </label>
          {creating ? (
            <input
              type="email"
              required
              autoComplete="off"
              value={values.email}
              onChange={(event) => setField("email", event.target.value)}
              className={INPUT_CLASSES}
              {...errorProps("email", errors)}
            />
          ) : (
            <input
              type="email"
              readOnly
              value={values.email}
              className={`${INPUT_CLASSES} cursor-default border-white/20 text-white/70`}
              {...errorProps("email", errors, "cashier-email-note")}
            />
          )}
          <FieldError name="email" errors={errors} />
          {!creating && (
            <p id="cashier-email-note" className="text-sm text-white/60">
              The e-mail is the cashier’s login and cannot be changed.
            </p>
          )}
        </div>

        <div className="space-y-1">
          <label htmlFor={fieldId("password")} className={LABEL_CLASSES}>
            {creating ? "Password" : "New password"}
          </label>
          <input
            type={showPassword ? "text" : "password"}
            required={creating}
            autoComplete="new-password"
            value={values.password}
            onChange={(event) => setField("password", event.target.value)}
            className={INPUT_CLASSES}
            {...errorProps("password", errors, "cashier-password-hint")}
          />
          <p id="cashier-password-hint" className="text-sm text-white/70">
            {creating
              ? "At least 8 characters. Tell the password to the cashier."
              : "At least 8 characters. Leave empty to keep the current password."}
          </p>
          <FieldError name="password" errors={errors} />
          <label className="flex items-center gap-2 pt-1 text-sm text-white/75">
            <input
              type="checkbox"
              checked={showPassword}
              onChange={(event) => setShowPassword(event.target.checked)}
              className="accent-rio-gold"
            />
            Show password
          </label>
        </div>

        <div className="space-y-1">
          <label htmlFor={fieldId("theatreId")} className={LABEL_CLASSES}>
            Theatre
          </label>
          <div className="relative">
            <select
              required
              value={values.theatreId}
              onChange={(event) => setField("theatreId", event.target.value)}
              className={`appearance-none pr-10 ${INPUT_CLASSES}`}
              {...errorProps("theatreId", errors)}
            >
              <option value="" disabled>
                Choose a theatre
              </option>
              {theatres.map((theatre) => (
                <option key={theatre.id} value={theatre.id}>
                  {theatre.name}
                </option>
              ))}
            </select>
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="pointer-events-none absolute top-1/2 right-4 size-4 -translate-y-1/2 text-rio-gold-light"
            >
              <path d="M5 7.5l5 5 5-5" />
            </svg>
          </div>
          <FieldError name="theatreId" errors={errors} />
        </div>

        {!creating && (
          <p className="text-sm text-white/60">
            A new password or theatre applies at the cashier’s next login.
          </p>
        )}

        <button
          type="submit"
          disabled={saving || !hasChanges}
          className={`${GOLD_BUTTON_CLASSES} ${saving ? "disabled:cursor-wait" : ""}`}
        >
          {saving ? "Saving…" : creating ? "Create cashier" : "Save changes"}
        </button>
      </form>

      {!creating && <AccountStatus cashier={cashier} onChanged={handleStatusChanged} />}
    </div>
  );
}

export default CashierForm;
