import { useEffect, useState } from "react";
import { apiDelete, apiGet, apiPost, apiPut, apiUpload } from "../../../api/client.js";
import { getUser } from "../../../auth.js";
import { LevelBadge, OptionBadge } from "../../../components/Badges.jsx";
import FormField, { inputClass } from "../../../components/FormField.jsx";
import {
  BulletList, Card, EmptyState, ErrorText, Segmented, Thinking, askReason, dangerLink, primaryBtn, secondaryBtn, smallBtn,
} from "../../../components/ui.jsx";
import { CUSTODY_ACTIONS, EVIDENCE_TYPES, REVIEW_STATUSES, findOption } from "../../../constants/cases.js";
import useFileUrl, { fileUrl } from "../../../hooks/useFileUrl.js";
import { formatDate, formatDateTime } from "../../../utils/format.js";
import { useCaseNav } from "../caseNav.js";
import DetectionCard from "../evidence/DetectionCard.jsx";
import MediaViewer from "../evidence/MediaViewer.jsx";

const EMPTY = { title: "", evidence_type: "photo", collected_location: "", collected_at: "", description: "" };
const ANALYSABLE = ["image/", "video/", "audio/", "application/pdf", "text/"];
const POLL_MS = 4000;

// Guess the evidence type from the file
function typeFor(file) {
  if (file.type.startsWith("video/")) return "video";
  if (file.type.startsWith("audio/")) return "audio";
  if (file.type.startsWith("image/")) return "photo";
  return "document";
}

function Thumb({ item }) {
  const isImage = item.content_type.startsWith("image/");
  const url = useFileUrl(item.id, isImage);
  if (isImage && url) return <img src={url} alt={item.title} className="h-20 w-20 shrink-0 rounded-lg object-cover" />;
  return (
    <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-lg bg-slate-100 font-mono text-xs text-slate-500">
      {item.filename.split(".").pop()?.toUpperCase() || "FILE"}
    </div>
  );
}

function ProcessingBadge({ p }) {
  if (p.status === "processing") return <span className="animate-pulse rounded-full bg-blue-100 px-2 py-0.5 text-xs text-blue-800">AI processing…</span>;
  if (p.status === "failed") return <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs text-red-800" title={p.error}>Processing failed</span>;
  if (p.status === "done") return <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">Processed</span>;
  return <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500">Not processed</span>;
}

function UploadForm({ caseId, onUploaded }) {
  const [form, setForm] = useState(EMPTY);
  const [file, setFile] = useState(null);
  const [autoProcess, setAutoProcess] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  async function handleSubmit(e) {
    e.preventDefault();
    if (!file) return setError("Choose a file first.");
    setError("");
    setSaving(true);
    const data = new FormData();
    data.append("file", file);
    // Skip empty fields (an empty date would be rejected by the backend)
    Object.entries(form).forEach(([k, v]) => v && data.append(k, v));
    data.append("auto_process", autoProcess);
    try {
      onUploaded(await apiUpload(`/cases/${caseId}/evidence`, data));
      setForm(EMPTY);
      setFile(null);
      e.target.reset();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card title="Upload evidence">
      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField label="File * (photo, CCTV video, PDF, text, audio - max 15 MB)">
            <input type="file" required onChange={(e) => {
              const f = e.target.files[0];
              setFile(f);
              if (f) setForm({ ...form, title: form.title || f.name.replace(/\.[^.]+$/, ""), evidence_type: typeFor(f) });
            }} className={inputClass} />
          </FormField>
          <FormField label="Title *">
            <input required maxLength={200} value={form.title} onChange={set("title")} className={inputClass} />
          </FormField>
          <FormField label="Type">
            <select value={form.evidence_type} onChange={set("evidence_type")} className={inputClass}>
              {EVIDENCE_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Collected at (place)">
              <input maxLength={300} value={form.collected_location} onChange={set("collected_location")} className={inputClass} />
            </FormField>
            <FormField label="Collected on">
              <input type="date" value={form.collected_at} onChange={set("collected_at")} className={inputClass} />
            </FormField>
          </div>
        </div>
        <FormField label="Officer notes">
          <textarea rows={2} maxLength={5000} value={form.description} onChange={set("description")}
            className={inputClass} placeholder="Where/how it was found, condition, chain of custody..." />
        </FormField>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={autoProcess} onChange={(e) => setAutoProcess(e.target.checked)} />
          Run the AI pipeline straight away (detect faces, people, vehicles, weapons, objects, text and timed events)
        </label>
        <ErrorText>{error}</ErrorText>
        <button type="submit" disabled={saving} className={primaryBtn}>{saving ? "Uploading..." : "Upload"}</button>
      </form>
    </Card>
  );
}

function EvidenceRow({ item, onOpen }) {
  const c = item.detection_counts;
  return (
    <button onClick={onOpen} className="flex w-full gap-4 rounded-xl bg-white p-4 text-left shadow-sm hover:ring-2 hover:ring-blue-200">
      <Thumb item={item} />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="font-semibold text-slate-800">{item.title}</h4>
          <ProcessingBadge p={item.processing} />
          <OptionBadge options={REVIEW_STATUSES} value={item.review_status} />
        </div>
        <p className="text-xs text-slate-500">
          {findOption(EVIDENCE_TYPES, item.evidence_type).label} · {item.filename} · {(item.size / 1024).toFixed(0)} KB ·
          uploaded by {item.uploaded_by.name}, {formatDateTime(item.created_at)}
        </p>
        <p className="text-xs text-slate-600">
          {(c.pending ?? 0) > 0 && <span className="mr-3 font-medium text-amber-700">{c.pending} detections need review</span>}
          {(c.confirmed ?? 0) > 0 && <span className="mr-3 text-green-700">{c.confirmed} identified</span>}
          {item.metadata?.taken_at && <span className="mr-3">📷 taken {item.metadata.taken_at.replace("T", " ")}</span>}
          {item.analysis && <span className="text-slate-500">{item.analysis.summary.slice(0, 140)}…</span>}
        </p>
      </div>
    </button>
  );
}

function CustodyLog({ item, onChange }) {
  const [form, setForm] = useState({ action: "transferred", holder: "", location: "", notes: "" });
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  async function add(e) {
    e.preventDefault();
    try {
      onChange(await apiPost(`/evidence/${item.id}/custody`, form));
      setForm({ ...form, holder: "", location: "", notes: "" });
      setOpen(false);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <Card title="Chain of custody" actions={<button onClick={() => setOpen(!open)} className={smallBtn}>+ Add step</button>}>
      {open && (
        <form onSubmit={add} className="mb-3 grid grid-cols-2 gap-2">
          <select value={form.action} onChange={set("action")} className={inputClass}>
            {CUSTODY_ACTIONS.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
          <input required placeholder="Now held by" value={form.holder} onChange={set("holder")} className={inputClass} />
          <input placeholder="Location" value={form.location} onChange={set("location")} className={inputClass} />
          <input placeholder="Notes" value={form.notes} onChange={set("notes")} className={inputClass} />
          <ErrorText>{error}</ErrorText>
          <button className={`${secondaryBtn} col-span-2`}>Save custody step</button>
        </form>
      )}
      <ol className="space-y-2 border-l-2 border-slate-200 pl-3 text-xs">
        {item.custody.map((c, i) => (
          <li key={i}>
            <span className="font-medium capitalize text-slate-800">{c.action}</span> · {c.holder}
            {c.location && ` · ${c.location}`} <span className="text-slate-400">({formatDateTime(c.at)}, recorded by {c.recorded_by?.name})</span>
            {c.notes && <p className="text-slate-500">{c.notes}</p>}
          </li>
        ))}
        {item.custody.length === 0 && <li className="text-slate-400">No custody steps recorded.</li>}
      </ol>
    </Card>
  );
}

function EvidenceDetail({ item, onChange, onDelete, onClose }) {
  const { caseId, focus } = useCaseNav();
  const [detections, setDetections] = useState([]);
  const [selected, setSelected] = useState(null);
  const [filter, setFilter] = useState("all");
  const [integrity, setIntegrity] = useState(null);
  const [error, setError] = useState("");
  const a = item.analysis;
  const p = item.processing;
  const canProcess = ANALYSABLE.some((t) => item.content_type.startsWith(t));
  const isOwner = getUser()?.id === item.uploaded_by.id;

  // Load detections (again when processing finishes)
  useEffect(() => {
    apiGet(`/cases/${caseId}/detections?evidence_id=${item.id}`).then(setDetections).catch((err) => setError(err.message));
  }, [caseId, item.id, p.status, p.finished_at]);

  const updateDetection = (d) => {
    setDetections((list) => list.map((x) => (x.id === d.id ? d : x)));
    apiGet(`/evidence/${item.id}`).then(onChange).catch(() => {}); // refresh counts + review status
  };

  async function run(fn) {
    setError("");
    try { await fn(); } catch (err) { setError(err.message); }
  }

  const process = () => run(async () => onChange(await apiPost(`/evidence/${item.id}/process`)));
  const verify = () => run(async () => setIntegrity(await apiGet(`/evidence/${item.id}/verify`)));
  const setReview = (value) => run(async () => {
    const reason = askReason(`Mark "${item.title}" as ${value.replace("_", " ")}?`);
    if (reason !== null) onChange(await apiPut(`/evidence/${item.id}`, { review_status: value }, { reason }));
  });
  const remove = () => run(async () => {
    if (!window.confirm(`Delete evidence "${item.title}" and its detections?`)) return;
    const reason = askReason("Why is this evidence being deleted?");
    if (reason === null) return;
    await apiDelete(`/evidence/${item.id}`, { reason });
    onDelete(item.id);
  });
  const openFile = () => run(async () => window.open(await fileUrl(item.id), "_blank"));

  const pending = detections.filter((d) => d.status === "pending").length;
  const shown = filter === "pending" ? detections.filter((d) => d.status === "pending") : detections;

  return (
    <div className="space-y-4" key={focus}>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white p-5 shadow-sm">
        <div>
          <button onClick={onClose} className="text-sm text-blue-600 hover:underline">← All evidence</button>
          <h3 className="mt-1 text-lg font-semibold text-slate-900">{item.title}</h3>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <ProcessingBadge p={p} />
            <OptionBadge options={REVIEW_STATUSES} value={item.review_status} />
            <span className="text-xs text-slate-500">
              {findOption(EVIDENCE_TYPES, item.evidence_type).label} · collected at {item.collected_location || "—"} on {formatDate(item.collected_at)}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={openFile} className={secondaryBtn}>Open file</button>
          {canProcess && (
            <button onClick={process} disabled={p.status === "processing"} className={primaryBtn}>
              {p.status === "processing" ? "Processing..." : p.status === "done" ? "Re-run AI pipeline" : "Run AI pipeline"}
            </button>
          )}
          {item.review_status !== "verified"
            ? <button onClick={() => setReview("verified")} disabled={pending > 0} title={pending ? "Review all detections first" : ""}
                className="rounded-md bg-green-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-50">
                Mark verified
              </button>
            : <button onClick={() => setReview("in_review")} className={secondaryBtn}>Re-open review</button>}
        </div>
      </div>
      <ErrorText>{error}</ErrorText>
      {p.status === "processing" && <Thinking text="AI is detecting entities and events in this evidence" />}
      {p.status === "failed" && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">Processing failed: {p.error}</p>}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-5">
        <div className="space-y-4 xl:col-span-3">
          <Card>
            <MediaViewer evidence={item} detections={detections} selectedId={selected} onSelect={setSelected} />
            {item.description && <p className="mt-3 text-sm text-slate-700"><span className="font-medium">Officer notes: </span>{item.description}</p>}
          </Card>

          {a && (
            <Card title="AI crime scene analysis" actions={<LevelBadge value={a.confidence} prefix="Confidence" />}>
              <p className="text-sm text-slate-700">{a.summary}</p>
              <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
                <BulletList title="Observations" items={a.observations} />
                <BulletList title="Possible clues" items={a.possible_clues} />
                <BulletList title="Readable text" items={item.visible_text} />
                <BulletList title="Suggested follow-up" items={a.suggested_follow_up} />
              </div>
              <p className="mt-3 text-xs text-slate-400">Analysed {formatDateTime(item.analyzed_at)}. AI output - verify before relying on it.</p>
            </Card>
          )}
        </div>

        <div className="space-y-4 xl:col-span-2">
          <Card title={`Detections (${detections.length})`}
            actions={<Segmented value={filter} onChange={setFilter}
              options={[{ value: "all", label: "All" }, { value: "pending", label: `Needs review (${pending})` }]} />}>
            {detections.length === 0 && (
              <p className="text-sm text-slate-400">{p.status === "done" ? "The AI found nothing to detect." : "Run the AI pipeline to detect people, vehicles, objects..."}</p>
            )}
            <p className="mb-2 text-xs text-slate-500">
              The AI only describes what it sees. <b>You</b> decide who or what it is: label it, correct it, or reject it.
            </p>
            <div className="max-h-[640px] space-y-2 overflow-y-auto pr-1">
              {shown.map((d) => (
                <DetectionCard key={d.id} det={d} evidence={item} selected={d.id === selected}
                  onSelect={setSelected} onChange={updateDetection} />
              ))}
            </div>
          </Card>

          <Card title="Integrity & metadata">
            <dl className="space-y-1 text-xs">
              <div><dt className="inline text-slate-500">SHA-256: </dt><dd className="inline break-all font-mono">{item.sha256 ?? "not recorded (uploaded before v2)"}</dd></div>
              {item.metadata?.taken_at && <div><dt className="inline text-slate-500">Taken at (EXIF): </dt><dd className="inline">{item.metadata.taken_at.replace("T", " ")}</dd></div>}
              {item.metadata?.camera && <div><dt className="inline text-slate-500">Camera: </dt><dd className="inline">{item.metadata.camera}</dd></div>}
              {item.metadata?.gps && (
                <div><dt className="inline text-slate-500">GPS: </dt><dd className="inline">
                  <a className="text-blue-600 hover:underline" target="_blank" rel="noreferrer"
                    href={`https://www.openstreetmap.org/?mlat=${item.metadata.gps.lat}&mlon=${item.metadata.gps.lng}#map=17/${item.metadata.gps.lat}/${item.metadata.gps.lng}`}>
                    {item.metadata.gps.lat}, {item.metadata.gps.lng}
                  </a></dd></div>
              )}
            </dl>
            {item.sha256 && <button onClick={verify} className={`${smallBtn} mt-2`}>Verify file integrity</button>}
            {integrity && (
              <p className={`mt-2 text-xs font-medium ${integrity.ok ? "text-green-700" : "text-red-700"}`}>
                {integrity.ok ? "✓ File unchanged since upload." : "✗ File does NOT match the fingerprint taken at upload!"}
              </p>
            )}
          </Card>

          <CustodyLog item={item} onChange={onChange} />
          {isOwner && <button onClick={remove} className={dangerLink}>Delete this evidence</button>}
        </div>
      </div>
    </div>
  );
}

export default function EvidenceTab({ caseId }) {
  const { focus, go } = useCaseNav();
  const [items, setItems] = useState(null);
  const [error, setError] = useState("");

  const load = () => apiGet(`/cases/${caseId}/evidence`).then(setItems).catch((err) => setError(err.message));
  useEffect(() => { load(); }, [caseId]); // eslint-disable-line react-hooks/exhaustive-deps

  // While the AI pipeline runs in the background, check again every few seconds
  const busy = items?.some((i) => i.processing.status === "processing");
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(load, POLL_MS);
    return () => clearInterval(timer);
  }, [busy]); // eslint-disable-line react-hooks/exhaustive-deps

  const replace = (updated) => setItems((list) => list.map((i) => (i.id === updated.id ? updated : i)));
  const focused = items?.find((i) => i.id === focus);

  if (focused) {
    return <EvidenceDetail item={focused} onChange={replace} onClose={() => go("evidence")}
      onDelete={(id) => { setItems(items.filter((i) => i.id !== id)); go("evidence"); }} />;
  }

  return (
    <div className="space-y-4">
      <UploadForm caseId={caseId} onUploaded={(item) => setItems([item, ...items])} />
      <ErrorText>{error}</ErrorText>
      {items === null && !error && <p className="text-sm text-slate-500">Loading...</p>}
      {items?.length === 0 && <EmptyState>No evidence uploaded yet.</EmptyState>}
      {items?.map((item) => <EvidenceRow key={item.id} item={item} onOpen={() => go("evidence", item.id)} />)}
    </div>
  );
}
