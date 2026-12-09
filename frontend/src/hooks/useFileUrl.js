import { useEffect, useState } from "react";
import { apiFileUrl } from "../api/client.js";

// Evidence files need the login token, so we download them once as a blob and reuse the
// temporary browser URL everywhere (thumbnails, face crops, the viewer). Kept for the session.
const cache = new Map(); // evidenceId -> Promise<blob URL>

export function fileUrl(evidenceId) {
  if (!cache.has(evidenceId)) {
    const promise = apiFileUrl(`/evidence/${evidenceId}/file`);
    promise.catch(() => cache.delete(evidenceId)); // allow a retry after an error
    cache.set(evidenceId, promise);
  }
  return cache.get(evidenceId);
}

export default function useFileUrl(evidenceId, enabled = true) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    if (!evidenceId || !enabled) return;
    let alive = true;
    fileUrl(evidenceId).then((u) => alive && setUrl(u)).catch(() => {});
    return () => { alive = false; };
  }, [evidenceId, enabled]);
  return url;
}
