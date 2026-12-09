import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { apiDelete, apiGet } from "../../api/client.js";
import { getUser } from "../../auth.js";
import { PriorityBadge, StatusBadge } from "../../components/Badges.jsx";
import { askReason } from "../../components/ui.jsx";
import { CaseNavContext } from "./caseNav.js";
import AuditTab from "./tabs/AuditTab.jsx";
import ContradictionsTab from "./tabs/ContradictionsTab.jsx";
import EntitiesTab from "./tabs/EntitiesTab.jsx";
import EvidenceTab from "./tabs/EvidenceTab.jsx";
import GraphTab from "./tabs/GraphTab.jsx";
import IntelligenceTab from "./tabs/IntelligenceTab.jsx";
import LeadsTab from "./tabs/LeadsTab.jsx";
import OverviewTab from "./tabs/OverviewTab.jsx";
import RecommendationsTab from "./tabs/RecommendationsTab.jsx";
import ReportTab from "./tabs/ReportTab.jsx";
import StatementsTab from "./tabs/StatementsTab.jsx";
import TimelineTab from "./tabs/TimelineTab.jsx";

// Tabs of the case page, grouped by investigation stage.
// The open tab (and focused item) is kept in the URL (?tab=evidence&focus=<id>) so links and refresh work.
const TAB_GROUPS = [
  { label: "", tabs: [{ key: "overview", label: "Command Centre" }] },
  { label: "Collect", tabs: [{ key: "evidence", label: "Evidence" }, { key: "statements", label: "Statements" }] },
  {
    label: "Analyse",
    tabs: [
      { key: "entities", label: "Review & Entities" },
      { key: "graph", label: "Relationship Graph" },
      { key: "timeline", label: "Timeline" },
      { key: "intelligence", label: "Intelligence" },
      { key: "contradictions", label: "Contradictions" },
    ],
  },
  {
    label: "Act",
    tabs: [
      { key: "leads", label: "Leads" },
      { key: "recommendations", label: "AI Recommendations" },
      { key: "report", label: "Report" },
    ],
  },
  { label: "", tabs: [{ key: "audit", label: "Audit Trail" }] },
];
const TAB_KEYS = TAB_GROUPS.flatMap((g) => g.tabs.map((t) => t.key));

export default function CaseDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [c, setCase] = useState(null);
  const [entities, setEntities] = useState([]);
  const [error, setError] = useState("");
  const tab = TAB_KEYS.includes(params.get("tab")) ? params.get("tab") : "overview";
  const focus = params.get("focus");

  useEffect(() => {
    apiGet(`/cases/${id}`).then(setCase).catch((err) => setError(err.message));
  }, [id]);

  const reloadEntities = useCallback(() => {
    apiGet(`/cases/${id}/entities`).then(setEntities).catch(() => {});
  }, [id]);
  useEffect(reloadEntities, [reloadEntities]);

  const go = useCallback((nextTab, focusId) => {
    setParams(focusId ? { tab: nextTab, focus: focusId } : { tab: nextTab });
    document.querySelector("main")?.scrollTo({ top: 0, behavior: "smooth" }); // page scrolls inside <main>
  }, [setParams]);

  const nav = useMemo(() => ({
    caseId: id, go, focus, entities, reloadEntities,
    entityById: Object.fromEntries(entities.map((e) => [e.id, e])),
  }), [id, go, focus, entities, reloadEntities]);

  async function handleDelete() {
    if (!window.confirm(`Delete case ${c.case_number} and all its evidence, statements, entities and analyses? The audit trail is kept. This cannot be undone.`)) return;
    const reason = askReason(`Why is case ${c.case_number} being deleted?`);
    if (reason === null) return;
    try {
      await apiDelete(`/cases/${id}`, { reason });
      navigate("/cases");
    } catch (err) {
      setError(err.message);
    }
  }

  if (error && !c) return <p className="text-sm text-red-600">{error}</p>;
  if (!c) return <p className="text-sm text-slate-500">Loading...</p>;

  const isOwner = getUser()?.id === c.created_by.id;

  return (
    <CaseNavContext.Provider value={nav}>
      <div className="max-w-7xl space-y-4">
        <Link to="/cases" className="text-sm text-blue-600 hover:underline print:hidden">← Back to cases</Link>

        <div className="rounded-xl bg-white p-6 shadow-sm print:hidden">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="font-mono text-xs text-slate-500">{c.case_number}</p>
              <h2 className="mt-1 text-2xl font-bold text-slate-900">{c.title}</h2>
              <div className="mt-2 flex gap-2">
                <StatusBadge value={c.status} />
                <PriorityBadge value={c.priority} />
              </div>
            </div>
            <div className="flex gap-2">
              <Link to={`/cases/${id}/edit`}
                className="rounded-md border border-slate-300 px-4 py-2 text-sm hover:bg-slate-50">
                Edit
              </Link>
              {/* Only the creator can delete (the backend checks this too) */}
              {isOwner && (
                <button onClick={handleDelete}
                  className="rounded-md bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700">
                  Delete
                </button>
              )}
            </div>
          </div>
          {error && <p className="mt-4 text-sm text-red-600">{error}</p>}

          {/* Tab bar, grouped: Collect → Analyse → Act */}
          <nav className="-mb-6 mt-6 flex items-end gap-1 overflow-x-auto border-t border-slate-100 pt-2">
            {TAB_GROUPS.map((g, gi) => (
              <div key={gi} className={`flex items-end gap-1 ${gi ? "border-l border-slate-200 pl-2" : ""}`}>
                {g.label && <span className="self-center pr-1 text-[10px] uppercase tracking-wider text-slate-400">{g.label}</span>}
                {g.tabs.map((t) => (
                  <button key={t.key} onClick={() => go(t.key)}
                    className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm ${
                      tab === t.key ? "border-blue-600 font-semibold text-blue-700" : "border-transparent text-slate-500 hover:text-slate-800"
                    }`}>
                    {t.label}
                  </button>
                ))}
              </div>
            ))}
          </nav>
        </div>

        {tab === "overview" && <OverviewTab c={c} />}
        {tab === "evidence" && <EvidenceTab caseId={id} />}
        {tab === "statements" && <StatementsTab caseId={id} />}
        {tab === "entities" && <EntitiesTab caseId={id} />}
        {tab === "graph" && <GraphTab caseId={id} />}
        {tab === "timeline" && <TimelineTab caseId={id} />}
        {tab === "intelligence" && <IntelligenceTab caseId={id} />}
        {tab === "contradictions" && <ContradictionsTab caseId={id} />}
        {tab === "leads" && <LeadsTab caseId={id} />}
        {tab === "recommendations" && <RecommendationsTab caseId={id} />}
        {tab === "report" && <ReportTab caseId={id} caseNumber={c.case_number} />}
        {tab === "audit" && <AuditTab caseId={id} />}
      </div>
    </CaseNavContext.Provider>
  );
}
