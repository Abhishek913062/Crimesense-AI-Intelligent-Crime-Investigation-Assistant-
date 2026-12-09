import { createContext, useContext } from "react";

// Shared by every tab of one case page:
//   go(tab, focusId)      open a tab, optionally focused on one item (?tab=evidence&focus=<id>)
//   focus                 the focused item id from the URL
//   entities, entityById  the case's entity register (names for actors, relationships...)
//   reloadEntities()      call after something changed entities
export const CaseNavContext = createContext(null);

export function useCaseNav() {
  return useContext(CaseNavContext);
}

// Which tab shows each kind of cited source
export function citationTarget(c) {
  switch (c.kind) {
    case "evidence": return ["evidence", c.id];
    case "detection": return ["evidence", c.evidence_id];
    case "statement": return ["statements", c.id];
    case "entity": return ["entities", c.id];
    case "event": return ["timeline", c.id];
    default: return ["overview", null];
  }
}
