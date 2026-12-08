import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { createCompanyRequest } from "../api/companyRequests.js";
import { getMovie, getMovies } from "../api/movies.js";
import StateMessage from "../components/StateMessage.jsx";
import TextField from "../components/TextField.jsx";
import { THEATRES, findTheatre } from "../config/theatres.js";
import { SCREENING_OR_WISH, WISH_MAX, toPayload, validate } from "../utils/companyRequest.js";
import { formatDayLabel, formatTime } from "../utils/format.js";

const PAGE_TITLE = "Private screening — Rio Theatres";
const DEFAULT_TITLE = "Rio Theatres";
// Order of the fields on the page: the first invalid one gets focus.
const FIELD_ORDER = ["city", "name", "email", "phone", "purpose", "screeningId", "wish"];
const SCREENING_GONE =
  "This screening is no longer available. Choose another one or describe your wish.";
const GOLD_BUTTON_CLASSES =
  "rounded-full bg-rio-gold px-6 py-2.5 font-semibold text-rio-black transition-colors hover:bg-rio-gold-light disabled:cursor-wait disabled:opacity-50";
const TEXT_LINK_CLASSES =
  "rounded-sm font-semibold text-rio-gold underline-offset-4 hover:underline";
const INPUT_CLASSES =
  "w-full rounded-lg border border-rio-gold/40 bg-rio-black px-3 py-2 text-white focus:border-rio-gold aria-invalid:border-red-400 disabled:cursor-not-allowed disabled:opacity-50";
const LABEL_CLASSES = "block text-sm font-semibold text-rio-gold-light";
const ALERT_CLASSES =
  "rounded-lg border border-red-400 bg-rio-red/30 px-4 py-3 text-sm font-semibold text-red-200";

function fieldId(name) {
  return `company-${name}`;
}

// The screening select is disabled until a movie is chosen, the movie select until the
// programme has loaded: the error on screeningId then moves focus to the next usable field.
function focusFirstInvalid(errors) {
  const first = FIELD_ORDER.find((field) => errors[field]);
  if (!first) return;
  const candidates = first === "screeningId" ? ["screeningId", "movieId", "wish"] : [first];
  const element = candidates
    .map((name) => document.getElementById(fieldId(name)))
    .find((candidate) => candidate && !candidate.disabled);
  element?.focus();
}

// Server messages are shown as they are, except the two that name API fields.
function serverErrors(fields, payload) {
  const errors = { ...fields };
  if (errors.city) errors.city = "Choose a theatre";
  if (errors.screeningId) {
    errors.screeningId = payload.screeningId === null ? SCREENING_OR_WISH : SCREENING_GONE;
  }
  return errors;
}

function useDocumentTitle() {
  useEffect(() => {
    document.title = PAGE_TITLE;
    return () => {
      document.title = DEFAULT_TITLE;
    };
  }, []);
}

// The city's programme: movies with upcoming screenings.
function useMovies(city) {
  const [result, setResult] = useState({ city: null, movies: [], error: null });

  useEffect(() => {
    if (!city) return undefined;
    const controller = new AbortController();
    getMovies(city, { signal: controller.signal })
      .then((movies) => setResult({ city, movies, error: null }))
      .catch((error) => {
        if (!controller.signal.aborted) setResult({ city, movies: [], error });
      });
    return () => controller.abort();
  }, [city]);

  const current = Boolean(city) && result.city === city;
  return {
    movies: current ? result.movies : [],
    error: current ? result.error : null,
    isLoading: Boolean(city) && !current,
  };
}

// Upcoming screenings of one movie in the city.
function useScreenings(city, movieId) {
  const key = city && movieId ? `${city}/${movieId}` : null;
  const [result, setResult] = useState({ key: null, screenings: [], error: null });

  useEffect(() => {
    if (!key) return undefined;
    const controller = new AbortController();
    getMovie(movieId, city, { signal: controller.signal })
      .then((movie) => setResult({ key, screenings: movie.screenings, error: null }))
      .catch((error) => {
        if (!controller.signal.aborted) setResult({ key, screenings: [], error });
      });
    return () => controller.abort();
  }, [key, city, movieId]);

  const current = key !== null && result.key === key;
  return {
    screenings: current ? result.screenings : [],
    error: current ? result.error : null,
    isLoading: key !== null && !current,
  };
}

function FieldError({ name, errors }) {
  if (!errors[name]) return null;
  return (
    <p id={`${fieldId(name)}-error`} className="text-sm text-red-300">
      {errors[name]}
    </p>
  );
}

function describedBy(...ids) {
  return ids.filter(Boolean).join(" ") || undefined;
}

function SelectArrow() {
  return (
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
  );
}

function screeningLabel(screening) {
  return `${formatDayLabel(screening.startsAt)}, ${formatTime(screening.startsAt)} · ${screening.hallName}`;
}

function Confirmation({ id }) {
  const headingRef = useRef(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <StateMessage title="Thank you!" headingAs="h1" headingRef={headingRef}>
      <p className="text-white/75">
        Your request number is <strong className="text-white">#{id}</strong>. We will contact you
        by e-mail or phone.
      </p>
      <Link to="/" className={TEXT_LINK_CLASSES}>
        ← Back to home
      </Link>
    </StateMessage>
  );
}

function PrivateScreeningPage() {
  const [searchParams] = useSearchParams();
  const [values, setValues] = useState(() => ({
    city: findTheatre(searchParams.get("city"))?.city ?? "",
    name: "",
    email: "",
    phone: "",
    purpose: "",
    movieId: "",
    screeningId: "",
    wish: "",
  }));
  const [errors, setErrors] = useState({});
  const [alert, setAlert] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [createdId, setCreatedId] = useState(null);
  const submittingRef = useRef(false);
  const programme = useMovies(values.city);
  const screenings = useScreenings(values.city, values.movieId);
  useDocumentTitle();

  if (createdId !== null) return <Confirmation id={createdId} />;

  function setField(name, value) {
    setValues((current) => ({ ...current, [name]: value }));
  }

  // Movies and screenings belong to one theatre: a new choice clears what depends on it.
  function setCity(city) {
    setValues((current) => ({ ...current, city, movieId: "", screeningId: "" }));
  }

  function setMovie(movieId) {
    setValues((current) => ({ ...current, movieId, screeningId: "" }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submittingRef.current) return;

    setAlert("");
    const payload = toPayload(values);
    const clientErrors = validate(payload);
    setErrors(clientErrors);
    if (Object.keys(clientErrors).length > 0) {
      focusFirstInvalid(clientErrors);
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const created = await createCompanyRequest(payload);
      setCreatedId(created.id);
      return;
    } catch (error) {
      const fields = error.code === "VALIDATION_ERROR" ? error.details?.fields : null;
      if (fields) {
        const fieldErrors = serverErrors(fields, payload);
        setErrors(fieldErrors);
        const unknownField = Object.keys(fieldErrors).find((field) => !FIELD_ORDER.includes(field));
        if (unknownField) setAlert(fieldErrors[unknownField]);
        focusFirstInvalid(fieldErrors);
      } else {
        setAlert("The request could not be sent. Please try again in a moment.");
      }
    }
    submittingRef.current = false;
    setSubmitting(false);
  }

  const screeningErrorId = errors.screeningId ? `${fieldId("screeningId")}-error` : null;
  let movieHint = null;
  if (!values.city) movieHint = "Choose a theatre first.";
  else if (programme.isLoading) movieHint = "Loading the programme…";
  else if (programme.error) movieHint = "We couldn’t load the programme. Describe your wish below instead.";
  else if (programme.movies.length === 0) movieHint = "No upcoming screenings. Describe your wish below.";

  return (
    <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
      <h1 className="font-display text-3xl font-bold text-rio-gold sm:text-4xl">
        A whole screening just for you
      </h1>
      <p className="mt-3 text-white/75">
        A company event, a birthday or a school class? Tell us what you have in mind and we will
        contact you to arrange the details. No account is needed.
      </p>

      <form onSubmit={handleSubmit} noValidate className="mt-8 space-y-6">
        {alert && (
          <p role="alert" className={ALERT_CLASSES}>
            {alert}
          </p>
        )}

        <fieldset className="space-y-2">
          <legend className={LABEL_CLASSES}>Theatre</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {THEATRES.map((theatre, index) => (
              <label
                key={theatre.city}
                className="flex cursor-pointer items-center gap-3 rounded-lg border border-rio-gold/40 bg-rio-black px-4 py-3 text-white transition-colors hover:border-rio-gold has-checked:border-rio-gold has-checked:bg-rio-gold/15"
              >
                <input
                  type="radio"
                  name="city"
                  value={theatre.city}
                  id={index === 0 ? fieldId("city") : undefined}
                  checked={values.city === theatre.city}
                  onChange={() => setCity(theatre.city)}
                  aria-invalid={errors.city ? true : undefined}
                  aria-describedby={errors.city ? `${fieldId("city")}-error` : undefined}
                  className="accent-rio-gold"
                />
                {theatre.name}
              </label>
            ))}
          </div>
          <FieldError name="city" errors={errors} />
        </fieldset>

        <TextField
          id={fieldId("name")}
          label="Name or company"
          autoComplete="organization"
          value={values.name}
          onChange={(event) => setField("name", event.target.value)}
          error={errors.name}
        />

        <TextField
          id={fieldId("email")}
          label="E-mail"
          type="email"
          autoComplete="email"
          value={values.email}
          onChange={(event) => setField("email", event.target.value)}
          error={errors.email}
        />

        <TextField
          id={fieldId("phone")}
          label="Phone"
          type="tel"
          autoComplete="tel"
          value={values.phone}
          onChange={(event) => setField("phone", event.target.value)}
          error={errors.phone}
        />

        <TextField
          id={fieldId("purpose")}
          label="Purpose (optional)"
          placeholder="e.g. Company Christmas party"
          value={values.purpose}
          onChange={(event) => setField("purpose", event.target.value)}
          error={errors.purpose}
        />

        <fieldset className="space-y-4 rounded-2xl border border-rio-gold/30 bg-rio-surface/80 p-5">
          <legend className="px-2 font-display text-lg font-bold text-rio-gold">
            Which screening?
          </legend>
          <p className="text-sm text-white/75">
            Choose one of the upcoming screenings, describe your wish, or both.
          </p>

          <div className="space-y-1">
            <label htmlFor={fieldId("movieId")} className={LABEL_CLASSES}>
              Movie
            </label>
            <div className="relative">
              <select
                id={fieldId("movieId")}
                value={values.movieId}
                onChange={(event) => setMovie(event.target.value)}
                disabled={programme.movies.length === 0}
                aria-invalid={errors.screeningId ? true : undefined}
                aria-describedby={describedBy(movieHint && `${fieldId("movieId")}-hint`, screeningErrorId)}
                className={`appearance-none pr-10 ${INPUT_CLASSES}`}
              >
                <option value="">Choose a movie</option>
                {programme.movies.map((movie) => (
                  <option key={movie.id} value={movie.id}>
                    {movie.title}
                  </option>
                ))}
              </select>
              <SelectArrow />
            </div>
            {movieHint && (
              <p id={`${fieldId("movieId")}-hint`} className="text-sm text-white/70">
                {movieHint}
              </p>
            )}
          </div>

          <div className="space-y-1">
            <label htmlFor={fieldId("screeningId")} className={LABEL_CLASSES}>
              Screening
            </label>
            <div className="relative">
              <select
                id={fieldId("screeningId")}
                value={values.screeningId}
                onChange={(event) => setField("screeningId", event.target.value)}
                disabled={screenings.screenings.length === 0}
                aria-invalid={errors.screeningId ? true : undefined}
                aria-describedby={screeningErrorId ?? undefined}
                className={`appearance-none pr-10 ${INPUT_CLASSES}`}
              >
                <option value="">
                  {screenings.isLoading ? "Loading screenings…" : "Choose a screening"}
                </option>
                {screenings.screenings.map((screening) => (
                  <option key={screening.id} value={screening.id}>
                    {screeningLabel(screening)}
                  </option>
                ))}
              </select>
              <SelectArrow />
            </div>
            {screenings.error && (
              <p className="text-sm text-white/70">
                We couldn’t load the screenings. Describe your wish below instead.
              </p>
            )}
            <FieldError name="screeningId" errors={errors} />
          </div>

          <div className="space-y-1">
            <label htmlFor={fieldId("wish")} className={LABEL_CLASSES}>
              Or describe your wish
            </label>
            <p id={`${fieldId("wish")}-hint`} className="text-sm text-white/70">
              Planning further ahead, e.g. in 3 months? We can arrange a screening of a film of
              your choice — describe it here.
            </p>
            <textarea
              id={fieldId("wish")}
              rows={4}
              placeholder="Which film and when?"
              value={values.wish}
              onChange={(event) => setField("wish", event.target.value)}
              aria-invalid={errors.wish ? true : undefined}
              aria-describedby={describedBy(
                `${fieldId("wish")}-hint`,
                `${fieldId("wish")}-limit`,
                errors.wish && `${fieldId("wish")}-error`,
              )}
              className={INPUT_CLASSES}
            />
            <p id={`${fieldId("wish")}-limit`} className="text-xs text-white/60">
              At most {WISH_MAX} characters.
            </p>
            <FieldError name="wish" errors={errors} />
          </div>
        </fieldset>

        <button type="submit" disabled={submitting} className={GOLD_BUTTON_CLASSES}>
          {submitting ? "Sending…" : "Send request"}
        </button>
      </form>
    </div>
  );
}

export default PrivateScreeningPage;
