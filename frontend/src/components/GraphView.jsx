import { useEffect, useMemo, useRef, useState } from "react";
import ForceGraph2D from "react-force-graph-2d";
import { ENTITY_TYPES, findOption } from "../constants/cases.js";

const POI_RING = "#ef4444";
const SUGGESTED = "#a78bfa"; // AI suggestion, not yet confirmed

// Keep the graph as wide as its box
function useWidth(ref) {
  const [width, setWidth] = useState(600);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

// Network view of entities (nodes) and relationships (arrows).
// highlight = {nodes: Set, links: Set} to light up a path; everything else fades.
export default function GraphView({ nodes, links, height = 520, highlight, onNodeClick, onLinkClick, labels = true }) {
  const boxRef = useRef(null);
  const graphRef = useRef(null);
  const width = useWidth(boxRef);

  // The graph library changes the objects it gets, so give it fresh copies
  const graphData = useMemo(
    () => ({ nodes: nodes.map((n) => ({ ...n })), links: links.map((l) => ({ ...l })) }),
    [nodes, links]
  );
  const lit = (set, id) => !highlight || set.has(id);

  return (
    <div ref={boxRef} className="overflow-hidden rounded-xl bg-white">
      <ForceGraph2D
        ref={graphRef}
        graphData={graphData}
        width={width}
        height={height}
        nodeId="id"
        linkDirectionalArrowLength={5}
        linkDirectionalArrowRelPos={1}
        linkColor={(l) => (!lit(highlight?.links, l.id) ? "#eef2f7" : l.status === "suggested" ? SUGGESTED : highlight ? "#2563eb" : "#94a3b8")}
        linkWidth={(l) => (highlight && lit(highlight.links, l.id) ? 2.5 : 1)}
        linkLineDash={(l) => (l.status === "suggested" ? [4, 3] : null)}
        linkLabel={(l) => `${l.relation.replaceAll("_", " ").toLowerCase()}${l.status === "suggested" ? " (AI suggestion)" : ""}${l.description ? ": " + l.description : ""}`}
        nodeLabel={(n) => `${n.name} (${n.type}${n.role ? ", " + n.role : ""})`}
        onNodeClick={onNodeClick}
        onLinkClick={onLinkClick}
        cooldownTicks={120}
        onEngineStop={() => graphRef.current?.zoomToFit(400, 40)} // fit everything in view once the layout settles
        // Each node: coloured circle by type, red ring for persons of interest, name underneath
        nodeCanvasObject={(node, ctx, scale) => {
          const on = lit(highlight?.nodes, node.id);
          const r = node.poi || node.role === "suspect" ? 7 : 5.5;
          ctx.globalAlpha = on ? 1 : 0.2;
          ctx.beginPath();
          ctx.arc(node.x, node.y, r, 0, 2 * Math.PI);
          ctx.fillStyle = findOption(ENTITY_TYPES, node.type).hex ?? "#64748b";
          ctx.fill();
          if (node.poi || node.role === "suspect") {
            ctx.lineWidth = 2.5 / scale;
            ctx.strokeStyle = POI_RING;
            ctx.stroke();
          }
          if (labels || on) {
            const fontSize = Math.max(10 / scale, 3);
            ctx.font = `${fontSize}px sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "top";
            ctx.fillStyle = "#1e293b";
            ctx.fillText(node.name, node.x, node.y + r + 2);
          }
          ctx.globalAlpha = 1;
        }}
        nodePointerAreaPaint={(node, color, ctx) => {
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(node.x, node.y, 9, 0, 2 * Math.PI);
          ctx.fill();
        }}
      />
    </div>
  );
}

export function GraphLegend() {
  return (
    <ul className="grid grid-cols-2 gap-1 text-xs">
      {ENTITY_TYPES.map((t) => (
        <li key={t.value} className="flex items-center gap-2">
          <span className="h-3 w-3 rounded-full" style={{ background: t.hex }} /> {t.label}
        </li>
      ))}
      <li className="flex items-center gap-2">
        <span className="h-3 w-3 rounded-full border-2" style={{ borderColor: POI_RING }} /> Suspect / POI
      </li>
      <li className="flex items-center gap-2">
        <span className="w-4 border-t-2 border-dashed" style={{ borderColor: SUGGESTED }} /> AI suggestion
      </li>
    </ul>
  );
}
