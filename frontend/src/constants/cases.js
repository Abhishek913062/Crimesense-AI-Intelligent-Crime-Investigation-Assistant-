// Options for case, evidence and statement fields
// (must match backend/app/models/case.py, evidence.py, statement.py, entity.py, event.py, lead.py and ai.py)

export const CRIME_TYPES = [
  { value: "theft", label: "Theft" },
  { value: "burglary", label: "Burglary" },
  { value: "robbery", label: "Robbery" },
  { value: "assault", label: "Assault" },
  { value: "homicide", label: "Homicide" },
  { value: "fraud", label: "Fraud" },
  { value: "cybercrime", label: "Cybercrime" },
  { value: "drugs", label: "Drugs" },
  { value: "vandalism", label: "Vandalism" },
  { value: "other", label: "Other" },
];

export const STATUSES = [
  { value: "open", label: "Open", color: "bg-blue-100 text-blue-800" },
  { value: "under_investigation", label: "Under Investigation", color: "bg-amber-100 text-amber-800" },
  { value: "closed", label: "Closed", color: "bg-slate-200 text-slate-700" },
];

export const PRIORITIES = [
  { value: "low", label: "Low", color: "bg-green-100 text-green-800" },
  { value: "medium", label: "Medium", color: "bg-yellow-100 text-yellow-800" },
  { value: "high", label: "High", color: "bg-red-100 text-red-800" },
];

// Find the option object for a value (e.g. "open" -> {label: "Open", ...})
export function findOption(options, value) {
  return options.find((o) => o.value === value) ?? { value, label: value };
}

export const EVIDENCE_TYPES = [
  { value: "photo", label: "Photo" },
  { value: "video", label: "Video / CCTV clip" },
  { value: "audio", label: "Audio" },
  { value: "document", label: "Document" },
  { value: "physical", label: "Physical item" },
  { value: "digital", label: "Digital / CCTV" },
  { value: "forensic", label: "Forensic report" },
  { value: "other", label: "Other" },
];

export const PERSON_ROLES = [
  { value: "witness", label: "Witness", color: "bg-sky-100 text-sky-800" },
  { value: "suspect", label: "Suspect", color: "bg-red-100 text-red-800" },
  { value: "victim", label: "Victim", color: "bg-purple-100 text-purple-800" },
  { value: "officer", label: "Officer", color: "bg-slate-200 text-slate-700" },
  { value: "other", label: "Other", color: "bg-slate-100 text-slate-700" },
];

// low / medium / high used by AI results (severity, certainty, priority)
export const LEVELS = [
  { value: "low", label: "Low", color: "bg-green-100 text-green-800" },
  { value: "medium", label: "Medium", color: "bg-yellow-100 text-yellow-800" },
  { value: "high", label: "High", color: "bg-red-100 text-red-800" },
];

export const ALIBI_VERDICTS = [
  { value: "supported", label: "Supported", color: "bg-green-100 text-green-800" },
  { value: "contradicted", label: "Contradicted", color: "bg-red-100 text-red-800" },
  { value: "unverified", label: "Unverified", color: "bg-slate-200 text-slate-700" },
];

// ---------- Investigation intelligence (v2) ----------

// What the evidence pipeline can detect (models/ai.py DetectionKind)
export const DETECTION_KINDS = [
  { value: "face", label: "Face", entity: "person" },
  { value: "person", label: "Person", entity: "person" },
  { value: "vehicle", label: "Vehicle", entity: "vehicle" },
  { value: "weapon", label: "Weapon", entity: "weapon" },
  { value: "object", label: "Object", entity: "object" },
  { value: "document", label: "Document", entity: "document" },
  { value: "location", label: "Location", entity: "location" },
  { value: "text", label: "Text", entity: "other" },
  { value: "other", label: "Other", entity: "other" },
];

// Entity types; `hex` colours the graph and the detection boxes (models/ai.py EntityType)
export const ENTITY_TYPES = [
  { value: "person", label: "Person", hex: "#2563eb", color: "bg-blue-100 text-blue-800" },
  { value: "vehicle", label: "Vehicle", hex: "#9333ea", color: "bg-purple-100 text-purple-800" },
  { value: "weapon", label: "Weapon", hex: "#dc2626", color: "bg-red-100 text-red-800" },
  { value: "object", label: "Object", hex: "#d97706", color: "bg-amber-100 text-amber-800" },
  { value: "location", label: "Location", hex: "#16a34a", color: "bg-green-100 text-green-800" },
  { value: "organization", label: "Organization", hex: "#0891b2", color: "bg-cyan-100 text-cyan-800" },
  { value: "document", label: "Document", hex: "#64748b", color: "bg-slate-200 text-slate-700" },
  { value: "phone", label: "Phone", hex: "#db2777", color: "bg-pink-100 text-pink-800" },
  { value: "other", label: "Other", hex: "#94a3b8", color: "bg-slate-100 text-slate-700" },
];

// How sure the officer is about an identity / relationship (models/entity.py IdentityConfidence)
export const IDENTITY_CONFIDENCE = [
  { value: "confirmed", label: "Confirmed", color: "bg-green-100 text-green-800" },
  { value: "probable", label: "Probable", color: "bg-sky-100 text-sky-800" },
  { value: "possible", label: "Possible", color: "bg-amber-100 text-amber-800" },
  { value: "unverified", label: "Unverified", color: "bg-slate-200 text-slate-700" },
];

export const DETECTION_STATUSES = [
  { value: "pending", label: "Needs review", color: "bg-amber-100 text-amber-800", hex: "#f59e0b" },
  { value: "confirmed", label: "Identified", color: "bg-green-100 text-green-800", hex: "#16a34a" },
  { value: "rejected", label: "Rejected", color: "bg-slate-200 text-slate-600", hex: "#94a3b8" },
];

export const REVIEW_STATUSES = [
  { value: "unreviewed", label: "Unreviewed", color: "bg-slate-200 text-slate-700" },
  { value: "in_review", label: "In review", color: "bg-amber-100 text-amber-800" },
  { value: "verified", label: "Verified", color: "bg-green-100 text-green-800" },
];

// Suggested by AI -> confirmed or rejected by an officer (relationships and timeline events)
export const SUGGESTION_STATUSES = [
  { value: "suggested", label: "AI suggestion", color: "bg-violet-100 text-violet-800" },
  { value: "confirmed", label: "Confirmed", color: "bg-green-100 text-green-800" },
  { value: "rejected", label: "Rejected", color: "bg-slate-200 text-slate-600" },
];

export const EVENT_SOURCES = [
  { value: "manual", label: "Officer" },
  { value: "metadata", label: "File metadata" },
  { value: "ai_evidence", label: "AI · evidence" },
  { value: "ai_statement", label: "AI · statement" },
];

export const TIME_PRECISIONS = [
  { value: "exact", label: "Exact" },
  { value: "approximate", label: "Approximate" },
  { value: "date_only", label: "Date only" },
  { value: "unknown", label: "Unknown" },
];

export const LEAD_STATUSES = [
  { value: "open", label: "Open", color: "bg-blue-100 text-blue-800" },
  { value: "in_progress", label: "In progress", color: "bg-amber-100 text-amber-800" },
  { value: "done", label: "Done", color: "bg-green-100 text-green-800" },
  { value: "dismissed", label: "Dismissed", color: "bg-slate-200 text-slate-600" },
];

export const CUSTODY_ACTIONS = ["collected", "transferred", "examined", "stored", "returned", "other"];

// Common relationship types (officers can also type their own)
export const RELATION_TYPES = [
  "KNOWS", "FRIEND_OF", "FAMILY_OF", "EMPLOYEE_OF", "WORKS_WITH", "OWNS", "OWNED_BY", "DRIVES",
  "LIVES_AT", "WAS_AT", "SEEN_WITH", "MET", "CALLED", "PAID", "USED", "FOUND_AT", "WITNESSED",
  "VICTIM_OF", "SUSPECTED_OF", "ASSOCIATED_WITH",
];
