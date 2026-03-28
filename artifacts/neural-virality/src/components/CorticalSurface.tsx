/**
 * CorticalSurface — simplified lateral brain SVG projection.
 *
 * Renders a schematic left-hemisphere lateral view with brain regions
 * color-coded by their activation score from the pipeline's Stage 1
 * output (real TRIBE v2 decoder outputs when Modal GPU is live;
 * LLM-approximated schema-compatible scores when in fallback mode).
 *
 * Region positions are anatomically approximate based on the standard
 * lateral sulcal landmarks of the human cerebral cortex.
 */

import React from "react";

interface BrainRegion {
  name: string;
  score: number;
  category: string;
}

interface CorticalSurfaceProps {
  regions: BrainRegion[];
  numVertices?: number;
  width?: number;
  height?: number;
}

// Approximate anatomical positions (cx, cy, rx, ry) on a 400×300 canvas,
// left-hemisphere lateral view. Based on standard neuroanatomy landmarks.
const REGION_GEOMETRY: Record<string, { cx: number; cy: number; rx: number; ry: number }> = {
  "V1/V2 Visual":        { cx: 370, cy: 180, rx: 30, ry: 24 },
  "Visual Cortex":       { cx: 370, cy: 180, rx: 30, ry: 24 },
  "Fusiform Gyrus":      { cx: 330, cy: 220, rx: 28, ry: 18 },
  "Amygdala":            { cx: 210, cy: 190, rx: 22, ry: 18 },
  "Nucleus Accumbens":   { cx: 150, cy: 185, rx: 20, ry: 15 },
  "Prefrontal Cortex":   { cx: 75,  cy: 120, rx: 55, ry: 44 },
  "Hippocampus":         { cx: 275, cy: 215, rx: 30, ry: 16 },
  "Superior Temporal":   { cx: 240, cy: 230, rx: 40, ry: 18 },
  "Insula":              { cx: 200, cy: 155, rx: 24, ry: 20 },
};

// Score 0-100 → heatmap color (blue=low, green=mid, red=high)
function scoreToColor(score: number): string {
  const t = Math.max(0, Math.min(1, score / 100));
  if (t < 0.5) {
    // Blue (0,60,200) → Green (30,180,60)
    const r = Math.round(0 + t * 2 * 30);
    const g = Math.round(60 + t * 2 * 120);
    const b = Math.round(200 + t * 2 * (60 - 200));
    return `rgb(${r},${g},${b})`;
  } else {
    // Green (30,180,60) → Red (220,40,40)
    const tt = (t - 0.5) * 2;
    const r = Math.round(30 + tt * 190);
    const g = Math.round(180 - tt * 140);
    const b = Math.round(60 - tt * 20);
    return `rgb(${r},${g},${b})`;
  }
}

export function CorticalSurface({ regions, numVertices, width = 400, height = 300 }: CorticalSurfaceProps) {
  // Map region names to scores
  const scoreMap: Record<string, number> = {};
  for (const r of regions) {
    scoreMap[r.name] = r.score;
  }

  // Build display list: match each region name to geometry
  const displayRegions = Object.entries(REGION_GEOMETRY).map(([name, geo]) => {
    // Find score for this region (direct match or partial)
    const score = scoreMap[name] ??
      Object.entries(scoreMap).find(([k]) => k.includes(name.split(" ")[0]))?.[1] ??
      0;
    return { name, geo, score };
  });

  // Filter to only show regions that have data
  const activeRegions = displayRegions.filter(r => {
    const hasData = regions.some(region =>
      region.name === r.name ||
      region.name.includes(r.name.split(" ")[0]) ||
      r.name.includes(region.name.split(" ")[0])
    );
    return hasData || r.score > 0;
  });

  return (
    <div className="relative">
      <svg
        viewBox="0 0 400 300"
        width={width}
        height={height}
        aria-label="Cortical activation projection — lateral view, left hemisphere"
        className="w-full max-w-full"
      >
        {/* Brain outline — schematic left hemisphere lateral silhouette */}
        <g opacity={0.25} fill="none" stroke="currentColor" strokeWidth={1.5} className="text-white/40">
          {/* Main cortex outline */}
          <path d="M 80 260 C 40 260 20 220 20 180 C 20 120 40 80 80 60 C 110 44 150 38 195 38 C 250 38 300 55 340 88 C 370 112 390 145 390 175 C 390 210 370 240 340 255 C 310 270 280 275 250 275 C 220 275 195 268 175 260 C 155 252 130 260 105 260 Z" />
          {/* Central sulcus approximation */}
          <path d="M 220 45 C 215 90 210 130 200 160" strokeDasharray="4 3" />
          {/* Sylvian fissure */}
          <path d="M 100 160 C 150 155 190 150 230 150" strokeDasharray="4 3" />
          {/* Frontal pole */}
          <path d="M 30 140 C 50 130 65 120 80 110" />
          {/* Occipital pole */}
          <path d="M 350 160 C 370 170 385 185 390 200" />
        </g>

        {/* Brain region "blobs" — colored ellipses by activation score */}
        {displayRegions.map(({ name, geo, score }) => {
          const color = scoreToColor(score);
          const hasData = regions.some(r =>
            r.name === name ||
            r.name.includes(name.split(" ")[0]) ||
            name.includes(r.name.split(" ")[0])
          );
          const opacity = hasData ? 0.85 : 0.15;
          return (
            <g key={name}>
              <ellipse
                cx={geo.cx}
                cy={geo.cy}
                rx={geo.rx}
                ry={geo.ry}
                fill={color}
                opacity={opacity}
                stroke="rgba(255,255,255,0.3)"
                strokeWidth={0.5}
              />
              {/* Score label inside region if large enough */}
              {geo.rx > 24 && (
                <text
                  x={geo.cx}
                  y={geo.cy + 1}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fontSize={9}
                  fill="white"
                  fontWeight="600"
                  opacity={opacity}
                >
                  {Math.round(score)}
                </text>
              )}
            </g>
          );
        })}

        {/* Labels for major regions — positioned outside the blob */}
        {displayRegions.map(({ name, geo, score }) => {
          const hasData = regions.some(r =>
            r.name === name ||
            r.name.includes(name.split(" ")[0]) ||
            name.includes(r.name.split(" ")[0])
          );
          if (!hasData) return null;
          const labelX = geo.cx > 200 ? geo.cx + geo.rx + 4 : geo.cx - geo.rx - 4;
          const anchor = geo.cx > 200 ? "start" : "end";
          // Only show label for select regions to avoid crowding
          const showLabel = ["Prefrontal Cortex", "Visual Cortex", "V1/V2 Visual", "Hippocampus", "Superior Temporal"].includes(name);
          if (!showLabel) return null;
          const shortName = name.length > 14 ? name.split(" ").slice(0, 2).join(" ") : name;
          return (
            <text
              key={`label-${name}`}
              x={labelX}
              y={geo.cy}
              textAnchor={anchor}
              dominantBaseline="middle"
              fontSize={8.5}
              fill="rgba(255,255,255,0.6)"
            >
              {shortName}
            </text>
          );
        })}

        {/* Compass rose: "Anterior" / "Posterior" */}
        <text x={16} y={290} fontSize={8} fill="rgba(255,255,255,0.35)" textAnchor="start">Anterior →</text>
        <text x={384} y={290} fontSize={8} fill="rgba(255,255,255,0.35)" textAnchor="end">← Posterior</text>
        <text x={8} y={148} fontSize={8} fill="rgba(255,255,255,0.35)" textAnchor="start" transform="rotate(-90, 8, 148)">Dorsal</text>
      </svg>

      {/* Score heatmap scale */}
      <div className="mt-2 flex items-center gap-2">
        <span className="text-xs text-muted-foreground">0</span>
        <div
          className="h-2 flex-1 rounded-full"
          style={{
            background: "linear-gradient(to right, rgb(0,60,200), rgb(30,180,60), rgb(220,40,40))",
          }}
        />
        <span className="text-xs text-muted-foreground">100</span>
      </div>
      {numVertices != null && numVertices > 0 && (
        <p className="mt-1.5 text-[10px] text-muted-foreground text-center">
          Derived from {numVertices.toLocaleString()} cortical vertices (TRIBE v2 GPU prediction)
        </p>
      )}
    </div>
  );
}
