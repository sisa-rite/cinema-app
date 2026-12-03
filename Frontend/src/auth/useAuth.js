import { useContext } from "react";
import { AuthContext } from "./AuthContext.js";

// The session of one area: "customer", "cashier" or "admin".
export function useAuth(area) {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error("useAuth must be used inside AuthProvider.");
  if (!auth[area]) throw new Error(`Unknown auth area "${area}".`);
  return auth[area];
}
