import { citationTarget, useCaseNav } from "../pages/cases/caseNav.js";

const KIND_STYLE = {
  evidence: "bg-amber-50 text-amber-800 border-amber-200",
  detection: "bg-orange-50 text-orange-800 border-orange-200",
  statement: "bg-sky-50 text-sky-800 border-sky-200",
  entity: "bg-blue-50 text-blue-800 border-blue-200",
  event: "bg-emerald-50 text-emerald-800 border-emerald-200",
};

// The sources an AI conclusion is based on, as clickable chips ("E1 CCTV still").
// Clicking opens the source in its tab. `warnEmpty` flags a claim with no source at all.
export default function Citations({ items, warnEmpty = true }) {
  const nav = useCaseNav();
  if (!items?.length) {
    return warnEmpty ? (
      <span className="inline-block rounded border border-red-200 bg-red-50 px-1.5 py-0.5 text-[11px] text-red-700"
        title="The AI gave no verifiable source for this - treat it as unsupported">
        ⚠ no source cited
      </span>
    ) : null;
  }
  return (
    <span className="inline-flex flex-wrap gap-1 align-middle">
      {items.map((c, i) => (
        <button key={`${c.id}-${i}`} type="button" title={`Open ${c.kind}: ${c.label}`}
          onClick={() => nav?.go(...citationTarget(c))}
          className={`max-w-[14rem] truncate rounded border px-1.5 py-0.5 text-[11px] hover:underline ${KIND_STYLE[c.kind] ?? "bg-slate-50"}`}>
          {c.ref && <span className="mr-1 font-mono font-semibold">{c.ref}</span>}{c.label}
        </button>
      ))}
    </span>
  );
}

// Shown under an AI result when the AI cited sources that don't exist (removed by the backend)
export function DroppedNote({ n }) {
  if (!n) return null;
  return (
    <p className="text-xs text-amber-700">
      ⚠ {n} citation{n > 1 ? "s" : ""} could not be matched to real case data and {n > 1 ? "were" : "was"} removed.
    </p>
  );
}
