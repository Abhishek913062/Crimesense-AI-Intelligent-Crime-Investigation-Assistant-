import { useState } from "react";
import { apiPost, apiPut } from "../../../api/client.js";
import { LevelBadge, OptionBadge } from "../../../components/Badges.jsx";
import { Crop } from "../../../components/Crop.jsx";
import EntityChip from "../../../components/EntityChip.jsx";
import { inputClass } from "../../../components/FormField.jsx";
import { ErrorText, askReason, smallBtn, smallPrimaryBtn } from "../../../components/ui.jsx";
import {
  DETECTION_KINDS, DETECTION_STATUSES, ENTITY_TYPES, IDENTITY_CONFIDENCE, PERSON_ROLES, findOption,
} from "../../../constants/cases.js";
import { useCaseNav } from "../caseNav.js";

const small = `${inputClass} !py-1 !text-xs`;

// "Who/what is this?" - link the detection to an existing entity or create a new one
function LabelForm({ det, onDone, onCancel }) {
  const { entities, reloadEntities } = useCaseNav();
  const entityType = findOption(DETECTION_KINDS, det.kind).entity ?? "other";
  const sameType = entities.filter((e) => e.type === entityType);
  const [mode, setMode] = useState(sameType.length ? "existing" : "new");
  const [form, setForm] = useState({
    entity_id: sameType[0]?.id ?? "", name: "", type: entityType, role: entityType === "person" ? "other" : "",
    confidence: "probable", notes: "", person_of_interest: false,
  });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (field) => (e) => setForm({ ...form, [field]: e.target.type === "checkbox" ? e.target.checked : e.target.value });

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    setError("");
    const body = mode === "existing"
      ? { entity_id: form.entity_id, confidence: form.confidence, notes: form.notes }
      : {
          new_entity: {
            name: form.name, type: form.type, role: form.role, person_of_interest: form.person_of_interest,
            confidence: form.confidence, description: det.description,
            attributes: det.attributes,
          },
          confidence: form.confidence, notes: form.notes,
        };
    try {
      const updated = await apiPost(`/detections/${det.id}/resolve`, body, { reason: form.notes });
      reloadEntities();
      onDone(updated);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  // Same-type entities first, then the rest
  const options = [...sameType, ...entities.filter((e) => e.type !== entityType)];
  return (
    <form onSubmit={save} className="mt-2 space-y-2 rounded-lg border border-blue-200 bg-blue-50/50 p-3">
      <div className="flex gap-3 text-xs">
        <label className="flex items-center gap-1"><input type="radio" checked={mode === "existing"} onChange={() => setMode("existing")} disabled={!entities.length} /> Existing entity</label>
        <label className="flex items-center gap-1"><input type="radio" checked={mode === "new"} onChange={() => setMode("new")} /> New entity</label>
      </div>
      {mode === "existing" ? (
        <select required value={form.entity_id} onChange={set("entity_id")} className={small}>
          {options.map((e) => <option key={e.id} value={e.id}>{e.name} ({e.type}{e.role ? `, ${e.role}` : ""})</option>)}
        </select>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <input required maxLength={150} placeholder={det.kind === "vehicle" ? 'e.g. "Black Honda City"' : 'Name, e.g. "Kiran"'}
            value={form.name} onChange={set("name")} className={`${small} col-span-2`} autoFocus />
          <select value={form.type} onChange={set("type")} className={small}>
            {ENTITY_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
          {form.type === "person" ? (
            <select value={form.role} onChange={set("role")} className={small}>
              {PERSON_ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
          ) : <span />}
          <label className="col-span-2 flex items-center gap-1 text-xs">
            <input type="checkbox" checked={form.person_of_interest} onChange={set("person_of_interest")} /> Person / item of interest
          </label>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-slate-600">How sure are you?
          <select value={form.confidence} onChange={set("confidence")} className={small}>
            {IDENTITY_CONFIDENCE.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </label>
        <label className="text-xs text-slate-600">Basis / notes
          <input value={form.notes} onChange={set("notes")} maxLength={2000} placeholder="e.g. matched with ID photo" className={small} />
        </label>
      </div>
      <ErrorText>{error}</ErrorText>
      <div className="flex gap-2">
        <button disabled={saving} className={smallPrimaryBtn}>{saving ? "Saving..." : "Save label"}</button>
        <button type="button" onClick={onCancel} className={smallBtn}>Cancel</button>
      </div>
    </form>
  );
}

// Fix what the AI got wrong (its first answer is kept for the audit trail)
function CorrectForm({ det, onDone, onCancel }) {
  const [form, setForm] = useState({ kind: det.kind, label: det.label, description: det.description, why: "" });
  const [error, setError] = useState("");
  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  async function save(e) {
    e.preventDefault();
    try {
      const { why, ...body } = form;
      onDone(await apiPut(`/detections/${det.id}`, body, { reason: why }));
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <form onSubmit={save} className="mt-2 space-y-2 rounded-lg border border-amber-200 bg-amber-50/50 p-3">
      <div className="grid grid-cols-3 gap-2">
        <select value={form.kind} onChange={set("kind")} className={small}>
          {DETECTION_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
        </select>
        <input required value={form.label} onChange={set("label")} maxLength={150} className={`${small} col-span-2`} />
      </div>
      <textarea rows={2} value={form.description} onChange={set("description")} maxLength={2000} className={small} />
      <input value={form.why} onChange={set("why")} placeholder="Why is this corrected?" className={small} />
      <ErrorText>{error}</ErrorText>
      <div className="flex gap-2">
        <button className={smallPrimaryBtn}>Save correction</button>
        <button type="button" onClick={onCancel} className={smallBtn}>Cancel</button>
      </div>
    </form>
  );
}

// One AI detection with its review actions: Label · Correct · Reject (or Undo)
export default function DetectionCard({ det, evidence, selected, onSelect, onChange }) {
  const [mode, setMode] = useState(null); // "label" | "correct" | null
  const [error, setError] = useState("");
  const meta = evidence?.metadata ?? {};

  async function act(path, question, body = {}) {
    const reason = askReason(question);
    if (reason === null) return;
    try {
      onChange(await apiPost(path, { ...body, notes: reason }, { reason }));
    } catch (err) {
      setError(err.message);
    }
  }

  const done = (updated) => { setMode(null); onChange(updated); };

  return (
    <div onClick={() => onSelect?.(det.id)}
      className={`rounded-lg border p-3 ${selected ? "border-blue-500 ring-2 ring-blue-100" : "border-slate-200"} ${det.status === "rejected" ? "opacity-60" : ""}`}>
      <div className="flex gap-3">
        {det.box?.length > 0 && evidence && <Crop evidenceId={evidence.id} box={det.box} width={meta.width} height={meta.height} size={56} />}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-xs font-semibold text-slate-800">{det.temp_id}</span>
            <span className="text-sm font-medium text-slate-800">{det.label}</span>
            <OptionBadge options={DETECTION_STATUSES} value={det.status} />
            <LevelBadge value={det.ai_confidence} prefix="AI" />
            {det.corrected && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] text-amber-700" title={`AI said: ${det.original?.label}`}>corrected</span>}
          </div>
          <p className="mt-0.5 text-xs text-slate-600">{det.description}</p>
          {det.attributes.length > 0 && (
            <p className="mt-0.5 text-xs text-slate-500">
              {det.attributes.map((a) => `${a.name.replaceAll("_", " ")}: ${a.value}`).join(" · ")}
            </p>
          )}
          {det.timestamps.length > 0 && <p className="text-xs text-slate-500">Seen at {det.timestamps.join(", ")}</p>}
          {det.status === "confirmed" && (
            <p className="mt-1 flex items-center gap-1 text-xs text-slate-600">
              Identified as <EntityChip id={det.entity_id} />
              <OptionBadge options={IDENTITY_CONFIDENCE} value={det.link_confidence} />
              {det.reviewed_by && <span className="text-slate-400">by {det.reviewed_by.name}</span>}
            </p>
          )}
          {det.notes && <p className="mt-0.5 text-xs italic text-slate-500">Note: {det.notes}</p>}
        </div>
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5" onClick={(e) => e.stopPropagation()}>
        {det.status === "pending" && !mode && (
          <>
            <button onClick={() => setMode("label")} className={smallPrimaryBtn}>Label / identify</button>
            <button onClick={() => setMode("correct")} className={smallBtn}>Correct</button>
            <button onClick={() => act(`/detections/${det.id}/reject`, `Reject ${det.temp_id} as a false or irrelevant detection?`)} className={smallBtn}>Reject</button>
          </>
        )}
        {det.status !== "pending" && !mode && (
          <button onClick={() => act(`/detections/${det.id}/reset`, `Send ${det.temp_id} back to the review queue?`)} className={smallBtn}>Undo</button>
        )}
      </div>
      <div onClick={(e) => e.stopPropagation()}>
        {mode === "label" && <LabelForm det={det} onDone={done} onCancel={() => setMode(null)} />}
        {mode === "correct" && <CorrectForm det={det} onDone={done} onCancel={() => setMode(null)} />}
      </div>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
