import React from "react";
import { useCurrentFrame, interpolate, Easing } from "remotion";

type Particle = { x: number; y: number; vx: number; vy: number; size: number; hue: number };

function seededRandom(seed: number): number {
  const x = Math.sin(seed + 1) * 10000;
  return x - Math.floor(x);
}

function generateParticles(count: number): Particle[] {
  return Array.from({ length: count }).map((_, i) => ({
    x: seededRandom(i * 7 + 1) * 1920,
    y: seededRandom(i * 7 + 2) * 1080,
    vx: (seededRandom(i * 7 + 3) - 0.5) * 4,
    vy: (seededRandom(i * 7 + 4) - 0.5) * 4,
    size: seededRandom(i * 7 + 5) * 4 + 2,
    hue: seededRandom(i * 7 + 6) * 60 + 180, // cyan to violet range
  }));
}

const PARTICLES = generateParticles(80);

function ParticleField({ frame }: { frame: number }) {
  return (
    <>
      {PARTICLES.map((p, i) => {
        const swarmStartFrame = 300;
        const swarmEndFrame = 480;
        const disperseFrame = 580;

        let x: number;
        let y: number;
        let opacity: number;

        if (frame < swarmStartFrame) {
          const t = frame / swarmStartFrame;
          x = p.x + p.vx * frame * 0.3;
          y = p.y + p.vy * frame * 0.3;
          x = ((x % 1920) + 1920) % 1920;
          y = ((y % 1080) + 1080) % 1080;
          opacity = interpolate(frame, [0, 30], [0, 0.6], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
        } else if (frame < swarmEndFrame) {
          const t = (frame - swarmStartFrame) / (swarmEndFrame - swarmStartFrame);
          const eased = Easing.inOut(Easing.ease)(t);
          x = p.x + p.vx * swarmStartFrame * 0.3 + (960 - (p.x + p.vx * swarmStartFrame * 0.3)) * eased;
          y = p.y + p.vy * swarmStartFrame * 0.3 + (540 - (p.y + p.vy * swarmStartFrame * 0.3)) * eased;
          x = ((x % 1920) + 1920) % 1920;
          y = ((y % 1080) + 1080) % 1080;
          opacity = 0.7;
        } else if (frame < disperseFrame) {
          x = 960 + (seededRandom(i * 3 + 99) - 0.5) * 200;
          y = 540 + (seededRandom(i * 3 + 100) - 0.5) * 200;
          opacity = interpolate(frame, [swarmEndFrame, disperseFrame], [0.7, 0.2], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          });
        } else {
          const tAfter = frame - disperseFrame;
          x = 960 + (seededRandom(i * 3 + 99) - 0.5) * 200 + p.vx * tAfter * 0.8;
          y = 540 + (seededRandom(i * 3 + 100) - 0.5) * 200 + p.vy * tAfter * 0.8;
          x = ((x % 1920) + 1920) % 1920;
          y = ((y % 1080) + 1080) % 1080;
          opacity = interpolate(frame, [disperseFrame, disperseFrame + 60], [0.2, 0.5], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          });
        }

        const pulsePhase = (frame + i * 7) % 40;
        const scale = interpolate(pulsePhase, [0, 20, 40], [1, 1.5, 1], { extrapolateRight: "clamp" });

        return (
          <circle
            key={i}
            cx={x}
            cy={y}
            r={p.size * scale}
            fill={`hsl(${p.hue}, 80%, 60%)`}
            opacity={opacity}
          />
        );
      })}
    </>
  );
}

function ConnectionLines({ frame }: { frame: number }) {
  const opacity = interpolate(frame, [60, 120, 280, 320], [0, 0.3, 0.3, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  if (opacity <= 0) return null;

  const connections = [
    [0, 5], [5, 12], [12, 20], [20, 35], [35, 50], [50, 60], [60, 70], [70, 0],
    [3, 15], [15, 30], [30, 45], [45, 65], [65, 75], [75, 3],
    [8, 22], [22, 40], [40, 55], [55, 68], [68, 8],
  ];

  return (
    <>
      {connections.map(([a, b], i) => {
        const pa = PARTICLES[a];
        const pb = PARTICLES[b];
        const lineOpacity = opacity * seededRandom(i * 13 + 7) * 0.7;
        return (
          <line
            key={i}
            x1={pa.x}
            y1={pa.y}
            x2={pb.x}
            y2={pb.y}
            stroke={`hsl(${(pa.hue + pb.hue) / 2}, 70%, 60%)`}
            strokeWidth="1"
            opacity={lineOpacity}
          />
        );
      })}
    </>
  );
}

export const SwarmIntelligence: React.FC = () => {
  const frame = useCurrentFrame();

  const titleOpacity = interpolate(frame, [15, 50, 180, 240], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const titleScale = interpolate(frame, [15, 50], [0.8, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.back(1.5)),
  });

  const personasOpacity = interpolate(frame, [120, 175, 295, 340], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const swarmLabelOpacity = interpolate(frame, [360, 420, 540, 580], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const consensusRingScale = interpolate(frame, [400, 480], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.back(1.2)),
  });
  const consensusOpacity = interpolate(frame, [400, 440, 540, 600], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const taglineOpacity = interpolate(frame, [620, 680, 860, 900], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const taglineY = interpolate(frame, [620, 680], [30, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.ease),
  });

  const bgHue = interpolate(frame, [0, 450, 900], [260, 200, 260], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        background: `hsl(${bgHue}, 40%, 4%)`,
        overflow: "hidden",
        position: "relative",
        fontFamily: "system-ui, -apple-system, sans-serif",
        color: "white",
      }}
    >
      <svg
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
        viewBox="0 0 1920 1080"
        preserveAspectRatio="xMidYMid slice"
      >
        <defs>
          <radialGradient id="swarmGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={`hsl(${bgHue + 20}, 60%, 20%)`} stopOpacity="0.4" />
            <stop offset="100%" stopColor={`hsl(${bgHue}, 40%, 4%)`} stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect x="0" y="0" width="1920" height="1080" fill="url(#swarmGlow)" />

        <ConnectionLines frame={frame} />
        <ParticleField frame={frame} />

        {/* Consensus ring */}
        <g opacity={consensusOpacity} transform={`translate(960, 540) scale(${consensusRingScale}) translate(-960, -540)`}>
          <circle cx="960" cy="540" r="180" fill="none" stroke="#22d3ee" strokeWidth="3" opacity="0.8" />
          <circle cx="960" cy="540" r="220" fill="none" stroke="#8b5cf6" strokeWidth="2" opacity="0.5" />
          <circle cx="960" cy="540" r="260" fill="none" stroke="#22d3ee" strokeWidth="1" opacity="0.3" />
        </g>

        {/* Swarm converge label */}
        <g opacity={swarmLabelOpacity}>
          <text
            x="960"
            y="560"
            textAnchor="middle"
            fill="white"
            fontSize="64"
            fontWeight="900"
            fontFamily="system-ui"
          >
            Consensus
          </text>
          <text
            x="960"
            y="620"
            textAnchor="middle"
            fill="#22d3ee"
            fontSize="28"
            letterSpacing="6"
          >
            500+ PERSONAS ALIGNED
          </text>
        </g>
      </svg>

      {/* Title */}
      <div
        style={{
          position: "absolute",
          top: "13%",
          left: 0,
          right: 0,
          textAlign: "center",
          opacity: titleOpacity,
          transform: `scale(${titleScale})`,
        }}
      >
        <div
          style={{
            fontSize: 88,
            fontWeight: 900,
            letterSpacing: "-3px",
            background: "linear-gradient(135deg, #22d3ee, #8b5cf6)",
            WebkitBackgroundClip: "text",
            WebkitTextFillColor: "transparent",
          }}
        >
          500+ AI Personas
        </div>
        <div style={{ fontSize: 32, color: "#67e8f9", marginTop: 8, letterSpacing: "2px", fontWeight: 300 }}>
          Simulating the internet.
        </div>
      </div>

      {/* Personas grid */}
      <div
        style={{
          position: "absolute",
          top: "28%",
          left: "20%",
          right: "20%",
          opacity: personasOpacity,
        }}
      >
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 24 }}>
          {[
            { label: "Tech Bros", pct: 78, color: "#22d3ee" },
            { label: "Gen Z", pct: 91, color: "#8b5cf6" },
            { label: "Moms", pct: 64, color: "#22d3ee" },
            { label: "Gamers", pct: 85, color: "#8b5cf6" },
          ].map(({ label, pct, color }) => {
            const w = interpolate(frame, [150, 280], [0, pct], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
              easing: Easing.out(Easing.ease),
            });
            return (
              <div
                key={label}
                style={{
                  background: "rgba(255,255,255,0.08)",
                  border: "1px solid rgba(255,255,255,0.15)",
                  borderRadius: 16,
                  padding: "24px 28px",
                }}
              >
                <div style={{ fontSize: 28, fontWeight: 700, color, marginBottom: 12 }}>{label}</div>
                <div style={{ height: 8, background: "rgba(255,255,255,0.1)", borderRadius: 4, overflow: "hidden" }}>
                  <div style={{ width: `${w}%`, height: "100%", background: color, borderRadius: 4 }} />
                </div>
                <div style={{ fontSize: 18, color: "rgba(255,255,255,0.6)", marginTop: 8 }}>{Math.round(w)}% engagement</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Tagline */}
      <div
        style={{
          position: "absolute",
          bottom: "12%",
          left: 0,
          right: 0,
          textAlign: "center",
          opacity: taglineOpacity,
          transform: `translateY(${taglineY}px)`,
        }}
      >
        <div style={{ fontSize: 64, fontWeight: 900, color: "white", letterSpacing: "-2px" }}>
          They all clicked.
        </div>
        <div style={{ fontSize: 32, color: "#22d3ee", marginTop: 12 }}>Will your audience?</div>
        <div style={{ fontSize: 22, color: "rgba(255,255,255,0.5)", marginTop: 16, letterSpacing: "6px" }}>
          NEURALVIRAL.AI — SWARM INTELLIGENCE
        </div>
      </div>
    </div>
  );
};
