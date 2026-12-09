import { useEffect, useState } from "react";
import { apiGet, apiPost } from "../api/client.js";

// Loads a saved AI result for a case (GET /cases/:id/<kind>) and can re-run it (POST).
// kind = "contradictions" | "alibis" | "intelligence" | "correlations" | "recommendations" | "report"
export default function useAnalysis(caseId, kind) {
  const [saved, setSaved] = useState(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setLoading(true);
    apiGet(`/cases/${caseId}/${kind}`)
      .then(setSaved)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [caseId, kind]);

  async function run() {
    setRunning(true);
    setError("");
    try {
      setSaved(await apiPost(`/cases/${caseId}/${kind}`));
    } catch (err) {
      setError(err.message);
    } finally {
      setRunning(false);
    }
  }

  return { saved, loading, running, error, run };
}
