import { useEffect, useState } from "react";
import { getScreeningSeats } from "../api/screenings.js";

// Loads the public seat map of one screening; retry() loads it again. requestKey changes with
// every load, so a view can remount its seat selection for fresh data.
export function useScreeningSeats(id) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState({ key: null, data: null, loadedAt: null, error: null });
  const requestKey = `${id}#${attempt}`;

  useEffect(() => {
    const controller = new AbortController();
    getScreeningSeats(id, { signal: controller.signal })
      .then((data) =>
        setResult({ key: requestKey, data, loadedAt: Date.now(), error: null }),
      )
      .catch((error) => {
        if (!controller.signal.aborted) {
          setResult({ key: requestKey, data: null, loadedAt: null, error });
        }
      });
    return () => controller.abort();
  }, [id, requestKey]);

  return {
    isLoading: result.key !== requestKey,
    requestKey,
    data: result.data,
    loadedAt: result.loadedAt,
    error: result.error,
    retry: () => setAttempt((count) => count + 1),
  };
}
