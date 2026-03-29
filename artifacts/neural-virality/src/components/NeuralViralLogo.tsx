import React from "react";

interface NeuralViralLogoProps {
  size?: number;
  dark?: boolean;
  showWordmark?: boolean;
  className?: string;
}

export function NeuralViralIcon({ size = 32, dark = true }: { size?: number; dark?: boolean }) {
  const s = size;
  const cx = s / 2, cy = s / 2;
  const r = s * 0.11;
  const lineColor = dark ? "#1e4a6e" : "#93c5fd";
  const nodeFill = dark ? "hsl(225,35%,10%)" : "#e2e8f0";
  const centerBg = dark ? "hsl(225,35%,8%)" : "#fff";

  const dendrites: [number, number][] = [
    [0.18, 0.22], [0.82, 0.22],
    [0.08, 0.62], [0.92, 0.62],
    [0.38, 0.88], [0.62, 0.88],
  ];

  return (
    <svg
      width={s}
      height={s}
      viewBox={`0 0 ${s} ${s}`}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="NeuralViral logo icon"
    >
      <defs>
        <radialGradient id={`nv-glow-${s}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#08b3e5" stopOpacity={dark ? "0.35" : "0.12"} />
          <stop offset="100%" stopColor="#08b3e5" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`nv-varm-${s}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#08b3e5" />
          <stop offset="100%" stopColor="#7c3aed" />
        </linearGradient>
      </defs>

      {/* Radial glow */}
      <circle cx={cx} cy={cy} r={s * 0.4} fill={`url(#nv-glow-${s})`} />

      {/* Dendrite connections */}
      {dendrites.map(([nx, ny], i) => {
        const x2 = nx * s, y2 = ny * s;
        return (
          <g key={i}>
            <line
              x1={cx} y1={cy} x2={x2} y2={y2}
              stroke={lineColor}
              strokeWidth={s * 0.014}
              strokeLinecap="round"
            />
            <circle
              cx={x2} cy={y2}
              r={s * 0.048}
              fill={nodeFill}
              stroke={lineColor}
              strokeWidth={s * 0.025}
            />
          </g>
        );
      })}

      {/* V-arms (viral spike) */}
      <line
        x1={cx} y1={cy}
        x2={cx - s * 0.3} y2={cy - s * 0.35}
        stroke="#08b3e5"
        strokeWidth={s * 0.03}
        strokeLinecap="round"
      />
      <line
        x1={cx} y1={cy}
        x2={cx + s * 0.3} y2={cy - s * 0.35}
        stroke={`url(#nv-varm-${s})`}
        strokeWidth={s * 0.03}
        strokeLinecap="round"
      />

      {/* Center node */}
      <circle cx={cx} cy={cy} r={r} fill={centerBg} stroke="#08b3e5" strokeWidth={s * 0.04} />
      <circle cx={cx} cy={cy} r={r * 0.5} fill="#08b3e5" />
    </svg>
  );
}

export default function NeuralViralLogo({
  size = 32,
  dark = true,
  showWordmark = true,
  className,
}: NeuralViralLogoProps) {
  return (
    <div
      className={className}
      style={{ display: "flex", alignItems: "center", gap: Math.round(size * 0.33) }}
    >
      <NeuralViralIcon size={size} dark={dark} />
      {showWordmark && (
        <span
          style={{
            fontFamily: "Outfit, sans-serif",
            fontWeight: 700,
            fontSize: Math.round(size * 0.6),
            letterSpacing: "-0.3px",
            color: dark ? "#f8fafc" : "#0f172a",
            lineHeight: 1,
          }}
        >
          Neural<span style={{ color: "#08b3e5" }}>Viral</span>
        </span>
      )}
    </div>
  );
}
