import { useEffect, useMemo, useState } from "react";
import { apiDelete, apiGet, apiPost, apiPut } from "../../../api/client.js";
import { getUser } from "../../../auth.js";
import { OptionBadge, RoleBadge } from "../../../components/Badges.jsx";
import Citations from "../../../components/Citations.jsx";
import { Crop, EntityAvatar } from "../../../components/Crop.jsx";
import EntityChip from "../../../components/EntityChip.jsx";
import FormField, { inputClass } from "../../../components/FormField.jsx";
import {
  Card, EmptyState, ErrorText, Modal, Segmented, Thinking, askReason, dangerLink, primaryBtn, secondaryBtn, smallBtn,
} from "../../../components/ui.jsx";
import {
  ENTITY_TYPES, IDENTITY_CONFIDENCE, PERSON_ROLES, RELATION_TYPES, SUGGESTION_STATUSES, findOption,
} from "../../../constants/cases.js";
import useResource from "../../../hooks/useResource.js";
import { formatDateTime } from "../../../utils/format.js";
import { useCaseNav } from "../caseNav.js";
import DetectionCard from "../evidence/DetectionCard.jsx";

const EMPTY = { name: "", type: "person", role: "", confidence: "unverified", person_of_interest: false, aliases: "", description: "", notes: "" };

// Entity form fields (create + edit). Aliases are typed comma-separated.
function EntityFields({ form, setForm }) {
  const set = (field) => (e) => setForm({ ...form, [field]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <FormField label="Name *"><input required maxLength={150} value={form.name} onChange={set("name")} className={inputClass} /></FormField>
      <FormField label="Type">
        <select value={form.type} onChange={set("type")} className={inputClass}>
          {ENTITY_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
      </FormField>
      {form.type === "person" && (
        <FormField label="Role">
          <select value={form.role} onChange={set("role")} className={inputClass}>
            <option value="">—</option>
            {PERSON_ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </FormField>
      )}
      <FormField label="Identity confidence">
        <select value={form.confidence} onChange={set("confidence")} className={inputClass}>
          {IDENTITY_CONFIDENCE.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
      </FormField>
      <FormField label="Aliases / other spellings (comma-separated)">
        <input value={form.aliases} onChange={set("aliases")} className={inputClass} placeholder='e.g. "Kiru, K. Rao"' />
      </FormField>
      <label className="flex items-center gap-2 self-end pb-2 text-sm">
        <input type="checkbox" checked={form.person_of_interest} onChange={set("person_of_interest")} /> Person / item of interest
      </label>
      <div className="sm:col-span-2">
        <FormField label="Description"><textarea rows={2} value={form.description} onChange={set("description")} className={inputClass} /></FormField>
      </div>
      <div className="sm:col-span-2">
        <FormField label="Investigator notes"><textarea rows={3} value={form.notes} onChange={set("notes")} className={inputClass} /></FormField>
      </div>
    </div>
  );
}

// Only the editable fields, with aliases as a list
const toBody = ({ name, type, role, confidence, person_of_interest, aliases, description, notes }) => ({
  name, type, role, confidence, person_of_interest, description, notes,
  aliases: aliases.split(",").map((a) => a.trim()).filter(Boolean),
});

function AddEntity({ caseId, onClose, onSaved }) {
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState("");
  async function save(e) {
    e.preventDefault();
    try {
      onSaved(await apiPost(`/cases/${caseId}/entities`, toBody(form)));
    } catch (err) {
      setError(err.message);
    }
  }
  return (
    <Modal title="Add entity" onClose={onClose} wide>
      <form onSubmit={save} className="space-y-3">
        <EntityFields form={form} setForm={setForm} />
        <ErrorText>{error}</ErrorText>
        <button className={primaryBtn}>Add</button>
      </form>
    </Modal>
  );
}

// Add a relationship from this entity to another one
function AddRelationship({ caseId, entity, onSaved }) {
  const { entities } = useCaseNav();
  const others = entities.filter((e) => e.id !== entity.id);
  const [form, setForm] = useState({ relation: "KNOWS", target_id: others[0]?.id ?? "", direction: "out", confidence: "probable", description: "" });
  const [error, setError] = useState("");
  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  async function save(e) {
    e.preventDefault();
    const [source_id, target_id] = form.direction === "out" ? [entity.id, form.target_id] : [form.target_id, entity.id];
    try {
      await apiPost(`/cases/${caseId}/relationships`, { source_id, target_id, relation: form.relation, confidence: form.confidence, description: form.description });
      onSaved();
    } catch (err) {
      setError(err.message);
    }
  }
  if (!others.length) return <p className="text-xs text-slate-400">Add another entity first.</p>;
  return (
    <form onSubmit={save} className="space-y-2 rounded-lg bg-slate-50 p-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <select value={form.direction} onChange={set("direction")} className={`${inputClass} !w-auto`}>
          <option value="out">{entity.name} →</option>
          <option value="in">→ {entity.name}</option>
        </select>
        <input list="relation-types" required value={form.relation} onChange={set("relation")} className={`${inputClass} !w-40`} />
        <datalist id="relation-types">{RELATION_TYPES.map((r) => <option key={r} value={r} />)}</datalist>
        <select value={form.target_id} onChange={set("target_id")} className={`${inputClass} !w-auto`}>
          {others.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
        <select value={form.confidence} onChange={set("confidence")} className={`${inputClass} !w-auto`}>
          {IDENTITY_CONFIDENCE.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
      </div>
      <input placeholder="Details / basis (optional)" value={form.description} onChange={set("description")} className={inputClass} />
      <ErrorText>{error}</ErrorText>
      <button className={smallBtn}>Add relationship</button>
    </form>
  );
}

// Everything about one entity (a "360° view"), with edit / merge / delete
function EntityPanel({ caseId, entityId, onClose }) {
  const { go, entities, reloadEntities } = useCaseNav();
  const { data, error, setError, reload } = useResource(`/entities/${entityId}`);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [mergeIds, setMergeIds] = useState([]);
  const [addRel, setAddRel] = useState(false);

  useEffect(() => {
    if (data) setForm({ ...EMPTY, ...data.entity, aliases: data.entity.aliases.join(", ") });
  }, [data]);

  if (error && !data) return <ErrorText>{error}</ErrorText>;
  if (!data) return <p className="text-sm text-slate-500">Loading...</p>;
  const e = data.entity;
  const isOwner = getUser()?.id === e.created_by.id;
  const candidates = entities.filter((x) => x.id !== e.id && x.type === e.type);

  async function run(fn) {
    try { await fn(); reload(); reloadEntities(); } catch (err) { setError(err.message); }
  }
  const save = (ev) => {
    ev.preventDefault();
    const reason = askReason(`Save changes to "${e.name}"?`);
    if (reason === null) return;
    run(async () => { await apiPut(`/entities/${e.id}`, toBody(form), { reason }); setEditing(false); });
  };
  const merge = () => {
    const names = mergeIds.map((id) => entities.find((x) => x.id === id)?.name).join(", ");
    const reason = askReason(`Merge ${names} INTO "${e.name}"? Their detections, relationships and events move here.`);
    if (reason === null) return;
    run(async () => { await apiPost(`/entities/${e.id}/merge`, { source_ids: mergeIds }, { reason }); setMergeIds([]); });
  };
  const remove = async () => {
    const reason = askReason(`Delete "${e.name}"? Its detections go back to the review queue.`);
    if (reason === null) return;
    try { await apiDelete(`/entities/${e.id}`, { reason }); reloadEntities(); onClose(); } catch (err) { setError(err.message); }
  };
  const setRel = (rel, status) => run(async () => {
    const reason = askReason(`${status === "confirmed" ? "Confirm" : "Reject"} this relationship?`);
    if (reason !== null) await apiPut(`/relationships/${rel.id}`, { status }, { reason });
  });

  return (
    <div className="space-y-4">
      <button onClick={onClose} className="text-sm text-blue-600 hover:underline">← All entities</button>
      <ErrorText>{error}</ErrorText>

      <div className="flex flex-wrap items-start gap-4 rounded-xl bg-white p-5 shadow-sm">
        <EntityAvatar entity={e} size={72} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-xl font-bold text-slate-900">{e.name}</h3>
            {e.person_of_interest && <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800">★ Person of interest</span>}
            <OptionBadge options={ENTITY_TYPES} value={e.type} />
            {e.role && <RoleBadge value={e.role} />}
            <OptionBadge options={IDENTITY_CONFIDENCE} value={e.confidence} prefix="Identity" />
          </div>
          {e.aliases.length > 0 && <p className="text-sm text-slate-500">Also known as: {e.aliases.join(", ")}</p>}
          {e.description && <p className="mt-1 text-sm text-slate-700">{e.description}</p>}
          {e.notes && <p className="mt-1 whitespace-pre-wrap text-sm italic text-slate-600">Notes: {e.notes}</p>}
          <p className="mt-1 text-xs text-slate-400">
            Added by {e.created_by.name} ({e.origin === "ai" ? "AI proposal" : e.origin}), {formatDateTime(e.created_at)}
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => go("graph", e.id)} className={secondaryBtn}>Show in graph</button>
          <button onClick={() => setEditing(!editing)} className={secondaryBtn}>{editing ? "Cancel" : "Edit"}</button>
        </div>
      </div>

      {editing && (
        <Card title="Edit entity">
          <form onSubmit={save} className="space-y-3">
            <EntityFields form={form} setForm={setForm} />
            <button className={primaryBtn}>Save changes</button>
          </form>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card title={`Seen in evidence (${data.detections.length})`}>
          {data.detections.length === 0 && <p className="text-sm text-slate-400">Not identified in any evidence yet.</p>}
          <div className="flex flex-wrap gap-3">
            {data.detections.map((d) => (
              <button key={d.id} onClick={() => go("evidence", d.evidence_id)} className="text-left text-xs hover:underline" title={d.description}>
                {d.box.length > 0 ? <Crop evidenceId={d.evidence_id} box={d.box} size={64} /> : <div className="flex h-16 w-16 items-center justify-center rounded-md bg-slate-100 font-mono">{d.temp_id}</div>}
                <span className="font-mono">{d.temp_id}</span> · <OptionBadge options={IDENTITY_CONFIDENCE} value={d.link_confidence} />
              </button>
            ))}
          </div>
        </Card>

        <Card title="Statements">
          {data.statements_given.map((s) => (
            <p key={s.id} className="text-sm">
              Gave a statement as <b>{s.role}</b>{" "}
              <button onClick={() => go("statements", s.id)} className="text-blue-600 hover:underline">(open)</button>
            </p>
          ))}
          {data.mentions.length === 0 && data.statements_given.length === 0 && <p className="text-sm text-slate-400">Not mentioned in any statement.</p>}
          <ul className="mt-1 space-y-2">
            {data.mentions.map((m) => (
              <li key={m.statement_id} className="text-sm">
                <button onClick={() => go("statements", m.statement_id)} className="font-medium text-blue-600 hover:underline">{m.person_name}</button>
                <span className="text-slate-500"> ({m.role}) mentions “{m.matched}”:</span>
                <p className="text-xs italic text-slate-600">{m.snippet}</p>
              </li>
            ))}
          </ul>
        </Card>

        <Card title={`Relationships (${data.relationships.length})`} actions={<button onClick={() => setAddRel(!addRel)} className={smallBtn}>+ Add</button>}>
          {addRel && <AddRelationship caseId={caseId} entity={e} onSaved={() => { setAddRel(false); reload(); }} />}
          <ul className="mt-2 space-y-2">
            {data.relationships.map((r) => (
              <li key={r.id} className={`text-sm ${r.status === "rejected" ? "opacity-50 line-through" : ""}`}>
                <div className="flex flex-wrap items-center gap-1">
                  <EntityChip id={r.source_id} /> <span className="font-mono text-xs text-slate-600">{r.relation}</span> <EntityChip id={r.target_id} />
                  <OptionBadge options={SUGGESTION_STATUSES} value={r.status} />
                  <OptionBadge options={IDENTITY_CONFIDENCE} value={r.confidence} />
                  {r.status === "suggested" && (
                    <>
                      <button onClick={() => setRel(r, "confirmed")} className={smallBtn}>Confirm</button>
                      <button onClick={() => setRel(r, "rejected")} className={smallBtn}>Reject</button>
                    </>
                  )}
                </div>
                {r.description && <p className="text-xs text-slate-500">{r.description}</p>}
                {r.citations.length > 0 && <Citations items={r.citations} />}
              </li>
            ))}
          </ul>
        </Card>

        <Card title={`Timeline (${data.events.length})`}>
          {data.events.length === 0 && <p className="text-sm text-slate-400">No timeline events with this entity.</p>}
          <ol className="space-y-1 text-sm">
            {data.events.map((ev) => (
              <li key={ev.id}>
                <button onClick={() => go("timeline", ev.id)} className="hover:underline">
                  <span className="font-mono text-xs text-blue-700">{ev.occurred_at?.replace("T", " ") || "time ?"}</span> {ev.title}
                  {ev.location && <span className="text-slate-500"> · {ev.location}</span>}
                </button>
                {ev.status === "suggested" && <span className="ml-1 text-[11px] text-violet-700">(AI suggestion)</span>}
              </li>
            ))}
          </ol>
        </Card>

        <Card title="Merge duplicates into this entity">
          {candidates.length === 0 ? <p className="text-sm text-slate-400">No other {e.type} entities.</p> : (
            <>
              <div className="flex flex-wrap gap-2">
                {candidates.map((c) => (
                  <label key={c.id} className="flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-sm">
                    <input type="checkbox" checked={mergeIds.includes(c.id)}
                      onChange={(ev) => setMergeIds(ev.target.checked ? [...mergeIds, c.id] : mergeIds.filter((x) => x !== c.id))} />
                    {c.name}
                  </label>
                ))}
              </div>
              <button onClick={merge} disabled={!mergeIds.length} className={`${secondaryBtn} mt-2`}>Merge selected into {e.name}</button>
            </>
          )}
        </Card>

        <Card title="Leads">
          {data.leads.length === 0 && <p className="text-sm text-slate-400">No leads about this entity.</p>}
          {data.leads.map((l) => <p key={l.id} className="text-sm">• {l.title} <span className="text-xs text-slate-500">({l.status})</span></p>)}
        </Card>
      </div>

      <Card title="History (audit trail)">
        <ul className="space-y-1 text-xs">
          {data.history.map((h) => (
            <li key={h.id}>
              <span className="text-slate-400">{formatDateTime(h.at)}</span> · <b>{h.actor.name}</b> · {h.summary}
              {h.reason && <span className="italic text-slate-500"> - “{h.reason}”</span>}
            </li>
          ))}
        </ul>
      </Card>
      {isOwner && <button onClick={remove} className={dangerLink}>Delete entity</button>}
    </div>
  );
}

// Review queue: every detection in the case still waiting for an officer
function ReviewQueue({ caseId }) {
  const { go } = useCaseNav();
  const pending = useResource(`/cases/${caseId}/detections?status=pending`);
  const evidence = useResource(`/cases/${caseId}/evidence`);
  const byId = useMemo(() => Object.fromEntries((evidence.data ?? []).map((e) => [e.id, e])), [evidence.data]);
  const list = pending.data ?? [];

  return (
    <Card title={`Review queue (${list.length})`}
      actions={<span className="text-xs text-slate-500">AI detections waiting for a human decision</span>}>
      {list.length === 0 && <p className="text-sm text-slate-400">Nothing to review. Process evidence to detect faces, vehicles and objects.</p>}
      <div className="grid max-h-[560px] grid-cols-1 gap-2 overflow-y-auto md:grid-cols-2">
        {list.map((d) => (
          <div key={d.id}>
            <button onClick={() => go("evidence", d.evidence_id)} className="mb-0.5 text-[11px] text-blue-600 hover:underline">
              in “{byId[d.evidence_id]?.title ?? "evidence"}” →
            </button>
            <DetectionCard det={d} evidence={byId[d.evidence_id]}
              onChange={(u) => pending.setData(list.map((x) => (x.id === u.id ? u : x)).filter((x) => x.status === "pending"))} />
          </div>
        ))}
      </div>
    </Card>
  );
}

export default function EntitiesTab({ caseId }) {
  const { focus, go, entities, reloadEntities } = useCaseNav();
  const [type, setType] = useState("all");
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const rules = useResource(`/cases/${caseId}/correlations/rules`);

  if (focus) return <EntityPanel key={focus} caseId={caseId} entityId={focus} onClose={() => go("entities")} />;

  async function extract() {
    setExtracting(true);
    setError("");
    try {
      const r = await apiPost(`/cases/${caseId}/extract`);
      setMessage(`AI proposed ${r.entities_created} new entities (reused ${r.entities_reused}), ${r.relationships} relationships and ${r.events} timeline events. Review them below, in the Graph and in the Timeline.`);
      reloadEntities();
      rules.reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setExtracting(false);
    }
  }

  const duplicates = (rules.data ?? []).filter((r) => r.kind === "possible_duplicate");
  const shown = entities.filter((e) => (type === "all" || e.type === type)
    && (!q || [e.name, ...e.aliases].some((n) => n.toLowerCase().includes(q.toLowerCase()))));
  const typeCounts = Object.fromEntries(ENTITY_TYPES.map((t) => [t.value, entities.filter((e) => e.type === t.value).length]));

  return (
    <div className="space-y-4">
      <ReviewQueue caseId={caseId} />

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white p-5 shadow-sm">
        <p className="max-w-2xl text-sm text-slate-600">
          The <b>entity register</b> holds every verified person, vehicle, object and place in this case.
          Entities come from your labels, from statements, or from AI proposals (marked <i>unverified</i> until you check them).
        </p>
        <div className="flex gap-2">
          <button onClick={extract} disabled={extracting} className={secondaryBtn}>
            {extracting ? "Reading statements..." : "AI: propose from statements"}
          </button>
          <button onClick={() => setAdding(true)} className={primaryBtn}>+ Add entity</button>
        </div>
      </div>
      {extracting && <Thinking text="AI is reading the statements for people, vehicles, places, relationships and events" />}
      {message && <p className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{message}</p>}
      <ErrorText>{error}</ErrorText>

      {duplicates.length > 0 && (
        <Card title="Possible duplicates">
          <ul className="space-y-1 text-sm">
            {duplicates.map((d, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2">
                {d.title}
                <button onClick={() => go("entities", d.entity_ids[0])} className={smallBtn}>Review & merge</button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Segmented value={type} onChange={setType} options={[
          { value: "all", label: `All (${entities.length})` },
          ...ENTITY_TYPES.filter((t) => typeCounts[t.value]).map((t) => ({ value: t.value, label: `${t.label} (${typeCounts[t.value]})` })),
        ]} />
        <input placeholder="Search name or alias" value={q} onChange={(e) => setQ(e.target.value)} className={`${inputClass} !w-56`} />
      </div>

      {shown.length === 0 && <EmptyState>No entities yet. Label detections in the review queue, record statements, or add one.</EmptyState>}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {shown.map((e) => (
          <button key={e.id} onClick={() => go("entities", e.id)}
            className="flex items-center gap-3 rounded-xl bg-white p-4 text-left shadow-sm hover:ring-2 hover:ring-blue-200">
            <EntityAvatar entity={e} size={48} />
            <div className="min-w-0">
              <p className="truncate font-semibold text-slate-800">
                {e.person_of_interest && <span className="text-red-600">★ </span>}{e.name}
              </p>
              <div className="mt-1 flex flex-wrap gap-1">
                <OptionBadge options={ENTITY_TYPES} value={e.type} />
                {e.role && <RoleBadge value={e.role} />}
                <OptionBadge options={IDENTITY_CONFIDENCE} value={e.confidence} />
                {e.origin === "ai" && <span className="rounded-full bg-violet-100 px-2 py-0.5 text-xs text-violet-800">AI proposal</span>}
              </div>
              {e.aliases.length > 0 && <p className="mt-1 truncate text-xs text-slate-500">aka {e.aliases.join(", ")}</p>}
            </div>
          </button>
        ))}
      </div>

      {adding && <AddEntity caseId={caseId} onClose={() => setAdding(false)}
        onSaved={(e) => { setAdding(false); reloadEntities(); rules.reload(); go("entities", e.id); }} />}
    </div>
  );
}
