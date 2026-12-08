import { apiFor } from "./client.js";

// Public; a customer token is sent if present, as for every customer-area request.
const { apiPost } = apiFor("customer");

export function createCompanyRequest(body) {
  return apiPost("/api/company-requests", body);
}
