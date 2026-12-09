import { ALIBI_VERDICTS, LEVELS, PERSON_ROLES, PRIORITIES, STATUSES, findOption } from "../constants/cases.js";

export function Badge({ option }) {
  return (
    <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${option.color ?? "bg-slate-100"}`}>
      {option.label}
    </span>
  );
}

export function StatusBadge({ value }) {
  return <Badge option={findOption(STATUSES, value)} />;
}

export function PriorityBadge({ value }) {
  return <Badge option={findOption(PRIORITIES, value)} />;
}

export function RoleBadge({ value }) {
  return <Badge option={findOption(PERSON_ROLES, value)} />;
}

// For AI levels; `prefix` e.g. "Severity" -> "Severity: High"
export function LevelBadge({ value, prefix }) {
  const option = findOption(LEVELS, value);
  return <Badge option={{ ...option, label: prefix ? `${prefix}: ${option.label}` : option.label }} />;
}

export function VerdictBadge({ value }) {
  return <Badge option={findOption(ALIBI_VERDICTS, value)} />;
}

// Any value from an option list in constants/cases.js
export function OptionBadge({ options, value, prefix }) {
  const option = findOption(options, value);
  return <Badge option={{ ...option, label: prefix ? `${prefix}: ${option.label}` : option.label }} />;
}
