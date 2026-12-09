import { useEffect, useState } from "react";
import { apiDelete, apiGet, apiPost, apiPut } from "../../../api/client.js";
import { getUser } from "../../../auth.js";
import { RoleBadge } from "../../../components/Badges.jsx";
import EntityChip from "../../../components/EntityChip.jsx";
import FormField, { inputClass } from "../../../components/FormField.jsx";
import { BulletList, Card, EmptyState, ErrorText, Thinking, askReason, dangerLink, primaryBtn, secondaryBtn } from "../../../components/ui.jsx";
import { PERSON_ROLES } from "../../../constants/cases.js";
import { formatDate, formatDateTime } from "../../../utils/format.js";
import { useCaseNav } from "../caseNav.js";

const EMPTY = { person_name: "", role: "witness", statement_date: "", content: "" };

// Add a new statement, or edit one when `editing` is set
function StatementForm({ caseId, editing, onSaved, onCancel }) {
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setForm(editing ? { ...editing, statement_date: editing.statement_date ?? "" } : EMPTY);
  }, [editing]);

  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setSaving(true);
    const body = {
      person_name: form.person_name,
      role: form.role,
      content: form.content,
      statement_date: form.statement_date || null,
    };
    let reason = "";
    if (editing) {
      reason = askReason(`Save changes to the statement of ${editing.person_name}?`);
      if (reason === null) return setSaving(false);
    }
    try {
      const saved = editing
        ? await apiPut(`/statements/${editing.id}`, body, { reason })
        : await apiPost(`/cases/${caseId}/statements`, body);
      onSaved(saved, Boolean(editing));
      setForm(EMPTY);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card title={editing ? `Edit statement of ${editing.person_name}` : "Record a statement"}>
      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <FormField label="Person name *">
            <input required maxLength={150} value={form.person_name} onChange={set("person_name")} className={inputClass} />
          </FormField>
          <FormField label="Role">
            <select value={form.role} onChange={set("role")} className={inputClass}>
              {PERSON_ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
          </FormField>
          <FormField label="Statement date">
            <input type="date" value={form.statement_date} onChange={set("statement_date")} className={inputClass} />
          </FormField>
        </div>
        <FormField label="Statement *">
          <textarea required minLength={10} maxLength={20000} rows={6} value={form.content} onChange={set("content")}
            className={inputClass} placeholder="Write the statement in the person's own words, including times and places..." />
        </FormField>
        <ErrorText>{error}</ErrorText>
        <div className="flex gap-2">
          <button type="submit" disabled={saving} className={primaryBtn}>
            {saving ? "Saving..." : editing ? "Save changes" : "Add statement"}
          </button>
          {editing && <button type="button" onClick={onCancel} className={secondaryBtn}>Cancel</button>}
        </div>
      </form>
    </Card>
  );
}

function StatementCard({ s, highlighted, onChange, onEdit, onDelete }) {
  const [analysing, setAnalysing] = useState(false);
  const [error, setError] = useState("");
  const a = s.analysis;
  const isOwner = getUser()?.id === s.recorded_by.id;

  async function analyse() {
    setAnalysing(true);
    setError("");
    try {
      onChange(await apiPost(`/statements/${s.id}/analyze`));
    } catch (err) {
      setError(err.message);
    } finally {
      setAnalysing(false);
    }
  }

  async function remove() {
    if (!window.confirm(`Delete the statement of ${s.person_name}?`)) return;
    const reason = askReason("Why is this statement being deleted?");
    if (reason === null) return;
    try {
      await apiDelete(`/statements/${s.id}`, { reason });
      onDelete(s.id);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <Card className={highlighted ? "ring-2 ring-blue-400" : ""}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h4 className="font-semibold text-slate-800">{s.person_name}</h4>
            <RoleBadge value={s.role} />
            {s.entity_id && <EntityChip id={s.entity_id} />}
          </div>
          <p className="text-xs text-slate-500">
            Given on {formatDate(s.statement_date)} · recorded by {s.recorded_by.name}, {formatDateTime(s.created_at)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => onEdit(s)} className={secondaryBtn}>Edit</button>
          <button onClick={analyse} disabled={analysing} className={primaryBtn}>
            {analysing ? "Analysing..." : a ? "Re-analyse" : "Analyse with AI"}
          </button>
        </div>
      </div>

      <p className="mt-3 whitespace-pre-wrap rounded-lg border-l-4 border-slate-200 pl-3 text-sm italic text-slate-700">
        {s.content}
      </p>
      {isOwner && <button onClick={remove} className={`${dangerLink} mt-2`}>Delete</button>}

      {analysing && <div className="mt-4"><Thinking text="AI is reading the statement" /></div>}
      <ErrorText>{error}</ErrorText>

      {a && !analysing && (
        <div className="mt-4 space-y-3 rounded-lg bg-slate-50 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-sm font-semibold text-slate-800">AI statement analysis</h4>
            <span className="rounded-full bg-white px-2 py-0.5 text-xs text-slate-600">Tone: {a.tone}</span>
          </div>
          <p className="text-sm text-slate-700">{a.summary}</p>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <BulletList title="Key claims" items={a.key_claims} />
            <BulletList title="Red flags" items={a.red_flags} />
            <BulletList title="Credibility notes" items={a.credibility_notes} />
            <BulletList title="Follow-up questions" items={a.follow_up_questions} />
            <BulletList title="People mentioned" items={a.people_mentioned} />
            <BulletList title="Places mentioned" items={a.places_mentioned} />
            <BulletList title="Times mentioned" items={a.times_mentioned} />
          </div>
        </div>
      )}
    </Card>
  );
}

export default function StatementsTab({ caseId }) {
  const { focus, reloadEntities } = useCaseNav();
  const [items, setItems] = useState(null);
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    apiGet(`/cases/${caseId}/statements`).then(setItems).catch((err) => setError(err.message));
  }, [caseId]);

  const replace = (updated) => setItems(items.map((i) => (i.id === updated.id ? updated : i)));

  // Opened from a citation: scroll to that statement
  useEffect(() => {
    if (focus && items) document.getElementById(`statement-${focus}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [focus, items]);

  function handleSaved(saved, wasEdit) {
    if (wasEdit) replace(saved);
    else setItems([...items, saved]);
    reloadEntities(); // a new statement may have added the speaker as an entity
    setEditing(null);
  }

  function startEdit(s) {
    setEditing(s);
    document.querySelector("main")?.scrollTo({ top: 0, behavior: "smooth" }); // page scrolls inside <main>
  }

  return (
    <div className="space-y-4">
      <StatementForm caseId={caseId} editing={editing} onSaved={handleSaved} onCancel={() => setEditing(null)} />
      <ErrorText>{error}</ErrorText>
      {items === null && !error && <p className="text-sm text-slate-500">Loading...</p>}
      {items?.length === 0 && <EmptyState>No statements recorded yet.</EmptyState>}
      {items?.map((s) => (
        <div key={s.id} id={`statement-${s.id}`}>
          <StatementCard s={s} highlighted={s.id === focus} onChange={replace} onEdit={startEdit}
            onDelete={(id) => setItems(items.filter((i) => i.id !== id))} />
        </div>
      ))}
    </div>
  );
}
