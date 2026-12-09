import { LevelBadge } from "../../../components/Badges.jsx";
import Citations, { DroppedNote } from "../../../components/Citations.jsx";
import CreateLeadButton from "../../../components/CreateLeadButton.jsx";
import EntityChip from "../../../components/EntityChip.jsx";
import { AIHeader, BulletList, Card, EmptyState, ErrorText, Thinking } from "../../../components/ui.jsx";
import useAnalysis from "../../../hooks/useAnalysis.js";
import useResource from "../../../hooks/useResource.js";

const ORDER = { high: 0, medium: 1, low: 2 };
const ROLE_ORDER = { suspect: 0, person_of_interest: 1, victim: 2, witness: 3, other: 4 };
const ROLE_STYLE = {
  suspect: "bg-red-100 text-red-800", person_of_interest: "bg-orange-100 text-orange-800",
  victim: "bg-purple-100 text-purple-800", witness: "bg-sky-100 text-sky-800", other: "bg-slate-100 text-slate-700",
};
const CORRELATION_LABELS = {
  multi_evidence: "Multiple evidence", seen_and_mentioned: "Evidence ↔ statement", seen_together: "Seen together",
  multiple_locations: "Multiple locations", shared_identifier: "Shared identifier", possible_duplicate: "Possible duplicate",
  possible_match: "Possible match", same_entity: "Same entity", co_location: "Co-location", pattern: "Pattern",
  conflict: "Conflict", other: "Other",
};

// A sentence with the sources it is based on
function ClaimList({ title, items }) {
  if (!items?.length) return null;
  return (
    <div>
      <h5 className="text-xs uppercase tracking-wide text-slate-400">{title}</h5>
      <ul className="mt-1 space-y-1">
        {items.map((c, i) => <li key={i} className="text-sm text-slate-700">• {c.text} <Citations items={c.citations} /></li>)}
      </ul>
    </div>
  );
}

function Profile({ p }) {
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {p.entity ? <EntityChip id={p.entity.id} /> : <span className="font-semibold">{p.name}</span>}
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${ROLE_STYLE[p.assessed_role]}`}>{p.assessed_role.replaceAll("_", " ")}</span>
        </div>
        <LevelBadge value={p.concern_level} prefix="Attention" />
      </div>
      <p className="mt-2 text-sm text-slate-700">{p.summary}</p>
      <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
        <ClaimList title="Key facts" items={p.key_facts} />
        <ClaimList title="Movements" items={p.movements} />
        <ClaimList title="Connections" items={p.connections} />
      </div>
      <div className="mt-2"><BulletList title="Open questions" items={p.open_questions} /></div>
    </Card>
  );
}

function CaseIntelligence({ caseId }) {
  const { saved, loading, running, error, run } = useAnalysis(caseId, "intelligence");
  const r = saved?.result;
  const profiles = [...(r?.profiles ?? [])].sort((a, b) => ROLE_ORDER[a.assessed_role] - ROLE_ORDER[b.assessed_role]);
  const suspects = profiles.filter((p) => ["suspect", "person_of_interest"].includes(p.assessed_role));
  const others = profiles.filter((p) => !["suspect", "person_of_interest"].includes(p.assessed_role));

  return (
    <div className="space-y-4">
      <AIHeader
        description="Builds suspect profiles, person / event / evidence / relationship summaries and insights from ALL verified data. Every statement links back to its evidence; claims without a source are flagged."
        saved={saved} running={running} onRun={run} runLabel="intelligence" />
      {running && <Thinking text="Building the intelligence picture" />}
      <ErrorText>{error}</ErrorText>
      {loading && <p className="text-sm text-slate-500">Loading...</p>}
      {!loading && !r && !running && <EmptyState>Not run yet. Tip: review detections and confirm timeline events first - the AI treats your confirmations as facts.</EmptyState>}

      {r && (
        <>
          <DroppedNote n={r.dropped_citations} />
          <Card title="Case overview">
            <p className="text-sm text-slate-700">{r.overview.text} <Citations items={r.overview.citations} /></p>
          </Card>

          <Card title="Key insights">
            <ul className="space-y-2">
              {[...r.insights].sort((a, b) => ORDER[a.confidence] - ORDER[b.confidence]).map((ins, i) => (
                <li key={i} className="flex flex-wrap items-start gap-2 border-b border-slate-100 pb-2 last:border-0">
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] uppercase text-white">{ins.kind}</span>
                  <span className="flex-1 text-sm text-slate-800">{ins.text} <Citations items={ins.citations} /></span>
                  <LevelBadge value={ins.confidence} prefix="Confidence" />
                  <CreateLeadButton title={ins.text} source="intelligence" priority={ins.confidence} citations={ins.citations} />
                </li>
              ))}
            </ul>
          </Card>

          {suspects.length > 0 && <h4 className="font-semibold text-slate-800">Suspect profiles</h4>}
          {suspects.map((p, i) => <Profile key={i} p={p} />)}
          {others.length > 0 && <h4 className="font-semibold text-slate-800">Other people</h4>}
          {others.map((p, i) => <Profile key={i} p={p} />)}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card title="Evidence summaries">
              <ul className="space-y-2">
                {r.evidence_summaries.map((e, i) => (
                  <li key={i} className="text-sm">
                    <div className="flex items-center gap-2"><span className="font-medium">{e.title}</span><LevelBadge value={e.significance} prefix="Significance" /></div>
                    <p className="text-slate-700">{e.summary} <Citations items={e.citations} /></p>
                  </li>
                ))}
              </ul>
            </Card>
            <Card title="Key events">
              <ol className="space-y-2">
                {r.event_summaries.map((e, i) => (
                  <li key={i} className="text-sm">
                    <span className="font-mono text-xs text-blue-700">{e.time}</span> <span className="font-medium">{e.title}</span>
                    <p className="text-slate-700">{e.summary} <Citations items={e.citations} /></p>
                  </li>
                ))}
              </ol>
            </Card>
            <Card title="Relationships"><ClaimList items={r.relationship_summaries} /></Card>
            <Card><BulletList title="Information gaps" items={r.information_gaps} /></Card>
          </div>
        </>
      )}
    </div>
  );
}

function Correlations({ caseId }) {
  const rules = useResource(`/cases/${caseId}/correlations/rules`);
  const ai = useAnalysis(caseId, "correlations");
  const suggestions = [...(ai.saved?.result?.suggestions ?? [])].sort((a, b) => ORDER[a.confidence] - ORDER[b.confidence]);

  return (
    <div className="space-y-4">
      <h3 className="text-lg font-semibold text-slate-900">Multi-evidence correlation</h3>
      <Card title={`Found by rules (${rules.data?.length ?? 0})`}
        actions={<button onClick={rules.reload} className="text-sm text-blue-600 hover:underline">Refresh</button>}>
        <p className="mb-2 text-xs text-slate-500">Exact checks on verified data - instant and always up to date.</p>
        {rules.data?.length === 0 && <p className="text-sm text-slate-400">No connections yet. Identify people in evidence and confirm timeline events.</p>}
        <ul className="space-y-2">
          {rules.data?.map((c, i) => (
            <li key={i} className="flex flex-wrap items-start gap-2 border-b border-slate-100 pb-2 last:border-0">
              <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium text-blue-800">{CORRELATION_LABELS[c.kind]}</span>
              <span className="flex-1 text-sm text-slate-800">{c.title} <Citations items={c.citations} warnEmpty={false} /></span>
              <LevelBadge value={c.strength} prefix="Strength" />
              <CreateLeadButton title={c.title} source="correlation" priority={c.strength} citations={c.citations} entityIds={c.entity_ids} />
            </li>
          ))}
        </ul>
      </Card>

      <AIHeader
        description="The AI cross-references images, videos, statements, notes, the timeline and entities to find connections the rules cannot see - e.g. an unidentified face that fits a witness description."
        saved={ai.saved} running={ai.running} onRun={ai.run} runLabel="AI correlation" />
      {ai.running && <Thinking text="Cross-referencing all evidence" />}
      <ErrorText>{ai.error}</ErrorText>
      {ai.saved && (
        <Card title={`AI suggestions (${suggestions.length})`}>
          <DroppedNote n={ai.saved.result.dropped_citations} />
          <ul className="space-y-3">
            {suggestions.map((s, i) => (
              <li key={i} className="border-b border-slate-100 pb-2 last:border-0">
                <div className="flex flex-wrap items-start gap-2">
                  <span className="rounded bg-violet-50 px-1.5 py-0.5 text-[11px] font-medium text-violet-800">{CORRELATION_LABELS[s.kind]}</span>
                  <span className="flex-1 text-sm text-slate-800">{s.description}</span>
                  <LevelBadge value={s.confidence} prefix="Confidence" />
                  <CreateLeadButton title={s.suggested_action} description={s.description} source="correlation" priority={s.confidence} citations={s.citations} />
                </div>
                <p className="mt-1 text-xs text-slate-600">→ {s.suggested_action}</p>
                <div className="mt-1"><Citations items={s.citations} /></div>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

export default function IntelligenceTab({ caseId }) {
  return (
    <div className="space-y-8">
      <CaseIntelligence caseId={caseId} />
      <Correlations caseId={caseId} />
    </div>
  );
}
