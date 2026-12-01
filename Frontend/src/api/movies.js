import { apiFor } from "./client.js";

// Public; a customer token is sent if present, as for every customer-area request.
const { apiGet } = apiFor("customer");

export function getMovies(city, { signal } = {}) {
  return apiGet(`/api/movies?city=${encodeURIComponent(city)}`, { signal });
}

export function getMovie(id, city, { signal } = {}) {
  return apiGet(
    `/api/movies/${encodeURIComponent(id)}?city=${encodeURIComponent(city)}`,
    { signal },
  );
}
