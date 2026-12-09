import { Link } from "react-router-dom";
import logo from "../assets/rio-logo.webp";
import AccountMenu from "../components/AccountMenu.jsx";
import { THEATRES } from "../config/theatres.js";
import { phoneHref } from "../utils/reservations.js";

function HomePage() {
  return (
    <section className="relative isolate flex min-h-dvh flex-col items-center justify-center overflow-hidden px-4 py-16">
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top,rgb(142_0_11/0.3),transparent_60%),radial-gradient(ellipse_at_center,transparent_55%,rgb(0_0_0/0.8))]"
      />

      <div className="absolute right-4 top-4 z-10 sm:right-6 sm:top-6">
        <AccountMenu />
      </div>

      <h1 className="w-full max-w-xl">
        <span className="rio-logo">
          <span aria-hidden="true" className="rio-logo-glow" />
          <img
            src={logo}
            alt="Rio Theatres — Oulu and Tampere"
            width="800"
            height="606"
            className="relative h-auto w-full"
          />
        </span>
      </h1>

      <h2 className="mt-12 font-display text-xl font-bold uppercase tracking-[0.2em] text-rio-gold-light sm:text-2xl">
        Choose your cinema
      </h2>

      <ul className="mt-8 grid w-full max-w-3xl gap-6 sm:grid-cols-2">
        {THEATRES.map((theatre) => (
          <li key={theatre.city}>
            <Link
              to={`/movies?city=${theatre.city}`}
              className="flex h-full flex-col items-center gap-3 rounded-2xl border border-rio-gold/30 bg-rio-surface/80 px-6 py-8 text-center transition hover:border-rio-gold hover:shadow-rio-glow focus-visible:border-rio-gold focus-visible:shadow-rio-glow"
            >
              <h3 className="font-display text-2xl font-bold text-rio-gold">
                {theatre.name}
              </h3>
              <p className="text-sm text-white/75">{theatre.address}</p>
              <span className="mt-2 text-sm font-semibold uppercase tracking-widest text-rio-gold-light">
                See what’s on →
              </span>
            </Link>
          </li>
        ))}
      </ul>

      <section
        aria-labelledby="private-screening-title"
        className="mt-6 flex w-full max-w-3xl flex-col items-center gap-3 rounded-2xl border border-rio-gold/30 bg-rio-surface/80 px-6 py-8 text-center"
      >
        <h3 id="private-screening-title" className="font-display text-2xl font-bold text-rio-gold">
          Want a whole screening just for you?
        </h3>
        <p className="max-w-xl text-sm text-white/75">
          A company event, a birthday or a school class — reserve the whole screening for your
          group and we will arrange the rest.
        </p>
        <Link
          to="/private-screening"
          className="mt-2 rounded-full bg-rio-gold px-6 py-2.5 font-semibold text-rio-black transition-colors hover:bg-rio-gold-light"
        >
          Fill in the form
        </Link>
        <p className="text-sm text-white/75">
          or call us:{" "}
          {THEATRES.map((theatre, index) => (
            <span key={theatre.city} className="whitespace-nowrap">
              {index > 0 && " · "}
              {theatre.label}{" "}
              <a
                href={phoneHref(theatre.phone)}
                className="rounded-sm font-semibold text-rio-gold-light underline-offset-4 hover:underline"
              >
                {theatre.phone}
              </a>
            </span>
          ))}
        </p>
      </section>
    </section>
  );
}

export default HomePage;
