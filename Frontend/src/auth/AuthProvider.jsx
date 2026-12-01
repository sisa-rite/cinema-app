import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getMe, login as loginRequest, register as registerRequest } from "../api/auth.js";
import { setUnauthorizedHandler } from "../api/client.js";
import { AREA_NAMES, AREAS, areaForPath, loginPathWithRedirect } from "./areas.js";
import { loadToken, migrateLegacyToken, removeToken, saveToken } from "./token.js";
import { AuthContext } from "./AuthContext.js";

const ANONYMOUS = { user: null, status: "anonymous" };

function initialSessions() {
  migrateLegacyToken();
  return Object.fromEntries(
    AREA_NAMES.map((area) => [area, { user: null, status: loadToken(area) ? "loading" : "anonymous" }]),
  );
}

function wrongRoleError(area) {
  return Object.assign(new Error(`This is not a ${area} account.`), { code: "WRONG_ROLE" });
}

// Three independent sessions (customer, cashier, admin): logging in or out of one area never
// touches the others.
function AuthProvider({ children }) {
  const navigate = useNavigate();
  const [sessions, setSessions] = useState(initialSessions);
  // The 401 handler runs outside React and needs the current sessions.
  const sessionsRef = useRef(sessions);

  useEffect(() => {
    sessionsRef.current = sessions;
  }, [sessions]);

  const setSession = useCallback((area, update) => {
    setSessions((current) => ({
      ...current,
      [area]: typeof update === "function" ? update(current[area]) : update,
    }));
  }, []);

  const clearSession = useCallback(
    (area) => {
      removeToken(area);
      setSession(area, ANONYMOUS);
    },
    [setSession],
  );

  // A rejected token logs out only its area. Someone logged in on a page of that area goes to
  // its login page and back afterwards; a token found expired on start only ends the session.
  useEffect(() => {
    setUnauthorizedHandler((area) => {
      const wasAuthenticated = sessionsRef.current[area].status === "authenticated";
      clearSession(area);
      const { pathname, search } = window.location;
      if (wasAuthenticated && areaForPath(pathname) === area) {
        navigate(loginPathWithRedirect(area, `${pathname}${search}`), { replace: true });
      }
    });
    return () => setUnauthorizedHandler(null);
  }, [clearSession, navigate]);

  // A stored token whose role does not belong to its area is dropped.
  useEffect(() => {
    const controller = new AbortController();
    for (const area of AREA_NAMES) {
      if (!loadToken(area)) continue;
      getMe(area, { signal: controller.signal })
        .then(({ user }) => {
          if (user.role === AREAS[area].role) setSession(area, { user, status: "authenticated" });
          else clearSession(area);
        })
        .catch((error) => {
          if (error.name !== "AbortError") setSession(area, ANONYMOUS);
        });
    }
    return () => controller.abort();
  }, [setSession, clearSession]);

  const startSession = useCallback(
    (area, { user, token }) => {
      saveToken(area, token);
      setSession(area, { user, status: "authenticated" });
      return user;
    },
    [setSession],
  );

  // The token of another role is never stored, so it cannot be used in this area.
  const login = useCallback(
    async (area, credentials) => {
      const result = await loginRequest(credentials);
      if (result.user.role !== AREAS[area].role) throw wrongRoleError(area);
      return startSession(area, result);
    },
    [startSession],
  );

  const register = useCallback(
    async (account) => startSession("customer", await registerRequest(account)),
    [startSession],
  );

  // Leave the protected page first (committed synchronously), so the route guard does not
  // see the cleared session and add ?redirect=. "loggingOut" keeps the login page from sending
  // a still logged-in user back to their home.
  const logout = useCallback(
    async (area) => {
      setSession(area, (session) => ({ ...session, status: "loggingOut" }));
      try {
        await navigate(AREAS[area].logoutPath, { flushSync: true });
      } finally {
        clearSession(area);
      }
    },
    [navigate, setSession, clearSession],
  );

  const value = useMemo(
    () =>
      Object.fromEntries(
        AREA_NAMES.map((area) => [
          area,
          {
            ...sessions[area],
            login: (credentials) => login(area, credentials),
            logout: () => logout(area),
            ...(area === "customer" && { register }),
          },
        ]),
      ),
    [sessions, login, logout, register],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export default AuthProvider;
