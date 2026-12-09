import useFileUrl from "../hooks/useFileUrl.js";
import { ENTITY_TYPES, findOption } from "../constants/cases.js";

// Shows only the part of an evidence photo inside a detection box (e.g. one face).
// box = [ymin, xmin, ymax, xmax] on a 0-1000 scale; width/height = photo size (keeps the shape right)
export function Crop({ evidenceId, box, width, height, size = 56, className = "" }) {
  const url = useFileUrl(evidenceId, Boolean(box?.length));
  if (!box?.length) return null;
  const [y0, x0, y1, x1] = box.map((v) => v / 1000);
  const w = x1 - x0, h = y1 - y0;
  // Real shape of the cropped area, so faces aren't stretched
  const aspect = Math.min(Math.max(((w * (width || 1)) / (h * (height || 1))) || 1, 0.4), 2.5);
  const style = {
    height: size,
    width: Math.round(size * aspect),
    backgroundImage: url ? `url(${url})` : undefined,
    backgroundSize: `${100 / w}% ${100 / h}%`,
    backgroundPosition: `${w < 1 ? (x0 / (1 - w)) * 100 : 0}% ${h < 1 ? (y0 / (1 - h)) * 100 : 0}%`,
  };
  return <div className={`shrink-0 rounded-md bg-slate-200 bg-no-repeat ${url ? "" : "animate-pulse"} ${className}`} style={style} />;
}

// Picture of an entity: a crop of the photo that identified it, or its initials
export function EntityAvatar({ entity, size = 40 }) {
  const a = entity.avatar;
  if (a?.box?.length) return <Crop evidenceId={a.evidence_id} box={a.box} width={a.width} height={a.height} size={size} className="rounded-full" />;
  const type = findOption(ENTITY_TYPES, entity.type);
  const initials = entity.name.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  return (
    <div className="flex shrink-0 items-center justify-center rounded-full font-semibold text-white"
      style={{ width: size, height: size, background: type.hex ?? "#64748b", fontSize: size / 2.8 }}>
      {initials}
    </div>
  );
}
