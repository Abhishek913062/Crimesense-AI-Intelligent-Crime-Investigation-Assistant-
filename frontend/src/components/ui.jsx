import { formatDateTime } from "../utils/format.js";

// Small shared building blocks used across the case pages

export const primaryBtn =
  "rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60";
export const secondaryBtn = "rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50 disabled:opacity-60";
export const dangerLink = "text-sm text-red-600 hover:underline";

export function Card({ title, actions, children, className = "" }) {
  return (
    <div className={`rounded-xl bg-white p-5 shadow-sm ${className}`}>
      {(title || actions) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title && <h3 className="font-semibold text-slate-800">{title}</h3>}
          {actions}
        </div>
      )}
      {children}
    </div>
  );
}

export function EmptyState({ children }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-400">
      {children}
    </div>
  );
}

export function ErrorText({ children }) {
  return children ? <p className="text-sm text-red-600">{children}</p> : null;
}

// A titled bullet list; hidden when the list is empty
export function BulletList({ title, items }) {
  if (!items?.length) return null;
  return (
    <div>
      <h4 className="text-xs uppercase tracking-wide text-slate-400">{title}</h4>
      <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-700">
        {items.map((item, i) => <li key={i}>{item}</li>)}
      </ul>
    </div>
  );
}

// Animated dots shown while the AI is working
export function Thinking({ text = "AI is analysing" }) {
  return (
    <p className="flex items-center gap-2 text-sm text-blue-700">
      <span className="h-2 w-2 animate-ping rounded-full bg-blue-600" />
      {text}... this can take up to a minute.
    </p>
  );
}

// Header for an AI feature: description, "generated at" info and the run button
export function AIHeader({ description, saved, running, onRun, runLabel }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white p-5 shadow-sm">
      <div>
        <p className="text-sm text-slate-600">{description}</p>
        {saved && (
          <p className="mt-1 text-xs text-slate-400">
            Last generated {formatDateTime(saved.created_at)} by {saved.created_by}
          </p>
        )}
      </div>
      <button onClick={onRun} disabled={running} className={primaryBtn}>
        {running ? "Working..." : saved ? `Re-run ${runLabel}` : `Run ${runLabel}`}
      </button>
    </div>
  );
}

export const smallBtn = "rounded-md border border-slate-300 bg-white px-2 py-1 text-xs hover:bg-slate-50 disabled:opacity-60";
export const smallPrimaryBtn = "rounded-md bg-blue-600 px-2 py-1 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60";

// Ask the officer WHY before an important change (saved in the audit trail).
// Returns the reason ("" if left empty) or null if they pressed Cancel.
export function askReason(question) {
  return window.prompt(`${question}\n\nReason (optional, saved in the audit trail):`, "");
}

// Thin progress bar; value between 0 and 1
export function ProgressBar({ value, className = "" }) {
  const pct = Math.round((value ?? 0) * 100);
  return (
    <div className={`h-2 w-full overflow-hidden rounded-full bg-slate-100 ${className}`}>
      <div className="h-full rounded-full bg-blue-600 transition-all" style={{ width: `${pct}%` }} />
    </div>
  );
}

// Big number tile; `onClick` makes it a shortcut to the right tab
export function StatTile({ label, value, hint, onClick, tone = "" }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag onClick={onClick}
      className={`rounded-xl bg-white p-4 text-left shadow-sm ${onClick ? "hover:ring-2 hover:ring-blue-200" : ""} ${tone}`}>
      <p className="text-xs uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-bold text-slate-900">{value ?? "--"}</p>
      {hint && <p className="mt-0.5 text-xs text-slate-400">{hint}</p>}
    </Tag>
  );
}

// Row of buttons where one is selected (filters)
export function Segmented({ options, value, onChange }) {
  return (
    <div className="inline-flex overflow-hidden rounded-md border border-slate-300 text-xs">
      {options.map((o) => (
        <button key={o.value} onClick={() => onChange(o.value)}
          className={`px-2.5 py-1 ${value === o.value ? "bg-slate-800 text-white" : "bg-white hover:bg-slate-50"}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

// Simple dialog box over the page
export function Modal({ title, onClose, children, wide = false }) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4" onMouseDown={onClose}>
      <div className={`mt-10 w-full ${wide ? "max-w-3xl" : "max-w-lg"} rounded-xl bg-white p-5 shadow-xl`}
        onMouseDown={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-semibold text-slate-800">{title}</h3>
          <button onClick={onClose} className="text-xl leading-none text-slate-400 hover:text-slate-700">×</button>
        </div>
        {children}
      </div>
    </div>
  );
}
