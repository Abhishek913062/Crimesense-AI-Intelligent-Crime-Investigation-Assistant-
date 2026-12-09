import { useState } from "react";
import { apiDelete, apiPost, apiPut } from "../../../api/client.js";
import { getUser } from "../../../auth.js";
import { LevelBadge, OptionBadge } from "../../../components/Badges.jsx";
import Citations from "../../../components/Citations.jsx";
import EntityChip from "../../../components/EntityChip.jsx";
import FormField, { inputClass } from "../../../components/FormField.jsx";
import { Card, EmptyState, ErrorText, ProgressBar, Segmented, askReason, primaryBtn, smallBtn } from "../../../components/ui.jsx";
import { LEAD_STATUSES, LEVELS } from "../../../constants/cases.js";
import useResource from "../../../hooks/useResource.js";
import { formatDate, formatDateTime } from "../../../utils/format.js";

const EMPTY = { title: "", description: "", priority: "medium", assigned_to_id: "", due_date: "" };
const SOURCE_LABEL = { manual: "Officer", recommendation: "AI recommendation", correlation: "Correlation", intelligence: "AI insight" };

function LeadForm({ caseId, officers, onSaved }) {
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState("");
  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  async function save(e) {
    e.preventDefault();
    try {
      await apiPost(`/cases/${caseId}/leads`, { ...form, assigned_to_id: form.assigned_to_id || null, due_date: form.due_date || null });
      setForm(EMPTY);
      onSaved();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <Card title="New lead">
      <form onSubmit={save} className="grid grid-cols-1 gap-3 md:grid-cols-4">
        <div className="md:col-span-4">
          <FormField label="What needs to be done? *">
            <input required minLength={3} maxLength={300} value={form.title} onChange={set("title")} className={inputClass}
              placeholder="e.g. Trace the owner of scooter MH12-AB-45__" />
          </FormField>
        </div>
        <div className="md:col-span-4">
          <FormField label="Details"><textarea rows={2} value={form.description} onChange={set("description")} className={inputClass} /></FormField>
        </div>
        <FormField label="Priority">
          <select value={form.priority} onChange={set("priority")} className={inputClass}>
            {LEVELS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
          </select>
        </FormField>
        <FormField label="Assign to">
          <select value={form.assigned_to_id} onChange={set("assigned_to_id")} className={inputClass}>
            <option value="">Unassigned</option>
            {officers.map((o) => <option key={o.id} value={o.id}>{o.name} ({o.badge_number})</option>)}
          </select>
        </FormField>
        <FormField label="Due date"><input type="date" value={form.due_date} onChange={set("due_date")} className={inputClass} /></FormField>
        <div className="flex items-end"><button className={`${primaryBtn} w-full`}>Add lead</button></div>
        <ErrorText>{error}</ErrorText>
      </form>
    </Card>
  );
}

function LeadCard({ lead, officers, onChanged, setError }) {
  const overdue = lead.due_date && ["open", "in_progress"].includes(lead.status) && lead.due_date < new Date().toISOString().slice(0, 10);

  async function update(changes, question) {
    const reason = question ? askReason(question) : "";
    if (reason === null) return;
    try { await apiPut(`/leads/${lead.id}`, changes, { reason }); onChanged(); } catch (err) { setError(err.message); }
  }
  function setStatus(status) {
    if (status === "done") {
      const outcome = window.prompt("What was the outcome? (saved with the lead)", lead.outcome || "");
      if (outcome === null) return;
      return update({ status, outcome });
    }
    update({ status }, status === "dismissed" ? `Dismiss "${lead.title}"?` : "");
  }
  async function remove() {
    const reason = askReason(`Delete lead "${lead.title}"?`);
    if (reason === null) return;
    try { await apiDelete(`/leads/${lead.id}`, { reason }); onChanged(); } catch (err) { setError(err.message); }
  }

  return (
    <div className={`rounded-xl bg-white p-4 shadow-sm ${lead.status === "dismissed" ? "opacity-60" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-medium text-slate-800">{lead.title}</p>
          {lead.description && <p className="text-sm text-slate-600">{lead.description}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <LevelBadge value={lead.priority} />
          <OptionBadge options={LEAD_STATUSES} value={lead.status} />
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
        <span>{SOURCE_LABEL[lead.source]}</span>·
        <select value={lead.assigned_to?.id ?? ""} onChange={(e) => update({ assigned_to_id: e.target.value || null })}
          className="rounded border border-slate-200 px-1 py-0.5 text-xs">
          <option value="">Unassigned</option>
          {officers.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
        {lead.due_date && <span className={overdue ? "font-medium text-red-600" : ""}>due {formatDate(lead.due_date)}{overdue ? " (overdue)" : ""}</span>}
        <span>· created by {lead.created_by.name}, {formatDateTime(lead.created_at)}</span>
        {lead.entity_ids.map((id) => <EntityChip key={id} id={id} />)}
      </div>
      {lead.citations.length > 0 && <div className="mt-1"><Citations items={lead.citations} warnEmpty={false} /></div>}
      {lead.outcome && <p className="mt-2 rounded bg-green-50 p-2 text-sm text-green-800">Outcome: {lead.outcome}</p>}
      <div className="mt-2 flex flex-wrap gap-1">
        {lead.status === "open" && <button onClick={() => setStatus("in_progress")} className={smallBtn}>Start</button>}
        {["open", "in_progress"].includes(lead.status) && <button onClick={() => setStatus("done")} className={smallBtn}>Mark done</button>}
        {["open", "in_progress"].includes(lead.status) && <button onClick={() => setStatus("dismissed")} className={smallBtn}>Dismiss</button>}
        {["done", "dismissed"].includes(lead.status) && <button onClick={() => setStatus("open")} className={smallBtn}>Re-open</button>}
        {getUser()?.id === lead.created_by.id && <button onClick={remove} className={smallBtn}>Delete</button>}
      </div>
    </div>
  );
}

export default function LeadsTab({ caseId }) {
  const leads = useResource(`/cases/${caseId}/leads`);
  const officers = useResource("/officers");
  const [filter, setFilter] = useState("active");
  const [error, setError] = useState("");
  const all = leads.data ?? [];
  const active = all.filter((l) => l.status !== "dismissed");
  const done = active.filter((l) => l.status === "done").length;
  const shown = all.filter((l) => (filter === "active" ? ["open", "in_progress"].includes(l.status) : filter === "all" || l.status === filter));
  const mine = all.filter((l) => l.assigned_to?.id === getUser()?.id && ["open", "in_progress"].includes(l.status)).length;

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-600">
            Leads are the investigation's to-do list. Create them here, or with <b>+ Lead</b> from any AI insight,
            correlation or recommendation (its sources come along).
          </p>
          <div className="w-56">
            <p className="text-xs text-slate-500">{done} of {active.length} leads completed · {mine} assigned to you</p>
            <ProgressBar value={active.length ? done / active.length : 0} className="mt-1" />
          </div>
        </div>
      </Card>
      <LeadForm caseId={caseId} officers={officers.data ?? []} onSaved={leads.reload} />
      <ErrorText>{error || leads.error}</ErrorText>
      <Segmented value={filter} onChange={setFilter} options={[
        { value: "active", label: `Active (${all.filter((l) => ["open", "in_progress"].includes(l.status)).length})` },
        { value: "done", label: "Done" }, { value: "dismissed", label: "Dismissed" }, { value: "all", label: "All" },
      ]} />
      {!leads.loading && shown.length === 0 && <EmptyState>No leads here.</EmptyState>}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {shown.map((l) => <LeadCard key={l.id} lead={l} officers={officers.data ?? []} onChanged={leads.reload} setError={setError} />)}
      </div>
    </div>
  );
}
