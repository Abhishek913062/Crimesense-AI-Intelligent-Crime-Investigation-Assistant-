// "2026-10-10" -> "10 Oct 2026" (parsed by hand to avoid timezone shifts)
export function formatDate(isoDate) {
  if (!isoDate) return "—";
  const [y, m, d] = isoDate.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

// Full timestamp from the backend -> local date + time
export function formatDateTime(isoDateTime) {
  if (!isoDateTime) return "—";
  return new Date(isoDateTime).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
}
