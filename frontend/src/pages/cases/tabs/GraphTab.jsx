import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { apiDelete, apiGet, apiPost, apiPut } from "../../../api/client.js";
import { OptionBadge } from "../../../components/Badges.jsx";
import Citations from "../../../components/Citations.jsx";
import EntityChip from "../../../components/EntityChip.jsx";
import { inputClass } from "../../../components/FormField.jsx";
import GraphView, { GraphLegend } from "../../../components/GraphView.jsx";
import { Card, EmptyState, ErrorText, askReason, primaryBtn, secondaryBtn, smallBtn } from "../../../components/ui.jsx";
import { IDENTITY_CONFIDENCE, RELATION_TYPES, SUGGESTION_STATUSES } from "../../../constants/cases.js";
import useResource from "../../../hooks/useResource.js";
import { useCaseNav } from "../caseNav.js";

const select = `${inputClass} !py-1 !text-sm`;

function AddRelationshipForm({ caseId, entities, onSaved }) {
  const [form, setForm] = useState({ source_id: "", relation: "KNOWS", target_id: "", confidence: "probable", description: "" });
  const [error, setError] = useState("");
  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  async function save(e) {
    e.preventDefault();
    try {
      await apiPost(`/cases/${caseId}/relationships`, form);
      setForm({ ...form, description: "" });
      setError("");
      onSaved();
    } catch (err) {
      setError(err.message);
    }
  }

  const options = entities.map((e) => <option key={e.id} value={e.id}>{e.name} ({e.type})</option>);
  return (
    <form onSubmit={save} className="space-y-2">
      <select required value={form.source_id} onChange={set("source_id")} className={select}>
        <option value="">From…</option>{options}
      </select>
      <input list="graph-relation-types" required value={form.relation} onChange={set("relation")} className={select} />
      <datalist id="graph-relation-types">{RELATION_TYPES.map((r) => <option key={r} value={r} />)}</datalist>
      <select required value={form.target_id} onChange={set("target_id")} className={select}>
        <option value="">To…</option>{options}
      </select>
      <select value={form.confidence} onChange={set("confidence")} className={select}>
        {IDENTITY_CONFIDENCE.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
      </select>
      <input placeholder="Basis / details" value={form.description} onChange={set("description")} className={select} />
      <ErrorText>{error}</ErrorText>
      <button className={`${secondaryBtn} w-full`}>Add relationship</button>
    </form>
  );
}

export default function GraphTab({ caseId }) {
  const { go, focus, entities, entityById } = useCaseNav();
  const graph = useResource(`/cases/${caseId}/graph`);
  const rels = useResource(`/cases/${caseId}/relationships`);
  const [showSuggested, setShowSuggested] = useState(true);
  const [selected, setSelected] = useState(null); // {type: "node"|"link", item}
  const [path, setPath] = useState({ from: "", to: "" });
  const [highlight, setHighlight] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const reloadAll = () => { graph.reload(); rels.reload(); };

  // Opened from an entity ("Show in graph"): light up everything within 2 steps of it
  useEffect(() => {
    if (!focus) return setHighlight(null);
    apiGet(`/entities/${focus}/neighbourhood?hops=2`)
      .then(({ ids }) => setHighlight({ nodes: new Set([focus, ...ids]), links: new Set((graph.data?.links ?? [])
        .filter((l) => [focus, ...ids].includes(l.source) && [focus, ...ids].includes(l.target)).map((l) => l.id)) }))
      .catch(() => {});
  }, [focus, graph.data]);

  const data = graph.data;
  const links = useMemo(() => (data?.links ?? []).filter((l) => showSuggested || l.status !== "suggested"), [data, showSuggested]);
  const relById = Object.fromEntries((rels.data ?? []).map((r) => [r.id, r]));

  async function findPath() {
    setError("");
    try {
      const p = await apiGet(`/cases/${caseId}/graph/path?from_id=${path.from}&to_id=${path.to}`);
      if (!p.node_ids.length) return setError("These two are not connected (within 6 steps).");
      setHighlight({ nodes: new Set(p.node_ids), links: new Set(p.link_ids) });
    } catch (err) {
      setError(err.message);
    }
  }

  async function resync() {
    setBusy(true);
    try { graph.setData(await apiPost(`/cases/${caseId}/graph/resync`)); } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  async function setStatus(rel, status) {
    const reason = askReason(`${status === "confirmed" ? "Confirm" : "Reject"} "${entityById[rel.source_id]?.name} ${rel.relation} ${entityById[rel.target_id]?.name}"?`);
    if (reason === null) return;
    try { await apiPut(`/relationships/${rel.id}`, { status }, { reason }); setSelected(null); reloadAll(); } catch (err) { setError(err.message); }
  }

  async function remove(rel) {
    const reason = askReason("Delete this relationship?");
    if (reason === null) return;
    try { await apiDelete(`/relationships/${rel.id}`, { reason }); setSelected(null); reloadAll(); } catch (err) { setError(err.message); }
  }

  const selRel = selected?.type === "link" ? relById[selected.item.id] : null;
  const suggestions = (rels.data ?? []).filter((r) => r.status === "suggested");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white p-5 shadow-sm">
        <p className="max-w-3xl text-sm text-slate-600">
          The investigation graph: entities and how they are connected. Stored in MongoDB (with the audit trail)
          and copied to <b>Neo4j</b>, which finds paths and links to other cases. Dashed purple arrows are AI suggestions.
        </p>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={showSuggested} onChange={(e) => setShowSuggested(e.target.checked)} /> Show AI suggestions</label>
          <button onClick={resync} disabled={busy} className={secondaryBtn}>{busy ? "Syncing..." : "Resync graph"}</button>
        </div>
      </div>
      {data && !data.in_sync && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
          The Neo4j graph is out of date (e.g. Neo4j was offline, or the case has data from before v2). Click <b>Resync graph</b>.
        </p>
      )}
      <ErrorText>{error || graph.error}</ErrorText>
      {data && data.nodes.length === 0 && (
        <EmptyState>No entities yet. Label detections or use “AI: propose from statements” in Review & Entities.</EmptyState>
      )}

      {data?.nodes.length > 0 && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-4">
          <div className="shadow-sm lg:col-span-3">
            <GraphView nodes={data.nodes} links={links} highlight={highlight}
              onNodeClick={(n) => setSelected({ type: "node", item: n })}
              onLinkClick={(l) => setSelected({ type: "link", item: l })} />
          </div>

          <div className="space-y-4">
            {highlight && <button onClick={() => { setHighlight(null); if (focus) go("graph"); }} className={`${smallBtn} w-full`}>Clear highlight</button>}

            {selected?.type === "node" && (
              <Card title={selected.item.name}>
                <p className="text-xs capitalize text-slate-500">{selected.item.type}{selected.item.role ? ` · ${selected.item.role}` : ""}</p>
                <button onClick={() => go("entities", selected.item.id)} className={`${smallBtn} mt-2`}>Open entity</button>
              </Card>
            )}
            {selRel && (
              <Card title="Relationship">
                <p className="text-sm"><EntityChip id={selRel.source_id} /> <span className="font-mono text-xs">{selRel.relation}</span> <EntityChip id={selRel.target_id} /></p>
                <div className="mt-1 flex flex-wrap gap-1">
                  <OptionBadge options={SUGGESTION_STATUSES} value={selRel.status} />
                  <OptionBadge options={IDENTITY_CONFIDENCE} value={selRel.confidence} />
                </div>
                {selRel.description && <p className="mt-1 text-xs text-slate-600">{selRel.description}</p>}
                {selRel.citations.length > 0 && <div className="mt-1"><Citations items={selRel.citations} /></div>}
                <div className="mt-2 flex gap-1">
                  {selRel.status !== "confirmed" && <button onClick={() => setStatus(selRel, "confirmed")} className={smallBtn}>Confirm</button>}
                  {selRel.status !== "rejected" && <button onClick={() => setStatus(selRel, "rejected")} className={smallBtn}>Reject</button>}
                  <button onClick={() => remove(selRel)} className={smallBtn}>Delete</button>
                </div>
              </Card>
            )}

            <Card title="How are they connected?">
              <div className="space-y-2">
                {["from", "to"].map((k) => (
                  <select key={k} value={path[k]} onChange={(e) => setPath({ ...path, [k]: e.target.value })} className={select}>
                    <option value="">{k === "from" ? "From…" : "To…"}</option>
                    {data.nodes.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
                  </select>
                ))}
                <button onClick={findPath} disabled={!path.from || !path.to || path.from === path.to} className={`${primaryBtn} w-full`}>Find shortest path</button>
              </div>
            </Card>

            <Card title="Add relationship"><AddRelationshipForm caseId={caseId} entities={entities} onSaved={reloadAll} /></Card>
            <Card title="Legend"><GraphLegend /></Card>

            <Card title="Links to other cases">
              {data.cross_case_links.length === 0 ? (
                <p className="text-sm text-slate-400">No shared people, vehicles or places with other cases.</p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {data.cross_case_links.map((l, i) => (
                    <li key={i}>
                      <span className="font-medium">{l.name}</span> ({l.type}) also in{" "}
                      <Link to={`/cases/${l.other_case_id}?tab=graph`} className="text-blue-600 hover:underline">{l.other_case_number}</Link>
                      {l.other_name !== l.name && <span className="text-slate-500"> as “{l.other_name}”</span>}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      )}

      {suggestions.length > 0 && (
        <Card title={`AI-suggested relationships to review (${suggestions.length})`}>
          <ul className="divide-y divide-slate-100">
            {suggestions.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                <EntityChip id={r.source_id} /> <span className="font-mono text-xs">{r.relation}</span> <EntityChip id={r.target_id} />
                <span className="text-xs text-slate-500">{r.description}</span>
                <Citations items={r.citations} />
                <span className="ml-auto flex gap-1">
                  <button onClick={() => setStatus(r, "confirmed")} className={smallBtn}>Confirm</button>
                  <button onClick={() => setStatus(r, "rejected")} className={smallBtn}>Reject</button>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
