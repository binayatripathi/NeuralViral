import React from "react";

const CYAN = "#08b3e5";
const PURPLE = "#7c3aed";
const BG = "hsl(225,35%,6%)";
const BG_DARK = "hsl(225,35%,4%)";

/* ── Synapse Node Icon (winner: best favicon scalability + memorability) ── */
function SynapseNodeIcon({ size = 48, dark = true }: { size?: number; dark?: boolean }) {
  const s = size;
  const cx = s / 2, cy = s / 2;
  const r = s * 0.11;
  const glow = dark;
  const lineColor = dark ? "#1e4a6e" : "#93c5fd";

  return (
    <svg width={s} height={s} viewBox={`0 0 ${s} ${s}`} fill="none" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <radialGradient id={`bng-${s}-${dark}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={CYAN} stopOpacity={glow ? "0.35" : "0.15"} />
          <stop offset="100%" stopColor={CYAN} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`bnline-${s}-${dark}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={CYAN} />
          <stop offset="100%" stopColor={PURPLE} />
        </linearGradient>
      </defs>

      {glow && <circle cx={cx} cy={cy} r={s * 0.4} fill={`url(#bng-${s}-${dark})`} />}

      {[
        [0.18, 0.22], [0.82, 0.22],
        [0.08, 0.62], [0.92, 0.62],
        [0.38, 0.88], [0.62, 0.88],
      ].map(([nx, ny], i) => {
        const x2 = nx * s, y2 = ny * s;
        return (
          <g key={i}>
            <line x1={cx} y1={cy} x2={x2} y2={y2} stroke={lineColor} strokeWidth={s * 0.014} strokeLinecap="round" />
            <circle cx={x2} cy={y2} r={s * 0.048} fill={dark ? "hsl(225,35%,10%)" : "#e2e8f0"} stroke={lineColor} strokeWidth={s * 0.025} />
          </g>
        );
      })}

      <line x1={cx} y1={cy} x2={cx - s * 0.3} y2={cy - s * 0.35} stroke={CYAN} strokeWidth={s * 0.03} strokeLinecap="round" />
      <line x1={cx} y1={cy} x2={cx + s * 0.3} y2={cy - s * 0.35} stroke={`url(#bnline-${s}-${dark})`} strokeWidth={s * 0.03} strokeLinecap="round" />

      <circle cx={cx} cy={cy} r={r} fill={dark ? "hsl(225,35%,8%)" : "#fff"} stroke={CYAN} strokeWidth={s * 0.04} />
      <circle cx={cx} cy={cy} r={r * 0.5} fill={CYAN} />
    </svg>
  );
}

/* ── App Header Mock ── */
function AppHeaderMock() {
  return (
    <div style={{
      background: "rgba(10,14,28,0.6)",
      backdropFilter: "blur(20px)",
      borderBottom: "1px solid rgba(255,255,255,0.06)",
      padding: "0 32px",
      height: 64,
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      borderRadius: "12px 12px 0 0",
      fontFamily: "Inter, sans-serif",
    }}>
      {/* Logo lockup */}
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <SynapseNodeIcon size={32} dark />
        <span style={{ fontFamily: "Outfit, sans-serif", fontWeight: 700, fontSize: 18, color: "#f8fafc", letterSpacing: "-0.3px" }}>
          Neural<span style={{ color: CYAN }}>Viral</span>
        </span>
      </div>

      {/* Nav items */}
      <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
        {["Dashboard", "Simulate", "Settings"].map((item, i) => (
          <div key={item} style={{
            padding: "6px 14px",
            borderRadius: 8,
            fontSize: 13,
            fontWeight: 500,
            color: i === 0 ? "#fff" : "#64748b",
            background: i === 0 ? "rgba(255,255,255,0.08)" : "transparent",
            cursor: "default",
          }}>
            {item}
          </div>
        ))}
      </div>

      {/* User area */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, borderLeft: "1px solid rgba(255,255,255,0.08)", paddingLeft: 20 }}>
        <div style={{ width: 30, height: 30, borderRadius: "50%", background: "linear-gradient(135deg, #08b3e5, #7c3aed)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 700, color: "#fff" }}>J</div>
        <span style={{ fontSize: 13, color: "#94a3b8", fontWeight: 500 }}>Jane Doe</span>
      </div>
    </div>
  );
}

/* ── App Hero Mock (below header) ── */
function AppHeroMock() {
  return (
    <div style={{
      background: BG,
      borderRadius: "0 0 12px 12px",
      padding: "32px 32px 24px",
      borderTop: "none",
      border: "1px solid rgba(255,255,255,0.06)",
      borderTop: "none" as any,
    }}>
      <div style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
        padding: "4px 12px",
        borderRadius: 999,
        background: "rgba(255,255,255,0.04)",
        border: "1px solid rgba(255,255,255,0.08)",
        marginBottom: 16,
      }}>
        <div style={{ width: 6, height: 6, borderRadius: "50%", background: CYAN }} />
        <span style={{ fontSize: 11, color: CYAN, fontWeight: 600, fontFamily: "Inter, sans-serif", letterSpacing: "0.05em" }}>Powered by Meta FAIR TRIBE v2</span>
      </div>
      <h2 style={{
        color: "#f8fafc",
        fontFamily: "Outfit, sans-serif",
        fontWeight: 800,
        fontSize: 28,
        margin: "0 0 8px 0",
        letterSpacing: "-0.5px",
      }}>
        Predict viral potential<br />
        <span style={{ background: `linear-gradient(90deg, ${CYAN}, ${PURPLE})`, WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent" }}>
          before you publish.
        </span>
      </h2>
      <p style={{ color: "#64748b", fontSize: 13, margin: 0, fontFamily: "Inter, sans-serif" }}>
        Upload content · AI encodes neural patterns · Get your virality score.
      </p>
    </div>
  );
}

/* ── Social Post Mock (1080×1080 ratio, scaled) ── */
function SocialPostMock() {
  const W = 320;
  return (
    <div style={{
      width: W,
      height: W,
      background: `radial-gradient(ellipse at 30% 20%, rgba(8,179,229,0.18), transparent 60%), radial-gradient(ellipse at 70% 80%, rgba(124,58,237,0.18), transparent 60%), ${BG}`,
      borderRadius: 16,
      border: "1px solid rgba(255,255,255,0.08)",
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
      gap: 16,
      position: "relative",
      overflow: "hidden",
      fontFamily: "Inter, sans-serif",
    }}>
      {/* Grid overlay */}
      <div style={{
        position: "absolute",
        inset: 0,
        backgroundImage: "linear-gradient(to right, rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.03) 1px, transparent 1px)",
        backgroundSize: "32px 32px",
      }} />

      <SynapseNodeIcon size={88} dark />

      <div style={{ textAlign: "center", position: "relative" }}>
        <div style={{ fontFamily: "Outfit, sans-serif", fontWeight: 800, fontSize: 28, color: "#f8fafc", letterSpacing: "-0.5px", lineHeight: 1.1 }}>
          Neural<span style={{ color: CYAN }}>Viral</span>
        </div>
        <div style={{ fontSize: 12, color: "#64748b", marginTop: 6, letterSpacing: "0.06em", textTransform: "uppercase" }}>
          AI-Powered Virality Prediction
        </div>
      </div>

      <div style={{
        marginTop: 8,
        padding: "8px 20px",
        borderRadius: 999,
        background: `linear-gradient(135deg, ${CYAN}, ${PURPLE})`,
        fontSize: 12,
        fontWeight: 700,
        color: "#fff",
        letterSpacing: "0.04em",
        position: "relative",
      }}>
        neuralviral.ai
      </div>

      {/* Corner accent */}
      <div style={{
        position: "absolute",
        bottom: -30,
        right: -30,
        width: 100,
        height: 100,
        borderRadius: "50%",
        background: `radial-gradient(circle, rgba(8,179,229,0.3), transparent)`,
      }} />
    </div>
  );
}

/* ── Favicon Grid Mock ── */
function FaviconMock() {
  const sizes = [64, 32, 16];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24, fontFamily: "Inter, sans-serif" }}>
      {sizes.map((s) => (
        <div key={s} style={{ display: "flex", alignItems: "center", gap: 16 }}>
          {/* Dark bg swatch */}
          <div style={{
            width: s + 16,
            height: s + 16,
            background: BG,
            borderRadius: s > 32 ? 8 : 4,
            border: "1px solid rgba(255,255,255,0.1)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}>
            <SynapseNodeIcon size={s} dark />
          </div>
          {/* White bg swatch */}
          <div style={{
            width: s + 16,
            height: s + 16,
            background: "#fff",
            borderRadius: s > 32 ? 8 : 4,
            border: "1px solid #e2e8f0",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}>
            <SynapseNodeIcon size={s} dark={false} />
          </div>
          <span style={{ color: "#64748b", fontSize: 11 }}>{s}×{s}px</span>
        </div>
      ))}
    </div>
  );
}

/* ── Rationale Card ── */
function RationaleCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{
      background: "rgba(8,179,229,0.06)",
      border: "1px solid rgba(8,179,229,0.2)",
      borderRadius: 10,
      padding: "14px 18px",
      fontFamily: "Inter, sans-serif",
    }}>
      <div style={{ color: CYAN, fontSize: 11, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 6 }}>{title}</div>
      <div style={{ color: "#94a3b8", fontSize: 13, lineHeight: 1.6 }}>{children}</div>
    </div>
  );
}

export default function NeuralViralBrandContext() {
  return (
    <div style={{
      background: BG_DARK,
      minHeight: "100vh",
      padding: 48,
      fontFamily: "Inter, sans-serif",
    }}>
      <div style={{ maxWidth: 1200, margin: "0 auto" }}>

        {/* Header */}
        <div style={{ marginBottom: 48 }}>
          <div style={{ color: CYAN, fontSize: 11, letterSpacing: "0.15em", textTransform: "uppercase", fontWeight: 600, marginBottom: 8 }}>
            NeuralViral · Brand in Context
          </div>
          <h1 style={{ color: "#f8fafc", fontSize: 32, fontWeight: 700, margin: 0, marginBottom: 8, fontFamily: "Outfit, sans-serif" }}>
            Winner: Direction A — Synapse Node
          </h1>
          <p style={{ color: "#64748b", fontSize: 14, margin: 0 }}>
            Applied to app header, social post (1080×1080), and favicon grid.
          </p>
        </div>

        {/* Rationale */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12, marginBottom: 48 }}>
          <RationaleCard title="Memorability">
            Distinct node+dendrite silhouette reads as a unique mark at a glance — unlike generic brain icons or waveform icons used by competitors.
          </RationaleCard>
          <RationaleCard title="Favicon scalability">
            At 16px, the central glow node + two V-arms remain identifiable. The icon passes the "blur test" for brand recognition.
          </RationaleCard>
          <RationaleCard title="Premium dark-mode fit">
            Radial cyan glow on midnight background creates a premium, HUD-like feel that matches the existing glassmorphism UI precisely.
          </RationaleCard>
        </div>

        {/* App header in context */}
        <div style={{ marginBottom: 48 }}>
          <div style={{ color: "#64748b", fontSize: 11, letterSpacing: "0.15em", textTransform: "uppercase", fontWeight: 600, marginBottom: 16 }}>
            01 · App Header
          </div>
          <div style={{ maxWidth: 860 }}>
            <AppHeaderMock />
            <AppHeroMock />
          </div>
        </div>

        {/* Social + Favicon side-by-side */}
        <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: 48, alignItems: "start" }}>
          <div>
            <div style={{ color: "#64748b", fontSize: 11, letterSpacing: "0.15em", textTransform: "uppercase", fontWeight: 600, marginBottom: 16 }}>
              02 · Social Post (1080×1080)
            </div>
            <SocialPostMock />
          </div>

          <div>
            <div style={{ color: "#64748b", fontSize: 11, letterSpacing: "0.15em", textTransform: "uppercase", fontWeight: 600, marginBottom: 16 }}>
              03 · Favicon Grid
            </div>
            <FaviconMock />
          </div>
        </div>

        {/* SVG Favicon source */}
        <div style={{ borderTop: "1px solid #1e293b", paddingTop: 40, marginTop: 48 }}>
          <div style={{ color: CYAN, fontSize: 11, letterSpacing: "0.15em", textTransform: "uppercase", fontWeight: 600, marginBottom: 16 }}>
            SVG Favicon Source (32×32)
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
{`<svg width="32" height="32" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <radialGradient id="g" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#08b3e5" stop-opacity="0.35"/>
      <stop offset="100%" stop-color="#08b3e5" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="v" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#08b3e5"/>
      <stop offset="100%" stop-color="#7c3aed"/>
    </linearGradient>
  </defs>
  <circle cx="16" cy="16" r="13" fill="url(#g)"/>
  <line x1="16" y1="16" x2="6"  y2="7"  stroke="#1e4a6e" stroke-width="0.7" stroke-linecap="round"/>
  <line x1="16" y1="16" x2="26" y2="7"  stroke="#1e4a6e" stroke-width="0.7" stroke-linecap="round"/>
  <line x1="16" y1="16" x2="3"  y2="20" stroke="#1e4a6e" stroke-width="0.7" stroke-linecap="round"/>
  <line x1="16" y1="16" x2="29" y2="20" stroke="#1e4a6e" stroke-width="0.7" stroke-linecap="round"/>
  <line x1="16" y1="16" x2="12" y2="28" stroke="#1e4a6e" stroke-width="0.7" stroke-linecap="round"/>
  <line x1="16" y1="16" x2="20" y2="28" stroke="#1e4a6e" stroke-width="0.7" stroke-linecap="round"/>
  <circle cx="6"  cy="7"  r="1.5" fill="hsl(225,35%,10%)" stroke="#1e4a6e" stroke-width="0.8"/>
  <circle cx="26" cy="7"  r="1.5" fill="hsl(225,35%,10%)" stroke="#1e4a6e" stroke-width="0.8"/>
  <circle cx="3"  cy="20" r="1.5" fill="hsl(225,35%,10%)" stroke="#1e4a6e" stroke-width="0.8"/>
  <circle cx="29" cy="20" r="1.5" fill="hsl(225,35%,10%)" stroke="#1e4a6e" stroke-width="0.8"/>
  <circle cx="12" cy="28" r="1.5" fill="hsl(225,35%,10%)" stroke="#1e4a6e" stroke-width="0.8"/>
  <circle cx="20" cy="28" r="1.5" fill="hsl(225,35%,10%)" stroke="#1e4a6e" stroke-width="0.8"/>
  <line x1="16" y1="16" x2="7"  y2="5" stroke="#08b3e5" stroke-width="1.4" stroke-linecap="round"/>
  <line x1="16" y1="16" x2="25" y2="5" stroke="url(#v)"  stroke-width="1.4" stroke-linecap="round"/>
  <circle cx="16" cy="16" r="3.5" fill="hsl(225,35%,8%)" stroke="#08b3e5" stroke-width="1.6"/>
  <circle cx="16" cy="16" r="1.7" fill="#08b3e5"/>
</svg>`}
          </pre>
        </div>
      </div>
    </div>
  );
}
