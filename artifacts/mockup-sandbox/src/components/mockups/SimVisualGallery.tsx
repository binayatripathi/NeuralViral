import { useState } from "react";

const BASE = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";

const PREVIEWS = [
  {
    id: "SimVisualA",
    label: "Option A — Stage-Matched",
    desc: "Brain SVG pulses · Force-directed graph · Flipping variant cards",
    color: "#00e5ff",
  },
  {
    id: "SimVisualB",
    label: "Option B — Neural Data Stream",
    desc: "Animated node grid · Color temp shifts · Ring progress",
    color: "#a855f7",
  },
  {
    id: "SimVisualC",
    label: "Option C — Live Metrics Ticker",
    desc: "Terminal-style readout · Typewriter metrics · Stage timeline",
    color: "#f97316",
  },
  {
    id: "SimVisualD",
    label: "Option D — Cinematic Brain",
    desc: "Rotating 3D brain · Orbiting data cards · Scanline sweep",
    color: "#22c55e",
  },
];

export default function SimVisualGallery() {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  return (
    <div
      className="w-full min-h-screen p-6"
      style={{ background: "#030712", fontFamily: "system-ui, sans-serif" }}
    >
      <div className="text-center mb-6">
        <div className="text-xs tracking-[0.3em] text-slate-500 uppercase mb-2">
          NeuralVirality AI Pipeline
        </div>
        <h1 className="text-2xl font-bold text-white mb-1">
          Processing Animation Concepts
        </h1>
        <p className="text-sm text-slate-400">
          Four sci-fi visual concepts for the simulation processing screen — compare and choose
        </p>
      </div>

      <div
        className="grid gap-5"
        style={{ gridTemplateColumns: "repeat(2, 1fr)" }}
      >
        {PREVIEWS.map((preview, i) => (
          <div
            key={preview.id}
            className="flex flex-col rounded-xl overflow-hidden border transition-all duration-300"
            style={{
              borderColor: hoveredIdx === i ? preview.color + "60" : "#1e293b",
              boxShadow: hoveredIdx === i ? `0 0 24px ${preview.color}20` : "none",
            }}
            onMouseEnter={() => setHoveredIdx(i)}
            onMouseLeave={() => setHoveredIdx(null)}
          >
            <div
              className="px-4 py-3 flex items-center gap-3 border-b"
              style={{ background: "#0f172a", borderColor: "#1e293b" }}
            >
              <div
                className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                style={{
                  background: preview.color,
                  boxShadow: `0 0 6px ${preview.color}`,
                }}
              />
              <div>
                <div className="text-sm font-semibold text-white">{preview.label}</div>
                <div className="text-xs text-slate-500">{preview.desc}</div>
              </div>
            </div>

            <div style={{ height: 340, background: "#020617" }}>
              <iframe
                src={`${BASE}/preview/${preview.id}`}
                title={preview.label}
                width="100%"
                height="100%"
                style={{
                  border: "none",
                  display: "block",
                }}
                allow="autoplay"
              />
            </div>
          </div>
        ))}
      </div>

      <div className="mt-6 text-center text-xs text-slate-600">
        All four options loop automatically through: TRIBE v2 → MiroFish → AutoResearch stages
      </div>
    </div>
  );
}
