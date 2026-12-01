import { Navigate, useLocation } from "react-router-dom";
import StateMessage from "../components/StateMessage.jsx";
import { loginPathWithRedirect } from "./areas.js";
import { useAuth } from "./useAuth.js";

// Navigation guard only: the server still checks the role on every protected API call.
// A session only ever holds a user of its area's role, so no role check is needed here.
function RequireArea({ area, children }) {
  const { status } = useAuth(area);
  const { pathname, search } = useLocation();

  if (status === "loading") {
    return <StateMessage title="Checking your login…" role="status" />;
  }

  if (status === "anonymous") {
    return <Navigate to={loginPathWithRedirect(area, `${pathname}${search}`)} replace />;
  }

  return children;
}

export default RequireArea;
