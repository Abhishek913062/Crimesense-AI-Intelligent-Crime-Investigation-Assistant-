import { LevelBadge, OptionBadge, RoleBadge } from "../../../components/Badges.jsx";
import Citations from "../../../components/Citations.jsx";
import { EntityAvatar } from "../../../components/Crop.jsx";
import EntityChip from "../../../components/EntityChip.jsx";
import GraphView from "../../../components/GraphView.jsx";
import { Card, ErrorText, ProgressBar, StatTile } from "../../../components/ui.jsx";
import { CRIME_TYPES, ENTITY_TYPES, IDENTITY_CONFIDENCE, LEAD_STATUSES, findOption } from "../../../constants/cases.js";
import useResource from "../../../hooks/useResource.js";
import { formatDate, formatDateTime } from "../../../utils/format.js";
import { useCaseNav } from "../caseNav.js";

function Detail({ label, children }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-slate-400">{label}</dt>
      <dd className="mt-0.5 text-sm text-slate-800">{children}</dd>
    </div>
  );
}

const link = "text-sm text-blue-600 hover:underline";

// The case "command centre": everything an investigator needs at a glance
export default function OverviewTab({ c }) {
  const { caseId, go } = useCaseNav();
  const { data: o, error } = useResource(`/cases/${caseId}/overview`);
  const graph = useResource(`/cases/${caseId}/graph`);
  const n = o?.counts;

  return (
    <div className="space-y-4">
      <ErrorText>{error}</ErrorText>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatTile label="Evidence" value={n?.evidence} onClick={() => go("evidence")}
          hint={n && `${n.evidence_processed} processed · ${n.evidence_verified} verified`} />
        <StatTile label="Needs review" value={n?.detections.pending} onClick={() => go("entities")}
          tone={n?.detections.pending ? "ring-2 ring-amber-200" : ""}
          hint={n && `${n.detections.confirmed} identified · ${n.detections.rejected} rejected`} />
        <StatTile label="Persons of interest" value={o?.persons_of_interest.length} onClick={() => go("entities")}
          hint={n && `${n.entities} entities in register`} />
        <StatTile label="Timeline events" value={n?.events} onClick={() => go("timeline")}
          hint={n && `${n.events_confirmed} confirmed · ${n.events_suggested} to review`} />
        <StatTile label="Relationships" value={n?.relationships} onClick={() => go("graph")}
          hint={n && `${n.relationships_suggested} AI suggestions`} />
        <StatTile label="Open leads" value={n?.leads_open} onClick={() => go("leads")} hint={n && `${n.leads_done} done`} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card title="Investigation progress">
          <div className="flex items-end gap-2">
            <span className="text-3xl font-bold text-slate-900">{Math.round((o?.progress.overall ?? 0) * 100)}%</span>
            <span className="pb-1 text-xs text-slate-500">average of the steps below</span>
          </div>
          <ul className="mt-3 space-y-2">
            {o && Object.entries(o.progress.parts).map(([label, v]) => (
              <li key={label} className="text-xs">
                <div className="flex justify-between text-slate-600"><span>{label}</span><span>{v === null ? "n/a" : `${Math.round(v * 100)}%`}</span></div>
                <ProgressBar value={v ?? 0} className={v === null ? "opacity-30" : ""} />
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Persons of interest" className="lg:col-span-2"
          actions={<button onClick={() => go("entities")} className={link}>Entity register</button>}>
          {o?.persons_of_interest.length === 0 && (
            <p className="text-sm text-slate-400">None yet. Mark suspects (role) or persons of interest (★) in the entity register.</p>
          )}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {o?.persons_of_interest.map((e) => (
              <button key={e.id} onClick={() => go("entities", e.id)} className="flex items-center gap-3 rounded-lg border border-slate-200 p-2 text-left hover:bg-slate-50">
                <EntityAvatar entity={e} size={44} />
                <div className="min-w-0">
                  <p className="truncate font-medium text-slate-800">{e.name}</p>
                  <div className="flex flex-wrap gap-1">
                    {e.role && <RoleBadge value={e.role} />}
                    <OptionBadge options={IDENTITY_CONFIDENCE} value={e.confidence} />
                  </div>
                </div>
              </button>
            ))}
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card title="Relationship graph" className="lg:col-span-2" actions={<button onClick={() => go("graph")} className={link}>Open graph</button>}>
          {graph.data?.nodes.length
            ? <GraphView nodes={graph.data.nodes} links={graph.data.links} height={300} onNodeClick={(nd) => go("entities", nd.id)} />
            : <p className="text-sm text-slate-400">{graph.error || "No entities yet."}</p>}
        </Card>

        <Card title="Timeline (latest confirmed)" actions={<button onClick={() => go("timeline")} className={link}>Full timeline</button>}>
          {o?.timeline_preview.length === 0 && <p className="text-sm text-slate-400">No confirmed events yet.</p>}
          <ol className="space-y-2 border-l-2 border-slate-200 pl-3">
            {o?.timeline_preview.map((ev) => (
              <li key={ev.id} className="text-sm">
                <button onClick={() => go("timeline", ev.id)} className="text-left hover:underline">
                  <span className="font-mono text-xs text-blue-700">{ev.occurred_at.replace("T", " ")}</span>
                  <span className="block text-slate-800">{ev.title}</span>
                </button>
                <span className="flex flex-wrap gap-1">{ev.actor_ids.map((id) => <EntityChip key={id} id={id} />)}</span>
              </li>
            ))}
          </ol>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card title="Open leads" actions={<button onClick={() => go("leads")} className={link}>All leads</button>}>
          {o?.open_leads.length === 0 && <p className="text-sm text-slate-400">No open leads.</p>}
          <ul className="space-y-2">
            {o?.open_leads.map((l) => (
              <li key={l.id} className="text-sm">
                <div className="flex flex-wrap items-center gap-1"><LevelBadge value={l.priority} /><OptionBadge options={LEAD_STATUSES} value={l.status} /></div>
                <p className="text-slate-800">{l.title}</p>
                {l.assigned_to && <p className="text-xs text-slate-500">→ {l.assigned_to.name}</p>}
              </li>
            ))}
          </ul>
        </Card>

        <Card title="AI insights" actions={<button onClick={() => go("intelligence")} className={link}>Intelligence</button>}>
          {o && !o.insights.length && <p className="text-sm text-slate-400">Run “Intelligence” to get AI insights linked to evidence.</p>}
          <ul className="space-y-2">
            {o?.insights.map((ins, i) => (
              <li key={i} className="text-sm text-slate-800">
                <span className="mr-1 rounded bg-slate-800 px-1 py-0.5 text-[10px] uppercase text-white">{ins.kind}</span>
                {ins.text} <Citations items={ins.citations} />
              </li>
            ))}
          </ul>
          {o?.insights_at && <p className="mt-2 text-xs text-slate-400">Generated {formatDateTime(o.insights_at)}</p>}
        </Card>

        <Card title="Connections found" actions={<button onClick={() => go("intelligence")} className={link}>All correlations</button>}>
          {o?.correlations.length === 0 && <p className="text-sm text-slate-400">No cross-evidence connections yet.</p>}
          <ul className="space-y-2">
            {o?.correlations.map((cr, i) => (
              <li key={i} className="text-sm text-slate-800">{cr.title} <Citations items={cr.citations.slice(0, 3)} warnEmpty={false} /></li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card title="Case details" className="lg:col-span-2">
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <Detail label="Crime type">{findOption(CRIME_TYPES, c.crime_type).label}</Detail>
            <Detail label="Location">{c.location || "—"}</Detail>
            <Detail label="Incident date">{formatDate(c.incident_date)}</Detail>
            <Detail label="Created by">{c.created_by.name}</Detail>
            <Detail label="Created">{formatDateTime(c.created_at)}</Detail>
            <Detail label="Entities by type">
              {n && Object.entries(n.entities_by_type).map(([t, k]) => `${k} ${findOption(ENTITY_TYPES, t).label.toLowerCase()}`).join(", ") || "—"}
            </Detail>
          </dl>
          <p className="mt-4 whitespace-pre-wrap text-sm text-slate-700">{c.description || "No description yet."}</p>
          <div className="mt-4 rounded-lg bg-blue-50 p-3 text-xs text-blue-900">
            <b>Workflow:</b> upload evidence (AI detects faces, vehicles, objects) → review & label detections → record statements →
            AI proposes entities, relationships and events → confirm the timeline → run Intelligence & correlation → work the leads → report.
          </div>
        </Card>

        <Card title="Recent activity" actions={<button onClick={() => go("audit")} className={link}>Audit trail</button>}>
          <ul className="space-y-1.5 text-xs">
            {o?.recent_activity.map((a) => (
              <li key={a.id}>
                <span className="text-slate-400">{formatDateTime(a.at)}</span> · <b>{a.actor.name}</b>
                <p className="text-slate-700">{a.summary}</p>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
