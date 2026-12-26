import { NODE_DEFS } from "@wb/flow-core";
import type { PreviewData } from "@/lib/api/types";

export function MiniFlow({ preview }: { preview?: PreviewData }) {
  if (!preview || preview.nodes.length === 0) {
    return (
      <div className="relative flex h-full w-full items-center justify-center">
        <svg viewBox="0 0 380 140" className="h-full w-full max-w-[380px]" aria-hidden="true">
          <path d="M190 70 C 190 46, 130 58, 96 46" stroke="#CBD5E5" strokeWidth="1.6" strokeDasharray="4 5" fill="none" strokeLinecap="round" />
          <path d="M190 70 C 190 94, 250 82, 284 94" stroke="#CBD5E5" strokeWidth="1.6" strokeDasharray="4 5" fill="none" strokeLinecap="round" />
          <g opacity="0.55">
            <rect x="28" y="28" width="84" height="30" rx="9" fill="#FFFFFF" stroke="#DCE3EF" />
            <rect x="36" y="37" width="12" height="12" rx="4" fill="#E5EBF5" />
            <rect x="54" y="40" width="44" height="6" rx="3" fill="#D5DDEA" />
          </g>
          <g opacity="0.55">
            <rect x="268" y="76" width="84" height="30" rx="9" fill="#FFFFFF" stroke="#DCE3EF" />
            <rect x="276" y="85" width="12" height="12" rx="4" fill="#E5EBF5" />
            <rect x="294" y="88" width="44" height="6" rx="3" fill="#D5DDEA" />
          </g>
          <g>
            <rect x="146" y="50" width="88" height="40" rx="11" fill="#FFFFFF" stroke="#C9D7FB" />
            <rect x="156" y="61" width="18" height="18" rx="6" fill="#EAF0FF" />
            <path d="M165 66v8M161 70h8" stroke="#3B6FF5" strokeWidth="1.8" strokeLinecap="round" />
            <rect x="180" y="65" width="40" height="6" rx="3" fill="#C4CFE2" />
            <rect x="180" y="75" width="26" height="5" rx="2.5" fill="#DCE3EF" />
          </g>
        </svg>
        <span className="absolute bottom-2.5 left-1/2 -translate-x-1/2 rounded-full border border-line/80 bg-white/80 px-2.5 py-0.5 text-[10.5px] font-semibold text-ink-muted backdrop-blur-sm">
          Empty canvas
        </span>
      </div>
    );
  }

  const nodeById = new Map(preview.nodes.map((node) => [node.id, node]));
  const minX = Math.min(...preview.nodes.map((node) => node.x));
  const minY = Math.min(...preview.nodes.map((node) => node.y));
  const maxX = Math.max(...preview.nodes.map((node) => node.x + 236));
  const maxY = Math.max(...preview.nodes.map((node) => node.y + 68));
  const pad = 34;
  const viewBox = `${minX - pad} ${minY - pad} ${Math.max(120, maxX - minX + pad * 2)} ${Math.max(80, maxY - minY + pad * 2)}`;

  return (
    <div className="h-full w-full">
      <svg
        viewBox={viewBox}
        preserveAspectRatio="xMidYMid meet"
        className="h-full w-full transition-transform duration-500 ease-out group-hover:scale-[1.035]"
        aria-hidden="true"
      >
        {preview.edges.map((edge, index) => {
          const source = nodeById.get(edge.source);
          const target = nodeById.get(edge.target);
          if (!source || !target) return null;
          const sx = source.x + 118;
          const sy = source.y + 68;
          const tx = target.x + 118;
          const ty = target.y;
          const mid = Math.max(28, (ty - sy) * 0.5);
          return (
            <path
              key={`${edge.source}-${edge.target}-${index}`}
              d={`M ${sx} ${sy} C ${sx} ${sy + mid}, ${tx} ${ty - mid}, ${tx} ${ty}`}
              fill="none"
              stroke="#BEC9DB"
              strokeWidth="3"
              strokeLinecap="round"
            />
          );
        })}
        {preview.nodes.map((node) => {
          const def = NODE_DEFS[node.type];
          return (
            <g key={node.id}>
              <rect
                x={node.x}
                y={node.y}
                width="236"
                height="68"
                rx="16"
                fill="#FFFFFF"
                stroke="#DFE5EF"
                strokeWidth="2"
                style={{ filter: "drop-shadow(0 4px 8px rgba(16,24,40,0.06))" }}
              />
              <rect x={node.x + 14} y={node.y + 16} width="36" height="36" rx="10" fill={def.accentSoft} />
              <circle cx={node.x + 32} cy={node.y + 34} r="7" fill={def.accent} opacity="0.9" />
              <rect x={node.x + 62} y={node.y + 23} width="112" height="10" rx="5" fill="#475467" opacity="0.72" />
              <rect x={node.x + 62} y={node.y + 40} width="68" height="7" rx="3.5" fill="#98A2B3" opacity="0.55" />
            </g>
          );
        })}
      </svg>
    </div>
  );
}
