import React from "react";

const CYAN = "#08b3e5";
const PURPLE = "#7c3aed";
const CYAN_LIGHT = "hsl(199,89%,68%)";
const PURPLE_LIGHT = "hsl(271,81%,76%)";

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ color: "#94a3b8", fontSize: 11, fontFamily: "Inter, sans-serif", letterSpacing: "0.12em", textTransform: "uppercase", marginBottom: 16, fontWeight: 600 }}>
      {children}
    </div>
  );
}

function DarkBg({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div style={{ background: "hsl(225,35%,6%)", borderRadius: 12, padding: 24, display: "flex", alignItems: "center", justifyContent: "center", flex: 1, minWidth: 0, ...style }}>
      {children}
    </div>
  );
}

function LightBg({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div style={{ background: "#f1f5f9", borderRadius: 12, padding: 24, display: "flex", alignItems: "center", justifyContent: "center", flex: 1, minWidth: 0, ...style }}>
      {children}
    </div>
  );
}

/* ──────────────────────────────────────────────────────────────
   DIRECTION A: Synapse Node
   A central neuron node whose outgoing connections subtly
   form a "V" upward arrow. Cyan glow. Icon + Wordmark + Lockup.
─────────────────────────────────────────────────────────────── */

function SynapseNodeIcon({ size = 48, dark = true }: { size?: number; dark?: boolean }) {
  const s = size;
  const cx = s / 2, cy = s / 2;
  const r = s * 0.11;
  const glow = dark;

  const nodeColor = CYAN;
  const lineColor = dark ? "#1e4a6e" : "#93c5fd";
  const accentLine = CYAN;

  return (
    <svg width={s} height={s} viewBox={`0 0 ${s} ${s}`} fill="none" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <radialGradient id={`ng-${s}-${dark}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={CYAN} stopOpacity={glow ? "0.35" : "0.15"} />
          <stop offset="100%" stopColor={CYAN} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`nline-${s}-${dark}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={CYAN} />
          <stop offset="100%" stopColor={PURPLE} />
        </linearGradient>
      </defs>

      {glow && <circle cx={cx} cy={cy} r={s * 0.4} fill={`url(#ng-${s}-${dark})`} />}

      {/* Secondary dendrite nodes */}
      {[
        [0.18, 0.22], [0.82, 0.22],
        [0.08, 0.62], [0.92, 0.62],
        [0.38, 0.88], [0.62, 0.88],
      ].map(([nx, ny], i) => {
        const x2 = nx * s, y2 = ny * s;
        return (
          <g key={i}>
            <line x1={cx} y1={cy} x2={x2} y2={y2}
              stroke={lineColor} strokeWidth={s * 0.014} strokeLinecap="round" />
            <circle cx={x2} cy={y2} r={s * 0.048} fill={dark ? "hsl(225,35%,10%)" : "#e2e8f0"} stroke={lineColor} strokeWidth={s * 0.025} />
          </g>
        );
      })}

      {/* V-arm lines (upward viral spike shape) – accented */}
      <line x1={cx} y1={cy} x2={cx - s * 0.3} y2={cy - s * 0.35}
        stroke={accentLine} strokeWidth={s * 0.03} strokeLinecap="round" />
      <line x1={cx} y1={cy} x2={cx + s * 0.3} y2={cy - s * 0.35}
        stroke={`url(#nline-${s}-${dark})`} strokeWidth={s * 0.03} strokeLinecap="round" />

      {/* Central node */}
      <circle cx={cx} cy={cy} r={r} fill={dark ? "hsl(225,35%,8%)" : "#fff"} stroke={CYAN} strokeWidth={s * 0.04} />
      <circle cx={cx} cy={cy} r={r * 0.5} fill={CYAN} />
    </svg>
  );
}

function SynapseNodeWordmark({ dark = true, size = 1 }: { dark?: boolean; size?: number }) {
  const color = dark ? "#f8fafc" : "#0f172a";
  const accentColor = CYAN;
  const fs = Math.round(24 * size);
  return (
    <svg width={Math.round(200 * size)} height={Math.round(36 * size)} viewBox="0 0 200 36" fill="none" xmlns="http://www.w3.org/2000/svg">
      <text x="0" y={Math.round(28 * size)} fontFamily="Outfit, sans-serif" fontWeight="700" fontSize={fs} fill={color} letterSpacing="-0.5">Neural</text>
      <text x={Math.round(86 * size)} y={Math.round(28 * size)} fontFamily="Outfit, sans-serif" fontWeight="700" fontSize={fs} fill={accentColor} letterSpacing="-0.5">Viral</text>
    </svg>
  );
}

function SynapseNodeLockup({ size = 1, dark = true }: { size?: number; dark?: boolean }) {
  const iconSize = Math.round(48 * size);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: Math.round(12 * size) }}>
      <SynapseNodeIcon size={iconSize} dark={dark} />
      <SynapseNodeWordmark dark={dark} size={size} />
    </div>
  );
}

/* ──────────────────────────────────────────────────────────────
   DIRECTION B: Neural Pulse
   A brainwave EEG line that peaks into a sharp upward viral spike.
─────────────────────────────────────────────────────────────── */

function NeuralPulseIcon({ size = 48, dark = true }: { size?: number; dark?: boolean }) {
  const s = size;
  const glow = dark;

  return (
    <svg width={s} height={s} viewBox={`0 0 ${s} ${s}`} fill="none" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id={`pg-${s}-${dark}`} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor={CYAN} />
          <stop offset="100%" stopColor={PURPLE} />
        </linearGradient>
        <filter id={`pglow-${s}-${dark}`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation={s * 0.04} result="blur" />
          <feComposite in="SourceGraphic" in2="blur" operator="over" />
        </filter>
      </defs>

      {/* Background circle */}
      <rect x={s * 0.08} y={s * 0.08} width={s * 0.84} height={s * 0.84} rx={s * 0.18}
        fill={dark ? "hsl(225,35%,10%)" : "#e8f4fb"}
        stroke={CYAN} strokeWidth={s * 0.025} strokeOpacity="0.4" />

      {/* EEG flat → spike → flat path */}
      {/* Start flat at y=60%, spike peak at x=50%,y=15%, back flat at y=60% */}
      <polyline
        points={`${s * 0.1},${s * 0.62} ${s * 0.28},${s * 0.62} ${s * 0.35},${s * 0.55} ${s * 0.4},${s * 0.7} ${s * 0.5},${s * 0.18} ${s * 0.6},${s * 0.7} ${s * 0.65},${s * 0.55} ${s * 0.72},${s * 0.62} ${s * 0.9},${s * 0.62}`}
        stroke={`url(#pg-${s}-${dark})`}
        strokeWidth={s * 0.055}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
        filter={glow ? `url(#pglow-${s}-${dark})` : undefined}
      />

      {/* Spike tip accent dot */}
      <circle cx={s * 0.5} cy={s * 0.18} r={s * 0.05} fill={CYAN} />
    </svg>
  );
}

function NeuralPulseWordmark({ dark = true, size = 1 }: { dark?: boolean; size?: number }) {
  const color = dark ? "#f8fafc" : "#0f172a";
  const fs = Math.round(24 * size);
  return (
    <svg width={Math.round(200 * size)} height={Math.round(36 * size)} viewBox="0 0 200 36" fill="none" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id={`pw-${size}-${dark}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor={CYAN} />
          <stop offset="100%" stopColor={PURPLE} />
        </linearGradient>
      </defs>
      <text x="0" y={Math.round(28 * size)} fontFamily="Outfit, sans-serif" fontWeight="700" fontSize={fs} fill={`url(#pw-${size}-${dark})`} letterSpacing="-0.5">NeuralViral</text>
    </svg>
  );
}

function NeuralPulseLockup({ size = 1, dark = true }: { size?: number; dark?: boolean }) {
  const iconSize = Math.round(48 * size);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: Math.round(12 * size) }}>
      <NeuralPulseIcon size={iconSize} dark={dark} />
      <NeuralPulseWordmark dark={dark} size={size} />
    </div>
  );
}

/* ──────────────────────────────────────────────────────────────
   DIRECTION C: Lattice Mark
   Minimal hexagonal neural-net lattice. Single node highlighted cyan.
─────────────────────────────────────────────────────────────── */

function hexPoint(cx: number, cy: number, r: number, angle: number) {
  const rad = (angle - 90) * (Math.PI / 180);
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
}

function LatticeMark({ size = 48, dark = true }: { size?: number; dark?: boolean }) {
  const s = size;
  const cx = s / 2, cy = s / 2;
  const R = s * 0.38;
  const nodeR = s * 0.065;
  const smallR = s * 0.042;

  const outerNodes = Array.from({ length: 6 }, (_, i) => hexPoint(cx, cy, R, i * 60));
  const midNodes = Array.from({ length: 6 }, (_, i) => hexPoint(cx, cy, R * 0.55, i * 60 + 30));
  const lineColor = dark ? "#1e3a5f" : "#93c5fd";
  const dimNode = dark ? "#0f2640" : "#bfdbfe";

  return (
    <svg width={s} height={s} viewBox={`0 0 ${s} ${s}`} fill="none" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <radialGradient id={`lg-${s}-${dark}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={CYAN} stopOpacity={dark ? "0.25" : "0.1"} />
          <stop offset="100%" stopColor={PURPLE} stopOpacity="0" />
        </radialGradient>
      </defs>
      {dark && <circle cx={cx} cy={cy} r={s * 0.42} fill={`url(#lg-${s}-${dark})`} />}

      {/* Outer-to-center spokes */}
      {outerNodes.map(([x, y], i) => (
        <line key={`s-${i}`} x1={cx} y1={cy} x2={x} y2={y} stroke={lineColor} strokeWidth={s * 0.018} strokeLinecap="round" />
      ))}

      {/* Hex ring lines */}
      {outerNodes.map(([x, y], i) => {
        const [nx, ny] = outerNodes[(i + 1) % 6];
        return <line key={`r-${i}`} x1={x} y1={y} x2={nx} y2={ny} stroke={lineColor} strokeWidth={s * 0.018} strokeLinecap="round" />;
      })}

      {/* Mid ring to outer */}
      {midNodes.map(([x, y], i) => {
        const [o1x, o1y] = outerNodes[i];
        const [o2x, o2y] = outerNodes[(i + 1) % 6];
        return (
          <g key={`m-${i}`}>
            <line x1={x} y1={y} x2={o1x} y2={o1y} stroke={lineColor} strokeWidth={s * 0.012} />
            <line x1={x} y1={y} x2={o2x} y2={o2y} stroke={lineColor} strokeWidth={s * 0.012} />
            <line x1={x} y1={y} x2={cx} y2={cy} stroke={lineColor} strokeWidth={s * 0.012} />
          </g>
        );
      })}

      {/* Outer nodes */}
      {outerNodes.map(([x, y], i) => (
        <circle key={`on-${i}`} cx={x} cy={y} r={smallR} fill={dimNode} stroke={lineColor} strokeWidth={s * 0.018} />
      ))}

      {/* Mid nodes */}
      {midNodes.map(([x, y], i) => (
        <circle key={`mn-${i}`} cx={x} cy={y} r={smallR * 0.7} fill={dimNode} stroke={lineColor} strokeWidth={s * 0.012} />
      ))}

      {/* Center highlighted node */}
      <circle cx={cx} cy={cy} r={nodeR * 1.4} fill={CYAN} fillOpacity="0.2" />
      <circle cx={cx} cy={cy} r={nodeR} fill={dark ? "hsl(225,35%,8%)" : "#fff"} stroke={CYAN} strokeWidth={s * 0.04} />
      <circle cx={cx} cy={cy} r={nodeR * 0.45} fill={CYAN} />
    </svg>
  );
}

function LatticeWordmark({ dark = true, size = 1 }: { dark?: boolean; size?: number }) {
  const color = dark ? "#f8fafc" : "#0f172a";
  const fs = Math.round(24 * size);
  return (
    <svg width={Math.round(200 * size)} height={Math.round(36 * size)} viewBox="0 0 200 36" fill="none" xmlns="http://www.w3.org/2000/svg">
      <text x="0" y={Math.round(28 * size)} fontFamily="Outfit, sans-serif" fontWeight="700" fontSize={fs} fill={color} letterSpacing="-0.5">Neural</text>
      <text x={Math.round(86 * size)} y={Math.round(28 * size)} fontFamily="Outfit, sans-serif" fontWeight="700" fontSize={fs} fill={PURPLE} letterSpacing="-0.5">Viral</text>
    </svg>
  );
}

function LatticeLockup({ size = 1, dark = true }: { size?: number; dark?: boolean }) {
  const iconSize = Math.round(48 * size);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: Math.round(12 * size) }}>
      <LatticeMark size={iconSize} dark={dark} />
      <LatticeWordmark dark={dark} size={size} />
    </div>
  );
}

/* ──────────────────────────────────────────────────────────────
   SIZE SHOWCASE ROW
─────────────────────────────────────────────────────────────── */

function SizeRow({ renderIcon, dark }: { renderIcon: (size: number) => React.ReactNode; dark: boolean }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 24, flexWrap: "wrap" }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
        <div style={{ color: dark ? "#475569" : "#94a3b8", fontSize: 10, fontFamily: "Inter, sans-serif" }}>Large 96px</div>
        {renderIcon(96)}
      </div>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
        <div style={{ color: dark ? "#475569" : "#94a3b8", fontSize: 10, fontFamily: "Inter, sans-serif" }}>Medium 48px</div>
        {renderIcon(48)}
      </div>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
        <div style={{ color: dark ? "#475569" : "#94a3b8", fontSize: 10, fontFamily: "Inter, sans-serif" }}>Small 32px</div>
        {renderIcon(32)}
      </div>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
        <div style={{ color: dark ? "#475569" : "#94a3b8", fontSize: 10, fontFamily: "Inter, sans-serif" }}>Favicon 16px</div>
        {renderIcon(16)}
      </div>
    </div>
  );
}

/* ──────────────────────────────────────────────────────────────
   MAIN CANVAS BOARD
─────────────────────────────────────────────────────────────── */

export default function NeuralViralLogoDirections() {
  return (
    <div style={{
      background: "hsl(225,35%,4%)",
      minHeight: "100vh",
      padding: 48,
      fontFamily: "Inter, sans-serif",
    }}>
      <div style={{ maxWidth: 1200, margin: "0 auto" }}>

        {/* Header */}
        <div style={{ marginBottom: 48 }}>
          <div style={{ color: "#08b3e5", fontSize: 11, letterSpacing: "0.15em", textTransform: "uppercase", fontWeight: 600, marginBottom: 8 }}>
            NeuralViral · Brand Identity
          </div>
          <h1 style={{ color: "#f8fafc", fontSize: 32, fontWeight: 700, margin: 0, marginBottom: 8, fontFamily: "Outfit, sans-serif" }}>
            Logo Design — 3 Directions
          </h1>
          <p style={{ color: "#64748b", fontSize: 14, margin: 0 }}>
            Each direction shown with icon variant, wordmark, and lockup — on dark and light backgrounds at 4 sizes.
          </p>
        </div>

        {/* ── DIRECTION A ── */}
        <div style={{ marginBottom: 64 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 24 }}>
            <div style={{ width: 28, height: 28, borderRadius: "50%", background: CYAN, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 700, color: "#0f172a" }}>A</div>
            <div>
              <div style={{ color: "#f8fafc", fontSize: 18, fontWeight: 700, fontFamily: "Outfit, sans-serif" }}>Synapse Node</div>
              <div style={{ color: "#64748b", fontSize: 12 }}>Central neuron node — connections form an upward V. Cyan glow. Premium & scientific.</div>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
            {/* Dark BG */}
            <DarkBg>
              <div style={{ width: "100%" }}>
                <SectionLabel>Dark Background</SectionLabel>
                <div style={{ marginBottom: 24 }}>
                  <SectionLabel>Icon Variants</SectionLabel>
                  <SizeRow renderIcon={(s) => <SynapseNodeIcon size={s} dark />} dark />
                </div>
                <div style={{ marginBottom: 24 }}>
                  <SectionLabel>Wordmark</SectionLabel>
                  <SynapseNodeWordmark dark size={1} />
                </div>
                <div>
                  <SectionLabel>Lockup</SectionLabel>
                  <SynapseNodeLockup size={1} dark />
                </div>
              </div>
            </DarkBg>

            {/* Light BG */}
            <LightBg>
              <div style={{ width: "100%" }}>
                <SectionLabel>Light Background</SectionLabel>
                <div style={{ marginBottom: 24 }}>
                  <SectionLabel>Icon Variants</SectionLabel>
                  <SizeRow renderIcon={(s) => <SynapseNodeIcon size={s} dark={false} />} dark={false} />
                </div>
                <div style={{ marginBottom: 24 }}>
                  <SectionLabel>Wordmark</SectionLabel>
                  <SynapseNodeWordmark dark={false} size={1} />
                </div>
                <div>
                  <SectionLabel>Lockup</SectionLabel>
                  <SynapseNodeLockup size={1} dark={false} />
                </div>
              </div>
            </LightBg>
          </div>
        </div>

        {/* ── DIRECTION B ── */}
        <div style={{ marginBottom: 64 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 24 }}>
            <div style={{ width: 28, height: 28, borderRadius: "50%", background: PURPLE, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 700, color: "#fff" }}>B</div>
            <div>
              <div style={{ color: "#f8fafc", fontSize: 18, fontWeight: 700, fontFamily: "Outfit, sans-serif" }}>Neural Pulse</div>
              <div style={{ color: "#64748b", fontSize: 12 }}>EEG brainwave that peaks into a sharp viral spike. Cyan→Purple gradient. Energy + precision.</div>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
            <DarkBg>
              <div style={{ width: "100%" }}>
                <SectionLabel>Dark Background</SectionLabel>
                <div style={{ marginBottom: 24 }}>
                  <SectionLabel>Icon Variants</SectionLabel>
                  <SizeRow renderIcon={(s) => <NeuralPulseIcon size={s} dark />} dark />
                </div>
                <div style={{ marginBottom: 24 }}>
                  <SectionLabel>Wordmark</SectionLabel>
                  <NeuralPulseWordmark dark size={1} />
                </div>
                <div>
                  <SectionLabel>Lockup</SectionLabel>
                  <NeuralPulseLockup size={1} dark />
                </div>
              </div>
            </DarkBg>

            <LightBg>
              <div style={{ width: "100%" }}>
                <SectionLabel>Light Background</SectionLabel>
                <div style={{ marginBottom: 24 }}>
                  <SectionLabel>Icon Variants</SectionLabel>
                  <SizeRow renderIcon={(s) => <NeuralPulseIcon size={s} dark={false} />} dark={false} />
                </div>
                <div style={{ marginBottom: 24 }}>
                  <SectionLabel>Wordmark</SectionLabel>
                  <NeuralPulseWordmark dark={false} size={1} />
                </div>
                <div>
                  <SectionLabel>Lockup</SectionLabel>
                  <NeuralPulseLockup size={1} dark={false} />
                </div>
              </div>
            </LightBg>
          </div>
        </div>

        {/* ── DIRECTION C ── */}
        <div style={{ marginBottom: 64 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 24 }}>
            <div style={{ width: 28, height: 28, borderRadius: "50%", background: "linear-gradient(135deg, #08b3e5, #7c3aed)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 700, color: "#fff" }}>C</div>
            <div>
              <div style={{ color: "#f8fafc", fontSize: 18, fontWeight: 700, fontFamily: "Outfit, sans-serif" }}>Lattice Mark</div>
              <div style={{ color: "#64748b", fontSize: 12 }}>Minimal hexagonal neural-net lattice. Single cyan node. High memorability. Scales to favicon.</div>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
            <DarkBg>
              <div style={{ width: "100%" }}>
                <SectionLabel>Dark Background</SectionLabel>
                <div style={{ marginBottom: 24 }}>
                  <SectionLabel>Icon Variants</SectionLabel>
                  <SizeRow renderIcon={(s) => <LatticeMark size={s} dark />} dark />
                </div>
                <div style={{ marginBottom: 24 }}>
                  <SectionLabel>Wordmark</SectionLabel>
                  <LatticeWordmark dark size={1} />
                </div>
                <div>
                  <SectionLabel>Lockup</SectionLabel>
                  <LatticeLockup size={1} dark />
                </div>
              </div>
            </DarkBg>

            <LightBg>
              <div style={{ width: "100%" }}>
                <SectionLabel>Light Background</SectionLabel>
                <div style={{ marginBottom: 24 }}>
                  <SectionLabel>Icon Variants</SectionLabel>
                  <SizeRow renderIcon={(s) => <LatticeMark size={s} dark={false} />} dark={false} />
                </div>
                <div style={{ marginBottom: 24 }}>
                  <SectionLabel>Wordmark</SectionLabel>
                  <LatticeWordmark dark={false} size={1} />
                </div>
                <div>
                  <SectionLabel>Lockup</SectionLabel>
                  <LatticeLockup size={1} dark={false} />
                </div>
              </div>
            </LightBg>
          </div>
        </div>

        {/* SVG Source Code for Export */}
        <div style={{ borderTop: "1px solid #1e293b", paddingTop: 48, marginTop: 16 }}>
          <div style={{ color: "#08b3e5", fontSize: 11, letterSpacing: "0.15em", textTransform: "uppercase", fontWeight: 600, marginBottom: 16 }}>
            SVG Source — Direction A (Synapse Node Icon, 48px, Dark)
          </div>
          <pre style={{
            background: "hsl(225,35%,8%)",
            border: "1px solid #1e293b",
            borderRadius: 8,
            padding: 20,
            color: "#94a3b8",
            fontSize: 11,
            overflowX: "auto",
            lineHeight: 1.7,
            fontFamily: "monospace",
          }}>
{`<svg width="48" height="48" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <radialGradient id="ng" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#08b3e5" stop-opacity="0.35"/>
      <stop offset="100%" stop-color="#08b3e5" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="nline" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#08b3e5"/>
      <stop offset="100%" stop-color="#7c3aed"/>
    </linearGradient>
  </defs>
  <circle cx="24" cy="24" r="19" fill="url(#ng)"/>
  <!-- dendrite lines -->
  <line x1="24" y1="24" x2="9" y2="11"  stroke="#1e4a6e" stroke-width="0.67" stroke-linecap="round"/>
  <line x1="24" y1="24" x2="39" y2="11" stroke="#1e4a6e" stroke-width="0.67" stroke-linecap="round"/>
  <line x1="24" y1="24" x2="4"  y2="30" stroke="#1e4a6e" stroke-width="0.67" stroke-linecap="round"/>
  <line x1="24" y1="24" x2="44" y2="30" stroke="#1e4a6e" stroke-width="0.67" stroke-linecap="round"/>
  <line x1="24" y1="24" x2="18" y2="42" stroke="#1e4a6e" stroke-width="0.67" stroke-linecap="round"/>
  <line x1="24" y1="24" x2="30" y2="42" stroke="#1e4a6e" stroke-width="0.67" stroke-linecap="round"/>
  <!-- secondary nodes -->
  <circle cx="9"  cy="11" r="2.3" fill="hsl(225,35%,10%)" stroke="#1e4a6e" stroke-width="1.2"/>
  <circle cx="39" cy="11" r="2.3" fill="hsl(225,35%,10%)" stroke="#1e4a6e" stroke-width="1.2"/>
  <circle cx="4"  cy="30" r="2.3" fill="hsl(225,35%,10%)" stroke="#1e4a6e" stroke-width="1.2"/>
  <circle cx="44" cy="30" r="2.3" fill="hsl(225,35%,10%)" stroke="#1e4a6e" stroke-width="1.2"/>
  <circle cx="18" cy="42" r="2.3" fill="hsl(225,35%,10%)" stroke="#1e4a6e" stroke-width="1.2"/>
  <circle cx="30" cy="42" r="2.3" fill="hsl(225,35%,10%)" stroke="#1e4a6e" stroke-width="1.2"/>
  <!-- V arms (viral spike) -->
  <line x1="24" y1="24" x2="10" y2="7" stroke="#08b3e5" stroke-width="1.44" stroke-linecap="round"/>
  <line x1="24" y1="24" x2="38" y2="7" stroke="url(#nline)" stroke-width="1.44" stroke-linecap="round"/>
  <!-- center node -->
  <circle cx="24" cy="24" r="5.3"  fill="hsl(225,35%,8%)" stroke="#08b3e5" stroke-width="1.9"/>
  <circle cx="24" cy="24" r="2.65" fill="#08b3e5"/>
</svg>`}
          </pre>
        </div>
      </div>
    </div>
  );
}
