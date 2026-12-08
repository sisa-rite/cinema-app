import { useEffect, useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { getCompanyRequests } from "../api/adminCompanyRequests.js";
import StaffHeader from "./StaffHeader.jsx";

const REQUESTS_PATH = "/admin/company-requests";
const NAV_ITEMS = [
  { to: "/admin/screenings", label: "Screenings" },
  { to: "/admin/halls", label: "Halls" },
  { to: "/admin/movies", label: "Movies" },
  { to: "/admin/cashiers", label: "Cashiers" },
  { to: REQUESTS_PATH, label: "Requests" },
];

// Number of new company requests for the nav badge. The requests page reports changes through
// the outlet context, so its own load and status changes win over this first load.
function useNewRequestCount() {
  const [count, setCount] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    getCompanyRequests({ signal: controller.signal })
      .then((requests) => {
        const newCount = requests.filter((request) => request.status === "new").length;
        setCount((current) => current ?? newCount);
      })
      // The badge is optional: without it the nav works as before.
      .catch(() => {});
    return () => controller.abort();
  }, []);

  return [count, setCount];
}

function AdminLayout() {
  const [newRequestCount, setNewRequestCount] = useNewRequestCount();

  return (
    <div className="flex min-h-dvh flex-col">
      <StaffHeader area="admin" homePath="/admin" title="Rio Theatres — Admin">
        <nav aria-label="Admin">
          <ul className="flex flex-wrap gap-2">
            {NAV_ITEMS.map(({ to, label }) => (
              <li key={to}>
                <NavLink
                  to={to}
                  className="flex items-center gap-2 rounded-full border border-rio-gold/40 px-4 py-1.5 text-sm font-semibold text-rio-gold-light transition-colors hover:border-rio-gold hover:text-rio-gold aria-[current=page]:border-rio-gold aria-[current=page]:bg-rio-gold aria-[current=page]:text-rio-black"
                >
                  {label}
                  {to === REQUESTS_PATH && newRequestCount > 0 && (
                    <span
                      data-testid="new-requests-badge"
                      className="rounded-full bg-rio-red px-2 text-xs leading-5 text-white"
                    >
                      {newRequestCount}
                      <span className="sr-only"> new</span>
                    </span>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </StaffHeader>
      <main className="flex-1">
        <Outlet context={{ setNewRequestCount }} />
      </main>
    </div>
  );
}

export default AdminLayout;
