import { useEffect, useState } from "react";
import { apiDelete, apiPost, apiPut } from "../../../api/client.js";
import { LevelBadge, OptionBadge, VerdictBadge } from "../../../components/Badges.jsx";
import Citations, { DroppedNote } from "../../../components/Citations.jsx";
import EntityChip from "../../../components/EntityChip.jsx";
import FormField, { inputClass } from "../../../components/FormField.jsx";
import {
  AIHeader, BulletList, Card, EmptyState, ErrorText, Modal, Segmented, Thinking, askReason, primaryBtn, secondaryBtn, smallBtn,
} from "../../../components/ui.jsx";
import { EVENT_SOURCES, LEVELS, SUGGESTION_STATUSES, TIME_PRECISIONS, findOption } from "../../../constants/cases.js";
import useAnalysis from "../../../hooks/useAnalysis.js";
import useResource from "../../../hooks/useResource.js";
import { formatDate } from "../../../utils/format.js";
import { useCaseNav } from "../caseNav.js";

const EMPTY = {
  occurred_at: "", precision: "exact", title: "", description: "", actor_ids: [], location: "",
  evidence_ids: [], statement_ids: [], confidence: "medium", notes: "",
};

// "2026-10-10T09:30" -> minutes since 1970, for the gaps between events
const minutes = (t) => (t && t.includes("T") ? Date.parse(`${t.slice(0, 16)}:00Z`) / 60000 : null);

function gapText(mins) {
  if (mins < 60) return `${mins} min later`;
  const h = Math.floor(mins / 60);
  return h < 48 ? `${h} h ${mins % 60} min later` : `${Math.round(h / 24)} days later`;
}

// Tick boxes for choosing several items (people, evidence, statements)
function MultiPick({ label, items, value, onChange }) {
  if (!items.length) return null;
  return (
    <FormField label={label}>
      <div className="flex max-h-28 flex-wrap gap-1 overflow-y-auto rounded-md border border-slate-200 p-2">
        {items.map((it) => (
          <label key={it.id} className={`flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-xs ${value.includes(it.id) ? "bg-blue-100" : "bg-slate-50"}`}>
            <input type="checkbox" className="hidden" checked={value.includes(it.id)}
              onChange={(e) => onChange(e.target.checked ? [...value, it.id] : value.filter((x) => x !== it.id))} />
            {it.label}
          </label>
        ))}
      </div>
    </FormField>
  );
}

function EventForm({ caseId, editing, evidence, statements, onClose, onSaved }) {
  const { entities } = useCaseNav();
  const [form, setForm] = useState(editing ? { ...EMPTY, ...editing } : EMPTY);
  const [error, setError] = useState("");
  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  async function save(e) {
    e.preventDefault();
    const body = Object.fromEntries(Object.keys(EMPTY).map((k) => [k, form[k]]));
    try {
      if (editing) {
        const reason = askReason("Save changes to this event?");
        if (reason === null) return;
        await apiPut(`/events/${editing.id}`, body, { reason });
      } else {
        await apiPost(`/cases/${caseId}/events`, body);
      }
      onSaved();
    } catch (err) {
      setError(err.message);
    }
  }

  // People first, then everything else
  const actors = [...entities].sort((a, b) => (a.type === "person" ? 0 : 1) - (b.type === "person" ? 0 : 1))
    .map((e) => ({ id: e.id, label: e.name }));
  return (
    <Modal title={editing ? "Edit event" : "Add timeline event"} onClose={onClose} wide>
      <form onSubmit={save} className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <FormField label="When">
            <input type="datetime-local" value={form.occurred_at.length === 10 ? `${form.occurred_at}T00:00` : form.occurred_at.slice(0, 16)}
              onChange={set("occurred_at")} className={inputClass} />
          </FormField>
          <FormField label="Time precision">
            <select value={form.precision} onChange={set("precision")} className={inputClass}>
              {TIME_PRECISIONS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
          </FormField>
          <FormField label="Certainty">
            <select value={form.confidence} onChange={set("confidence")} className={inputClass}>
              {LEVELS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
            </select>
          </FormField>
        </div>
        <FormField label="What happened *">
          <input required minLength={2} maxLength={300} value={form.title} onChange={set("title")} className={inputClass} placeholder="e.g. Kiran entered the shop" />
        </FormField>
        <FormField label="Where">
          <input maxLength={300} value={form.location} onChange={set("location")} className={inputClass} />
        </FormField>
        <MultiPick label="Who (entities)" items={actors} value={form.actor_ids} onChange={(v) => setForm({ ...form, actor_ids: v })} />
        <MultiPick label="Supporting evidence" items={evidence.map((e) => ({ id: e.id, label: e.title }))} value={form.evidence_ids}
          onChange={(v) => setForm({ ...form, evidence_ids: v })} />
        <MultiPick label="Supporting statements" items={statements.map((s) => ({ id: s.id, label: s.person_name }))} value={form.statement_ids}
          onChange={(v) => setForm({ ...form, statement_ids: v })} />
        <FormField label="Notes">
          <textarea rows={2} value={form.notes} onChange={set("notes")} className={inputClass} />
        </FormField>
        <ErrorText>{error}</ErrorText>
        <button className={primaryBtn}>{editing ? "Save" : "Add event"}</button>
      </form>
    </Modal>
  );
}

function EventRow({ ev, evidenceById, statementById, highlighted, onEdit, onChanged, setError }) {
  const sources = [
    ...ev.evidence_ids.filter((id) => evidenceById[id]).map((id) => ({ kind: "evidence", id, label: evidenceById[id].title })),
    ...ev.statement_ids.filter((id) => statementById[id]).map((id) => ({ kind: "statement", id, label: statementById[id].person_name })),
  ];

  async function setStatus(status) {
    const reason = askReason(`${status === "confirmed" ? "Confirm" : "Reject"} "${ev.title}"?`);
    if (reason === null) return;
    try { await apiPut(`/events/${ev.id}`, { status }, { reason }); onChanged(); } catch (err) { setError(err.message); }
  }
  async function remove() {
    const reason = askReason(`Delete "${ev.title}"?`);
    if (reason === null) return;
    try { await apiDelete(`/events/${ev.id}`, { reason }); onChanged(); } catch (err) { setError(err.message); }
  }

  const time = ev.occurred_at.includes("T") ? ev.occurred_at.slice(11, 16) : "--:--";
  return (
    <div id={`event-${ev.id}`} className={`relative ml-24 rounded-lg border p-3 ${highlighted ? "border-blue-500 ring-2 ring-blue-100" : "border-slate-200"} ${ev.status === "suggested" ? "border-dashed bg-violet-50/40" : "bg-white"} ${ev.status === "rejected" ? "opacity-50" : ""}`}>
      <span className="absolute -left-24 top-3 w-20 text-right font-mono text-sm font-semibold text-blue-700">
        {time}{ev.precision === "approximate" && <span className="text-slate-400">~</span>}
      </span>
      <span className={`absolute -left-[13px] top-4 h-3 w-3 rounded-full border-2 border-white ${ev.status === "confirmed" ? "bg-blue-600" : "bg-violet-400"}`} />
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium text-slate-800">{ev.title}</p>
          <div className="mt-1 flex flex-wrap items-center gap-1 text-xs text-slate-500">
            {ev.actor_ids.map((id) => <EntityChip key={id} id={id} />)}
            {ev.actor_names.map((n) => <span key={n} className="rounded-full bg-slate-50 px-2 py-0.5 italic" title="Not yet linked to an entity">{n}</span>)}
            {ev.location && <span>📍 {ev.location}</span>}
            {ev.time_text && !ev.time_text.startsWith(ev.occurred_at) && <span>· stated as “{ev.time_text}”</span>}
          </div>
          {(sources.length > 0 || ev.citations.length > 0) && (
            <div className="mt-1"><Citations items={sources.length ? sources : ev.citations} warnEmpty={false} /></div>
          )}
          {ev.notes && <p className="mt-1 text-xs italic text-slate-500">{ev.notes}</p>}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1">
          <span className="text-[11px] text-slate-400">{findOption(EVENT_SOURCES, ev.source).label}</span>
          <OptionBadge options={SUGGESTION_STATUSES} value={ev.status} />
          <LevelBadge value={ev.confidence} />
        </div>
      </div>
      <div className="mt-2 flex gap-1">
        {ev.status === "suggested" && (
          <>
            <button onClick={() => setStatus("confirmed")} className={smallBtn}>Confirm</button>
            <button onClick={() => setStatus("rejected")} className={smallBtn}>Reject</button>
          </>
        )}
        <button onClick={() => onEdit(ev)} className={smallBtn}>Edit</button>
        <button onClick={remove} className={smallBtn}>Delete</button>
      </div>
    </div>
  );
}

function Alibis({ caseId }) {
  const { saved, loading, running, error, run } = useAnalysis(caseId, "alibis");
  const r = saved?.result;
  return (
    <div className="space-y-4">
      <AIHeader description="Checks every alibi against the reconstructed timeline, the evidence and the other statements."
        saved={saved} running={running} onRun={run} runLabel="alibi check" />
      {running && <Thinking text="Checking alibis" />}
      <ErrorText>{error}</ErrorText>
      {!loading && !r && !running && <EmptyState>Not run yet.</EmptyState>}
      {r && (
        <>
          <DroppedNote n={r.dropped_citations} />
          {r.alibis.length === 0 && <p className="text-sm text-slate-400">No alibis were given.</p>}
          {r.alibis.map((a, i) => (
            <div key={i} className="rounded-lg border border-slate-200 bg-white p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="font-medium text-slate-800">{a.person}</p>
                <VerdictBadge value={a.verdict} />
              </div>
              <p className="mt-1 text-sm italic text-slate-600">“{a.claimed_alibi}”</p>
              <p className="mt-2 text-sm text-slate-700">{a.reasoning}</p>
              <div className="mt-1"><Citations items={a.citations} /></div>
            </div>
          ))}
          {r.gaps.length > 0 && <Card><BulletList title="Gaps in the timeline" items={r.gaps} /></Card>}
        </>
      )}
    </div>
  );
}

export default function TimelineTab({ caseId }) {
  const { focus, entities, reloadEntities } = useCaseNav();
  const events = useResource(`/cases/${caseId}/events`);
  const evidence = useResource(`/cases/${caseId}/evidence`);
  const statements = useResource(`/cases/${caseId}/statements`);
  const [status, setStatus] = useState("active");
  const [person, setPerson] = useState("");
  const [form, setForm] = useState(null); // null | "new" | event
  const [extracting, setExtracting] = useState(false);
  const [error, setError] = useState("");

  // Opened from a citation: scroll to that event
  useEffect(() => {
    if (focus && events.data) document.getElementById(`event-${focus}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [focus, events.data]);

  const evidenceById = Object.fromEntries((evidence.data ?? []).map((e) => [e.id, e]));
  const statementById = Object.fromEntries((statements.data ?? []).map((s) => [s.id, s]));
  const all = events.data ?? [];
  const shown = all.filter((e) => (status === "active" ? e.status !== "rejected" : e.status === status)
    && (!person || e.actor_ids.includes(person)));

  // Group by day
  const days = [];
  for (const ev of shown) {
    const day = ev.occurred_at ? ev.occurred_at.slice(0, 10) : "Time unknown";
    if (days.at(-1)?.day !== day) days.push({ day, events: [] });
    days.at(-1).events.push(ev);
  }

  async function extract() {
    setExtracting(true);
    setError("");
    try {
      await apiPost(`/cases/${caseId}/extract`);
      events.reload();
      reloadEntities();
    } catch (err) {
      setError(err.message);
    } finally {
      setExtracting(false);
    }
  }

  const suggested = all.filter((e) => e.status === "suggested").length;
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
      <div className="space-y-4 xl:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white p-5 shadow-sm">
          <p className="max-w-xl text-sm text-slate-600">
            One chronological timeline from <b>officer entries</b>, <b>file metadata</b> (photo time) and <b>AI suggestions</b>{" "}
            from evidence and statements. Suggestions are dashed until you confirm them.
          </p>
          <div className="flex gap-2">
            <button onClick={extract} disabled={extracting} className={secondaryBtn}>{extracting ? "Reading..." : "AI: events from statements"}</button>
            <button onClick={() => setForm("new")} className={primaryBtn}>+ Add event</button>
          </div>
        </div>
        {extracting && <Thinking text="AI is extracting who did what, where and when" />}
        <ErrorText>{error || events.error}</ErrorText>

        <div className="flex flex-wrap items-center gap-3">
          <Segmented value={status} onChange={setStatus} options={[
            { value: "active", label: `All (${all.filter((e) => e.status !== "rejected").length})` },
            { value: "confirmed", label: "Confirmed" },
            { value: "suggested", label: `To review (${suggested})` },
            { value: "rejected", label: "Rejected" },
          ]} />
          <select value={person} onChange={(e) => setPerson(e.target.value)} className={`${inputClass} !w-auto !py-1`}>
            <option value="">Everyone</option>
            {entities.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        </div>

        {!events.loading && shown.length === 0 && <EmptyState>No events. Add one, process evidence, or let the AI read the statements.</EmptyState>}
        {days.map(({ day, events: list }) => (
          <div key={day}>
            <h4 className="mb-2 text-sm font-semibold text-slate-700">{day === "Time unknown" ? day : formatDate(day)}</h4>
            <ol className="relative ml-2 space-y-2 border-l-2 border-slate-200 pl-0">
              {list.map((ev, i) => {
                const gap = i > 0 ? minutes(ev.occurred_at) - minutes(list[i - 1].occurred_at) : null;
                return (
                  <li key={ev.id}>
                    {gap > 0 && <p className="ml-24 py-0.5 text-[11px] text-slate-400">⋮ {gapText(gap)}</p>}
                    <EventRow ev={ev} evidenceById={evidenceById} statementById={statementById} highlighted={ev.id === focus}
                      onEdit={setForm} onChanged={events.reload} setError={setError} />
                  </li>
                );
              })}
            </ol>
          </div>
        ))}
      </div>

      <div><Alibis caseId={caseId} /></div>

      {form && (
        <EventForm caseId={caseId} editing={form === "new" ? null : form} evidence={evidence.data ?? []} statements={statements.data ?? []}
          onClose={() => setForm(null)} onSaved={() => { setForm(null); events.reload(); }} />
      )}
    </div>
  );
}
