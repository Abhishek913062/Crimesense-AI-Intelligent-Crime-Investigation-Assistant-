import { useState } from "react";
import { apiPost } from "../api/client.js";
import { useCaseNav } from "../pages/cases/caseNav.js";
import { smallBtn } from "./ui.jsx";

// Turn an AI insight / correlation / recommendation into a tracked lead (keeps its citations)
export default function CreateLeadButton({ title, description = "", priority = "medium", source, citations = [], entityIds = [] }) {
  const { caseId } = useCaseNav();
  const [state, setState] = useState("idle"); // idle | saving | done | error

  async function create() {
    const edited = window.prompt("Lead title (you can edit it):", title.slice(0, 300));
    if (!edited) return;
    setState("saving");
    try {
      await apiPost(`/cases/${caseId}/leads`, {
        title: edited.length >= 3 ? edited : title, description, priority, source,
        entity_ids: entityIds, citations: citations.slice(0, 20),
        evidence_ids: citations.filter((c) => c.kind === "evidence").map((c) => c.id),
      });
      setState("done");
    } catch {
      setState("error");
    }
  }

  if (state === "done") return <span className="text-xs text-green-700">✓ Lead created</span>;
  return (
    <button type="button" onClick={create} disabled={state === "saving"} className={smallBtn}>
      {state === "error" ? "Failed - retry" : "+ Lead"}
    </button>
  );
}
