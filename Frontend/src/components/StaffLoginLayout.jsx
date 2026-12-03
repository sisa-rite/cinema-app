import { Link } from "react-router-dom";
import logo from "../assets/rio-logo.webp";

// Staff login pages stand apart from the customer site: logo only, no city switcher or
// account menu. The logo leads back to the same login page.
function StaffLoginLayout({ logoPath, logoLabel, children }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b border-rio-gold/20 bg-rio-black">
        <div className="mx-auto flex max-w-7xl items-center px-4 py-2 sm:px-6">
          <Link to={logoPath} className="shrink-0 rounded-md">
            <img src={logo} alt={logoLabel} width="800" height="606" className="h-12 w-auto" />
          </Link>
        </div>
      </header>
      <main className="flex-1">{children}</main>
    </div>
  );
}

export default StaffLoginLayout;
