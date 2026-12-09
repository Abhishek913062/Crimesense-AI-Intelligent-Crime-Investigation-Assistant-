import { ENTITY_TYPES, findOption } from "../constants/cases.js";
import { useCaseNav } from "../pages/cases/caseNav.js";

// A clickable entity name (opens it in the Entities tab). Pass `id`; the name comes from the register.
export default function EntityChip({ id, fallback = "unknown" }) {
  const nav = useCaseNav();
  const e = nav?.entityById[id];
  if (!e) return <span className="text-xs text-slate-400">{fallback}</span>;
  const type = findOption(ENTITY_TYPES, e.type);
  return (
    <button type="button" onClick={() => nav.go("entities", id)}
      className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700 hover:bg-slate-200">
      <span className="h-2 w-2 rounded-full" style={{ background: type.hex }} />
      {e.name}
      {e.person_of_interest && <span className="text-red-600" title="Person of interest">★</span>}
    </button>
  );
}
