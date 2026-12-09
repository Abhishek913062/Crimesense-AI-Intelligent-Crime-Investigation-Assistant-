import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { apiGet, apiPost, apiPut } from "../../api/client.js";
import FormField, { inputClass } from "../../components/FormField.jsx";
import { CRIME_TYPES, PRIORITIES, STATUSES } from "../../constants/cases.js";

const EMPTY = {
  title: "", crime_type: "theft", priority: "medium", status: "open",
  location: "", incident_date: "", description: "",
};

// One form for both "New Case" (/cases/new) and "Edit Case" (/cases/:id/edit)
export default function CaseForm() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  // When editing, load the existing case into the form
  useEffect(() => {
    if (!isEdit) return;
    apiGet(`/cases/${id}`)
      .then((c) => setForm({ ...EMPTY, ...c, incident_date: c.incident_date ?? "" }))
      .catch((err) => setError(err.message));
  }, [id, isEdit]);

  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setSaving(true);
    const body = {
      title: form.title,
      crime_type: form.crime_type,
      priority: form.priority,
      status: form.status,
      location: form.location,
      description: form.description,
      incident_date: form.incident_date || null, // empty date input -> no date
    };
    try {
      const saved = isEdit ? await apiPut(`/cases/${id}`, body) : await apiPost("/cases", body);
      navigate(`/cases/${saved.id}`);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }

  return (
    <div className="max-w-3xl space-y-4">
      <h2 className="text-2xl font-bold text-slate-900">{isEdit ? "Edit Case" : "New Case"}</h2>

      <form onSubmit={handleSubmit} className="rounded-xl bg-white p-6 shadow-sm space-y-4">
        <FormField label="Title *">
          <input required minLength={3} maxLength={200} value={form.title} onChange={set("title")}
            className={inputClass} placeholder="e.g. Jewellery store break-in" />
        </FormField>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <FormField label="Crime type">
            <select value={form.crime_type} onChange={set("crime_type")} className={inputClass}>
              {CRIME_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </FormField>
          <FormField label="Priority">
            <select value={form.priority} onChange={set("priority")} className={inputClass}>
              {PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
          </FormField>
          <FormField label="Status">
            <select value={form.status} onChange={set("status")} className={inputClass}>
              {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </FormField>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <FormField label="Location">
            <input maxLength={300} value={form.location} onChange={set("location")} className={inputClass} />
          </FormField>
          <FormField label="Incident date">
            <input type="date" value={form.incident_date} onChange={set("incident_date")} className={inputClass} />
          </FormField>
        </div>

        <FormField label="Description">
          <textarea rows={6} maxLength={5000} value={form.description} onChange={set("description")}
            className={inputClass} placeholder="What happened? Key facts known so far..." />
        </FormField>

        {error && <p className="text-sm text-red-600">{error}</p>}

        <div className="flex gap-3">
          <button type="submit" disabled={saving}
            className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
            {saving ? "Saving..." : isEdit ? "Save changes" : "Create case"}
          </button>
          <Link to={isEdit ? `/cases/${id}` : "/cases"}
            className="rounded-md border border-slate-300 px-4 py-2 text-sm hover:bg-slate-50">
            Cancel
          </Link>
        </div>
      </form>
    </div>
  );
}
