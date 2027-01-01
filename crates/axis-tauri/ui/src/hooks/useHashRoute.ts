import { useEffect, useMemo, useSyncExternalStore } from "react";
import { parseHash, PORTFOLIO_PATH, type AppRoute } from "../lib/route";

function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

export function useHashRoute(): AppRoute {
  // A tenant switch can render the new session before the browser fires hashchange.
  const hash = useSyncExternalStore(subscribe, () => window.location.hash, () => PORTFOLIO_PATH);
  const route = useMemo(() => parseHash(hash), [hash]);

  useEffect(() => {
    if (route.pathname === PORTFOLIO_PATH && hash !== "#" + route.href && window.location.hash === hash) {
      window.history.replaceState(window.history.state, "", "#" + route.href);
    }
  }, [hash, route]);

  return route;
}
