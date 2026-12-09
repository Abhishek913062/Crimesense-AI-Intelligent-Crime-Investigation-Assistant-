import { useEffect, useState } from "react";
import { apiGet } from "../../../api/client.js";
import { Card, EmptyState, ErrorText, Segmented, secondaryBtn } from "../../../components/ui.jsx";
import { formatDateTime } from "../../../utils/format.js";

const FILTERS = [
  { value: "", label: "Everything" }, { value: "ai", label: "AI runs" }, { value: "detection", label: "Labels" },
  { value: "entity", label: "Entities" }, { value: "relationship", label: "Relationships" }, { value: "event", label: "Timeline" },
  { value: "evidence", label: "Evidence" }, { value: "statement", label: "Statements" }, { value: "lead", label: "Leads" },
  { value: "case", label: "Case" },
];
const ACTION_STYLE = {
  ai: "bg-violet-100 text-violet-800", detection: "bg-amber-100 text-amber-800", entity: "bg-blue-100 text-blue-800",
  relationship: "bg-cyan-100 text-cyan-800", event: "bg-emerald-100 text-emerald-800", evidence: "bg-orange-100 text-orange-800",
};

const show = (v) => (v === null || v === undefined || v === "" ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v));

// Who changed what, when and why - read-only, newest first
export default function AuditTab({ caseId }) {
  const [filter, setFilter] = useState("");
  const [entries, setEntries] = useState([]);
  const [more, setMore] = useState(false);
  const [verify, setVerify] = useState(null);
  const [error, setError] = useState("");

  async function load(before) {
    const params = new URLSearchParams({ limit: 100 });
    if (filter) params.set("action", filter);
    if (before) params.set("before_seq", before);
    try {
      const page = await apiGet(`/cases/${caseId}/audit?${params}`);
      setEntries((old) => (before ? [...old, ...page] : page));
      setMore(page.length === 100);
    } catch (err) {
      setError(err.message);
    }
  }
  useEffect(() => { load(); }, [caseId, filter]); // eslint-disable-line react-hooks/exhaustive-deps

  async function check() {
    try { setVerify(await apiGet("/audit/verify")); } catch (err) { setError(err.message); }
  }

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-3xl text-sm text-slate-600">
            Every label, edit, merge, relationship and AI run is recorded here and can never be edited.
            Entries are chained with SHA-256 hashes, so changing or deleting an old entry directly in the database is detected.
          </p>
          <button onClick={check} className={secondaryBtn}>Verify integrity</button>
        </div>
        {verify && (
          <p className={`mt-3 rounded p-2 text-sm ${verify.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"}`}>
            {verify.ok
              ? `✓ Audit trail intact: all ${verify.checked} entries verified.`
              : `✗ Audit trail broken at entry #${verify.broken_at} (after ${verify.checked} valid entries). It was modified outside the application.`}
          </p>
        )}
      </Card>
      <Segmented value={filter} onChange={setFilter} options={FILTERS} />
      <ErrorText>{error}</ErrorText>
      {entries.length === 0 && <EmptyState>No entries.</EmptyState>}

      <div className="overflow-hidden rounded-xl bg-white shadow-sm">
        <ul className="divide-y divide-slate-100">
          {entries.map((e) => {
            const changes = Object.entries(e.changes ?? {});
            return (
              <li key={e.id} className="p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs text-slate-400">#{e.seq}</span>
                  <span className="text-xs text-slate-500">{formatDateTime(e.at)}</span>
                  <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${ACTION_STYLE[e.action.split(".")[0]] ?? "bg-slate-100 text-slate-700"}`}>{e.action}</span>
                  <span className="font-medium text-slate-800">{e.actor.name}</span>
                  <span className="text-slate-700">{e.summary}</span>
                </div>
                {e.reason && <p className="mt-1 text-xs text-slate-600"><b>Why:</b> {e.reason}</p>}
                {changes.length > 0 && (
                  <details className="mt-1 text-xs">
                    <summary className="cursor-pointer text-slate-500">{changes.length} field{changes.length > 1 ? "s" : ""} changed</summary>
                    <table className="mt-1 w-full table-fixed">
                      <tbody>
                        {changes.map(([field, [before, after]]) => (
                          <tr key={field} className="align-top">
                            <td className="w-32 py-0.5 font-mono text-slate-500">{field}</td>
                            <td className="break-words py-0.5 text-red-700 line-through">{show(before)}</td>
                            <td className="break-words py-0.5 text-green-700">{show(after)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </details>
                )}
                {e.meta?.model && <p className="mt-1 text-[11px] text-slate-400">AI: {e.meta.provider} · {e.meta.model}</p>}
              </li>
            );
          })}
        </ul>
      </div>
      {more && <button onClick={() => load(entries.at(-1).seq)} className={secondaryBtn}>Load older entries</button>}
    </div>
  );
}
