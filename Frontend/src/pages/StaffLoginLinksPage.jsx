import { useEffect } from "react";
import { Link } from "react-router-dom";
import StaffLoginLayout from "../components/StaffLoginLayout.jsx";

const PAGE_TITLE = "Staff login — Rio Theatres";
const DEFAULT_TITLE = "Rio Theatres";
const LINK_CLASSES =
  "block rounded-full border border-rio-gold/60 px-6 py-2.5 text-center font-semibold text-rio-gold transition-colors hover:border-rio-gold hover:bg-rio-gold/10";

// Cashier and admin have separate logins; this page keeps old /staff/login bookmarks working.
function StaffLoginLinksPage() {
  useEffect(() => {
    document.title = PAGE_TITLE;
    return () => {
      document.title = DEFAULT_TITLE;
    };
  }, []);

  return (
    <StaffLoginLayout logoPath="/staff/login" logoLabel="Rio Theatres — Staff login">
      <div className="mx-auto max-w-sm px-4 py-16">
        <h1 className="font-display text-3xl font-bold text-rio-gold">Staff login</h1>
        <ul className="mt-8 space-y-3">
          <li>
            <Link to="/cashier/login" className={LINK_CLASSES}>
              Cashier login
            </Link>
          </li>
          <li>
            <Link to="/admin/login" className={LINK_CLASSES}>
              Admin login
            </Link>
          </li>
        </ul>
      </div>
    </StaffLoginLayout>
  );
}

export default StaffLoginLinksPage;
