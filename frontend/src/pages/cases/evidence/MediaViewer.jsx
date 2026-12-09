import { useEffect, useRef, useState } from "react";
import { DETECTION_STATUSES, findOption } from "../../../constants/cases.js";
import useFileUrl from "../../../hooks/useFileUrl.js";
import { useCaseNav } from "../caseNav.js";

// "01:15" or "1:02:03" -> seconds
function toSeconds(t) {
  const parts = String(t).split(":").map(Number);
  if (parts.some(Number.isNaN)) return null;
  return parts.reduce((total, p) => total * 60 + p, 0);
}

// Box label: the officer's name for it once identified, else the temporary ID
function boxLabel(d, entityById) {
  return d.status === "confirmed" && entityById[d.entity_id] ? entityById[d.entity_id].name : d.temp_id;
}

// Shows the evidence file with the AI detections on top:
// - photos: a coloured box per detection (amber = needs review, green = identified)
// - videos: the player + "jump to" buttons for every detection timestamp
// - text: the file content
export default function MediaViewer({ evidence, detections, selectedId, onSelect }) {
  const url = useFileUrl(evidence.id);
  const { entityById } = useCaseNav();
  const videoRef = useRef(null);
  const [text, setText] = useState(null);
  const type = evidence.content_type;

  useEffect(() => {
    if (url && type.startsWith("text/")) fetch(url).then((r) => r.text()).then(setText).catch(() => {});
  }, [url, type]);

  if (!url) return <div className="h-64 animate-pulse rounded-lg bg-slate-100" />;

  if (type.startsWith("image/")) {
    const shown = detections.filter((d) => d.box?.length && d.status !== "rejected");
    return (
      <div className="relative inline-block max-w-full overflow-hidden rounded-lg bg-slate-900">
        <img src={url} alt={evidence.title} className="block max-h-[520px] max-w-full" />
        {shown.map((d) => {
          const [y0, x0, y1, x1] = d.box;
          const color = findOption(DETECTION_STATUSES, d.status).hex;
          const active = d.id === selectedId;
          return (
            <button key={d.id} type="button" onClick={() => onSelect(d.id)} title={`${d.temp_id}: ${d.label}`}
              className="absolute"
              style={{
                top: `${y0 / 10}%`, left: `${x0 / 10}%`, height: `${(y1 - y0) / 10}%`, width: `${(x1 - x0) / 10}%`,
                border: `${active ? 3 : 2}px solid ${color}`,
                boxShadow: active ? `0 0 0 3px rgba(255,255,255,.7)` : undefined,
              }}>
              <span className="absolute -top-5 left-0 whitespace-nowrap rounded px-1 text-[10px] font-semibold text-white"
                style={{ background: color }}>
                {boxLabel(d, entityById)}
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  if (type.startsWith("video/")) {
    const timed = detections.filter((d) => d.timestamps?.length && d.status !== "rejected");
    return (
      <div className="space-y-2">
        <video ref={videoRef} src={url} controls className="max-h-[480px] w-full rounded-lg bg-black" />
        {timed.length > 0 && (
          <div className="flex flex-wrap gap-1 text-xs">
            <span className="text-slate-500">Jump to:</span>
            {timed.flatMap((d) => d.timestamps.map((t) => (
              <button key={`${d.id}-${t}`} type="button"
                onClick={() => {
                  const s = toSeconds(t);
                  if (s !== null && videoRef.current) { videoRef.current.currentTime = s; videoRef.current.play(); }
                  onSelect(d.id);
                }}
                className={`rounded border px-1.5 py-0.5 hover:bg-slate-50 ${d.id === selectedId ? "border-blue-500" : "border-slate-300"}`}>
                <span className="font-mono">{t}</span> {boxLabel(d, entityById)}
              </button>
            )))}
          </div>
        )}
      </div>
    );
  }

  if (type.startsWith("audio/")) return <audio src={url} controls className="w-full" />;
  if (type.startsWith("text/")) {
    return <pre className="max-h-[480px] overflow-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-4 text-xs text-slate-700">{text ?? "Loading..."}</pre>;
  }
  if (type === "application/pdf") return <iframe src={url} title={evidence.title} className="h-[520px] w-full rounded-lg border" />;
  return <p className="text-sm text-slate-500">No preview for this file type. Use "Open file".</p>;
}
