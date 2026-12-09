import { useCallback, useEffect, useState } from "react";
import { apiGet } from "../api/client.js";

// Load JSON from the API (GET path) and keep it in state. `reload()` fetches it again.
// Pass path = null to skip loading.
export default function useResource(path) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(Boolean(path));

  const reload = useCallback(async () => {
    if (!path) return;
    try {
      setData(await apiGet(path));
      setError("");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    setLoading(Boolean(path));
    reload();
  }, [reload, path]);

  return { data, setData, error, setError, loading, reload };
}
