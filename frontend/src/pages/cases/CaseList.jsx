import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { apiGet } from "../../api/client.js";
import { PriorityBadge, StatusBadge } from "../../components/Badges.jsx";
import { inputClass } from "../../components/FormField.jsx";
import { CRIME_TYPES, PRIORITIES, STATUSES, findOption } from "../../constants/cases.js";
import { formatDate } from "../../utils/format.js";

export default function CaseList() {
  const navigate = useNavigate();
  const [filters, setFilters] = useState({ q: "", status: "", priority: "" });
  const [cases, setCases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Reload the list when filters change (wait 300ms after typing stops)
  useEffect(() => {
    const timer = setTimeout(async () => {
      setLoading(true);
      setError("");
      const params = new URLSearchParams();
      Object.entries(filters).forEach(([k, v]) => v && params.set(k, v));
      try {
        setCases(await apiGet(`/cases?${params}`));
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [filters]);

  const set = (field) => (e) => setFilters({ ...filters, [field]: e.target.value });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-bold text-slate-900">Cases</h2>
        <Link to="/cases/new" className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">
          + New Case
        </Link>
      </div>

      {/* Search and filters */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <input value={filters.q} onChange={set("q")} className={inputClass}
          placeholder="Search title, case number, location..." />
        <select value={filters.status} onChange={set("status")} className={inputClass}>
          <option value="">All statuses</option>
          {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
        <select value={filters.priority} onChange={set("priority")} className={inputClass}>
          <option value="">All priorities</option>
          {PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
        </select>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="overflow-x-auto rounded-xl bg-white shadow-sm">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr>
              <th className="px-4 py-3 font-medium">Case No.</th>
              <th className="px-4 py-3 font-medium">Title</th>
              <th className="px-4 py-3 font-medium">Type</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 font-medium">Priority</th>
              <th className="px-4 py-3 font-medium">Incident Date</th>
              <th className="px-4 py-3 font-medium">Created By</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {cases.map((c) => (
              <tr key={c.id} onClick={() => navigate(`/cases/${c.id}`)} className="cursor-pointer hover:bg-slate-50">
                <td className="px-4 py-3 font-mono text-xs text-slate-600">{c.case_number}</td>
                <td className="px-4 py-3 font-medium text-slate-800">{c.title}</td>
                <td className="px-4 py-3 text-slate-600">{findOption(CRIME_TYPES, c.crime_type).label}</td>
                <td className="px-4 py-3"><StatusBadge value={c.status} /></td>
                <td className="px-4 py-3"><PriorityBadge value={c.priority} /></td>
                <td className="px-4 py-3 text-slate-600">{formatDate(c.incident_date)}</td>
                <td className="px-4 py-3 text-slate-600">{c.created_by.name}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {!loading && cases.length === 0 && (
          <p className="p-8 text-center text-sm text-slate-400">No cases found.</p>
        )}
        {loading && cases.length === 0 && <p className="p-8 text-center text-sm text-slate-400">Loading...</p>}
      </div>
    </div>
  );
}
