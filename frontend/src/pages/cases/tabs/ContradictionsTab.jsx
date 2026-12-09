import { LevelBadge } from "../../../components/Badges.jsx";
import Citations, { DroppedNote } from "../../../components/Citations.jsx";
import { AIHeader, BulletList, Card, EmptyState, ErrorText, Thinking } from "../../../components/ui.jsx";
import useAnalysis from "../../../hooks/useAnalysis.js";

const SEVERITY_ORDER = { high: 0, medium: 1, low: 2 };

export default function ContradictionsTab({ caseId }) {
  const { saved, loading, running, error, run } = useAnalysis(caseId, "contradictions");
  const r = saved?.result;
  const items = [...(r?.contradictions ?? [])].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);

  return (
    <div className="space-y-4">
      <AIHeader
        description="Compares every statement with each other and with the evidence, and lists the claims that cannot all be true."
        saved={saved} running={running} onRun={run} runLabel="detection"
      />
      {running && <Thinking text="Comparing statements" />}
      <ErrorText>{error}</ErrorText>
      {loading && <p className="text-sm text-slate-500">Loading...</p>}
      {!loading && !r && !running && <EmptyState>Not run yet. Add statements, then click "Run detection".</EmptyState>}

      {r && (
        <>
          <Card title="Summary">
            <p className="text-sm text-slate-700">{r.summary}</p>
            <DroppedNote n={r.dropped_citations} />
          </Card>

          {items.length === 0 && <EmptyState>No contradictions found.</EmptyState>}
          {items.map((c, i) => (
            <Card key={i}>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-semibold text-slate-800">{c.topic}</h4>
                <LevelBadge value={c.severity} prefix="Severity" />
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {[[c.source_a, c.claim_a], [c.source_b, c.claim_b]].map(([source, claim], j) => (
                  <div key={j} className="rounded-lg border border-slate-200 p-3">
                    <p className="text-xs font-medium text-slate-500">{source}</p>
                    <p className="mt-1 text-sm text-slate-800">“{claim}”</p>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-sm text-slate-600"><span className="font-medium">Why it matters: </span>{c.explanation}</p>
              {/* Older results (before v2) have no citations field */}
              {c.citations && <div className="mt-2"><Citations items={c.citations} /></div>}
            </Card>
          ))}

          {r.consistent_points?.length > 0 && (
            <Card><BulletList title="Points all sources agree on" items={r.consistent_points} /></Card>
          )}
        </>
      )}
    </div>
  );
}
