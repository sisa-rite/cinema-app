import { Link, useSearchParams } from "react-router-dom";
import { THEATRES, findTheatre } from "../config/theatres.js";

function Footer() {
  const [searchParams] = useSearchParams();
  // The form starts on the theatre chosen with the city switcher, if there is one.
  const city = findTheatre(searchParams.get("city"))?.city;
  const privateScreeningPath = city ? `/private-screening?city=${city}` : "/private-screening";

  return (
    <footer className="border-t border-rio-gold/30 bg-rio-surface">
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
        <ul className="grid gap-8 sm:grid-cols-2">
          {THEATRES.map((theatre) => (
            <li key={theatre.city}>
              <h2 className="font-display text-lg font-bold tracking-wide text-rio-gold">
                {theatre.name}
              </h2>
              <address className="mt-2 space-y-1 text-sm not-italic text-white/75">
                <p>{theatre.address}</p>
                <p>
                  <a
                    href={`tel:${theatre.phone.replaceAll(" ", "")}`}
                    className="rounded-sm text-rio-gold-light underline-offset-4 hover:underline"
                  >
                    {theatre.phone}
                  </a>
                </p>
              </address>
            </li>
          ))}
        </ul>
        <p className="mt-8 text-sm">
          <Link
            to={privateScreeningPath}
            className="rounded-sm font-semibold text-rio-gold-light underline-offset-4 hover:underline"
          >
            Reserve the whole screening →
          </Link>
        </p>
        <div className="mt-10 flex flex-wrap items-center justify-between gap-4 text-xs text-white/60">
          <p>© 2026 Rio Theatres — family-run cinemas in Oulu and Tampere</p>
          <Link to="/staff/login" className="rounded-sm underline-offset-4 hover:text-rio-gold-light hover:underline">
            Staff login
          </Link>
        </div>
      </div>
    </footer>
  );
}

export default Footer;
