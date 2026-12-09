import { getToken, logout } from "../auth.js";

// Backend base URL (override with VITE_API_URL in frontend/.env if needed)
export const API_URL = import.meta.env.VITE_API_URL || "http://localhost:8000";

// Turn a FastAPI error response into a readable message
function errorMessage(data, status) {
  const detail = data?.detail;
  if (typeof detail === "string") return detail;
  // Validation errors come as a list, e.g. [{loc: ["body","password"], msg: "..."}]
  if (Array.isArray(detail)) {
    return detail.map((e) => `${e.loc?.slice(1).join(".")}: ${e.msg}`).join("; ");
  }
  return `Request failed (${status})`;
}

// Send a request with the login token attached; returns the JSON response.
// `body` can be a plain object (sent as JSON) or FormData (file uploads).
// `reason` = why the officer made this change; saved in the audit trail (X-Change-Reason header).
async function request(method, path, body, { raw = false, reason = "" } = {}) {
  const isForm = body instanceof FormData;
  const headers = isForm ? {} : { "Content-Type": "application/json" }; // browser sets the form boundary
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (reason) headers["X-Change-Reason"] = encodeURIComponent(reason); // headers must be plain ASCII

  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  });

  // Token expired or invalid: log out and go back to the login page
  if (res.status === 401 && token) {
    logout();
    window.location.href = "/login";
    throw new Error("Session expired. Please log in again.");
  }
  if (res.status === 204) return null;
  if (raw && res.ok) return res;

  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(errorMessage(data, res.status));
  return data;
}

export const apiGet = (path) => request("GET", path);
export const apiPost = (path, body, opts) => request("POST", path, body, opts);
export const apiPut = (path, body, opts) => request("PUT", path, body, opts);
export const apiDelete = (path, opts) => request("DELETE", path, undefined, opts);
export const apiUpload = (path, formData) => request("POST", path, formData);

// Download a protected file (e.g. evidence image) and return a temporary browser URL for it.
// Call URL.revokeObjectURL(url) when it's no longer needed.
export async function apiFileUrl(path) {
  const res = await request("GET", path, undefined, { raw: true });
  return URL.createObjectURL(await res.blob());
}
