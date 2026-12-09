import { LevelBadge } from "../../../components/Badges.jsx";
import Citations, { DroppedNote } from "../../../components/Citations.jsx";
import CreateLeadButton from "../../../components/CreateLeadButton.jsx";
import { AIHeader, BulletList, Card, EmptyState, ErrorText, Thinking } from "../../../components/ui.jsx";
import useAnalysis from "../../../hooks/useAnalysis.js";

const PRIORITY_ORDER = { high: 0, medium: 1, low: 2 };

export default function RecommendationsTab({ caseId }) {
  const { saved, loading, running, error, run } = useAnalysis(caseId, "recommendations");
  const report = saved?.result?.report;
  const agents = saved?.result?.agents ?? {};
  const recs = [...(report?.recommendations ?? [])].sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]);

  return (
    <div className="space-y-4">
      <AIHeader
        description="A team of AI agents (evidence, witness/suspect and legal specialists) studies the case in parallel; a lead-investigator agent combines their findings into next steps."
        saved={saved} running={running} onRun={run} runLabel="AI team"
      />
      {running && <Thinking text="The specialist agents are working" />}
      <ErrorText>{error}</ErrorText>
      {loading && <p className="text-sm text-slate-500">Loading...</p>}
      {!loading && !report && !running && (
        <EmptyState>Not run yet. Tip: run contradiction detection and the timeline first - the agents use those results too.</EmptyState>
      )}

      {report && (
        <>
          <Card title="Where the investigation stands">
            <p className="text-sm text-slate-700">{report.summary}</p>
            <DroppedNote n={saved.result.dropped_citations} />
          </Card>

          <Card title="Recommended next steps">
            <ol className="space-y-3">
              {recs.map((r, i) => (
                <li key={i} className="flex gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white">
                    {i + 1}
                  </span>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium text-slate-800">{r.action}</p>
                      <LevelBadge value={r.priority} />
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs capitalize text-slate-600">{r.category}</span>
                      <CreateLeadButton title={r.action} description={r.reason} priority={r.priority}
                        source="recommendation" citations={r.citations ?? []} />
                    </div>
                    <p className="text-sm text-slate-600">{r.reason}</p>
                    {r.citations && <Citations items={r.citations} />}
                  </div>
                </li>
              ))}
            </ol>
          </Card>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Card title="Laws that may apply">
              <ul className="space-y-2 text-sm">
                {report.applicable_laws.map((l, i) => (
                  <li key={i}><span className="font-medium text-slate-800">{l.law}</span> - <span className="text-slate-600">{l.why}</span></li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-slate-400">From the legal knowledge base. Verify with the official act.</p>
            </Card>
            <Card><BulletList title="Risks and weak points" items={report.risks} /></Card>
          </div>

          {/* What each agent said, so the officer can see how the answer was built */}
          <details className="rounded-xl bg-white p-5 shadow-sm">
            <summary className="cursor-pointer font-semibold text-slate-800">Individual agent findings</summary>
            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
              {Object.entries(agents).map(([name, f]) => (
                <div key={name} className="space-y-2 rounded-lg bg-slate-50 p-3">
                  <h4 className="text-sm font-semibold text-slate-700">{name}</h4>
                  <BulletList title="Findings" items={f.findings} />
                  <BulletList title="Concerns" items={f.concerns} />
                </div>
              ))}
            </div>
            {saved.result.legal_sources?.length > 0 && (
              <p className="mt-3 text-xs text-slate-400">Legal sections retrieved: {saved.result.legal_sources.join("; ")}</p>
            )}
          </details>
        </>
      )}
    </div>
  );
}
