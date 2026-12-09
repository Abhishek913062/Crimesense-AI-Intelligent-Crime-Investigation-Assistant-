import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { apiGet } from "../api/client.js";
import { PriorityBadge, StatusBadge } from "../components/Badges.jsx";
import { Card, StatTile } from "../components/ui.jsx";
import { CRIME_TYPES, PERSON_ROLES, PRIORITIES, STATUSES, findOption } from "../constants/cases.js";
import { formatDate } from "../utils/format.js";

const SERVICE_LABELS = { mongodb: "MongoDB", neo4j: "Neo4j", chromadb: "ChromaDB", ai: "AI" };

// Chart styling: one series per chart, so a single blue; grid and axes stay quiet
const BAR = "#2a78d6";
const AXIS = { fontSize: 12, fill: "#64748b" };
const GRID = "#e2e8f0";

// {open: 3, closed: 1} -> [{name: "Open", count: 3}, ...] in the order of the option list
function toRows(counts, options) {
  return options.map((o) => ({ name: o.label, count: counts?.[o.value] ?? 0 }));
}

// "2026-10" -> "Oct 26"
function monthLabel(key) {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-GB", { month: "short", year: "2-digit" });
}

function ChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs shadow-sm">
      <p className="text-slate-500">{label}</p>
      <p className="font-semibold text-slate-900">{payload[0].value}</p>
    </div>
  );
}

// Horizontal bar chart for category counts (labels stay readable)
function CategoryChart({ rows }) {
  return (
    <ResponsiveContainer width="100%" height={Math.max(rows.length * 34, 120)}>
      <BarChart data={rows} layout="vertical" margin={{ left: 10, right: 20 }}>
        <CartesianGrid horizontal={false} stroke={GRID} />
        <XAxis type="number" allowDecimals={false} tick={AXIS} axisLine={false} tickLine={false} />
        <YAxis type="category" dataKey="name" width={130} tick={AXIS} axisLine={false} tickLine={false} />
        <Tooltip content={<ChartTooltip />} cursor={{ fill: "#f1f5f9" }} />
        <Bar dataKey="count" fill={BAR} radius={[0, 4, 4, 0]} barSize={16} />
      </BarChart>
    </ResponsiveContainer>
  );
}

// Calls GET /health and shows whether each service is connected
function SystemStatus() {
  const [health, setHealth] = useState(null);
  const [error, setError] = useState("");

  async function load() {
    setError("");
    try {
      setHealth(await apiGet("/health"));
    } catch {
      setHealth(null);
      setError("Cannot reach the backend. Is it running on port 8000?");
    }
  }

  useEffect(() => {
    load();
  }, []);

  return (
    <Card title="System Status" actions={<button onClick={load} className="text-sm text-blue-600 hover:underline">Refresh</button>}>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {!health && !error && <p className="text-sm text-slate-500">Checking...</p>}
      {health && (
        <ul className="space-y-2">
          {Object.entries(health.services).map(([name, s]) => (
            <li key={name} className="flex items-start gap-3 text-sm">
              <span className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${s.ok ? "bg-green-500" : "bg-red-500"}`} />
              <div>
                <span className="font-medium text-slate-700">{SERVICE_LABELS[name] ?? name}</span>
                <span className="text-slate-500">
                  {s.ok ? ` - connected${s.info ? ` (${s.info})` : ""}` : ` - ${s.error}`}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export default function Dashboard() {
  const navigate = useNavigate();
  const [stats, setStats] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    apiGet("/dashboard/stats").then(setStats).catch((err) => setError(err.message));
  }, []);

  const t = stats?.totals;
  const months = stats?.cases_per_month.map((m) => ({ name: monthLabel(m.month), count: m.count })) ?? [];
  // Only show crime types that have at least one case, biggest first
  const crimeRows = toRows(stats?.by_crime_type, CRIME_TYPES).filter((r) => r.count > 0).sort((a, b) => b.count - a.count);

  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-bold text-slate-900">Dashboard</h2>
      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        <StatTile label="Active Cases" value={t?.active_cases} hint={t && `${t.cases} cases in total`} />
        <StatTile label="Evidence Items" value={t?.evidence} hint={t && `${t.evidence_analyzed} analysed by AI`} />
        <StatTile label="Awaiting review" value={t?.pending_reviews} hint="AI detections to label"
          tone={t?.pending_reviews ? "ring-2 ring-amber-200" : ""} />
        <StatTile label="Suspects / POI" value={t?.suspects} hint={t && `${t.entities} entities registered`} />
        <StatTile label="Open leads" value={t?.open_leads} hint={t && `${t.high_leads} high priority`} />
        <StatTile label="Statements" value={t?.statements} />
      </div>

      {stats?.needs_attention.length > 0 && (
        <Card title="Needs attention">
          <ul className="divide-y divide-slate-100">
            {stats.needs_attention.map((c) => (
              <li key={c.id} onClick={() => navigate(`/cases/${c.id}`)}
                className="flex cursor-pointer flex-wrap items-center justify-between gap-2 py-2 hover:bg-slate-50">
                <div>
                  <p className="text-sm font-medium text-slate-800">{c.title}</p>
                  <p className="font-mono text-xs text-slate-400">{c.case_number}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {c.pending_reviews > 0 && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800">{c.pending_reviews} to review</span>}
                  {c.suggested_events > 0 && <span className="rounded-full bg-violet-100 px-2 py-0.5 text-violet-800">{c.suggested_events} events to confirm</span>}
                  {c.high_leads > 0 && <span className="rounded-full bg-red-100 px-2 py-0.5 text-red-800">{c.high_leads} high-priority leads</span>}
                  <PriorityBadge value={c.priority} />
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card title="New cases per month" className="lg:col-span-2">
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={months} margin={{ top: 10, right: 10, left: -20 }}>
              <CartesianGrid vertical={false} stroke={GRID} />
              <XAxis dataKey="name" tick={AXIS} axisLine={false} tickLine={false} />
              <YAxis allowDecimals={false} tick={AXIS} axisLine={false} tickLine={false} />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: "#f1f5f9" }} />
              <Bar dataKey="count" fill={BAR} radius={[4, 4, 0, 0]} maxBarSize={28} />
            </BarChart>
          </ResponsiveContainer>
        </Card>
        <SystemStatus />
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card title="Cases by status"><CategoryChart rows={toRows(stats?.by_status, STATUSES)} /></Card>
        <Card title="Cases by priority"><CategoryChart rows={toRows(stats?.by_priority, PRIORITIES)} /></Card>
        <Card title="Cases by crime type">
          {crimeRows.length ? <CategoryChart rows={crimeRows} /> : <p className="text-sm text-slate-400">No cases yet.</p>}
        </Card>
        <Card title="Statements by role"><CategoryChart rows={toRows(stats?.statements_by_role, PERSON_ROLES)} /></Card>
      </div>

      <Card title="Recent cases" actions={<Link to="/cases" className="text-sm text-blue-600 hover:underline">View all</Link>}>
        {stats?.recent_cases.length === 0 && (
          <p className="text-sm text-slate-400">No cases yet. <Link to="/cases/new" className="text-blue-600 hover:underline">Create one</Link>.</p>
        )}
        <ul className="divide-y divide-slate-100">
          {stats?.recent_cases.map((c) => (
            <li key={c.id} onClick={() => navigate(`/cases/${c.id}`)}
              className="flex cursor-pointer flex-wrap items-center justify-between gap-2 py-2 hover:bg-slate-50">
              <div>
                <p className="text-sm font-medium text-slate-800">{c.title}</p>
                <p className="font-mono text-xs text-slate-400">
                  {c.case_number} · {findOption(CRIME_TYPES, c.crime_type).label} · {formatDate(c.incident_date)}
                </p>
              </div>
              <div className="flex gap-2"><StatusBadge value={c.status} /><PriorityBadge value={c.priority} /></div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
