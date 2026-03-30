import React from "react";
import { useCurrentFrame, interpolate, Easing } from "remotion";

function NeuralGrid({ frame }: { frame: number }) {
  const opacity = interpolate(frame, [0, 30], [0, 0.15], { extrapolateRight: "clamp" });
  return (
    <svg
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity }}
      viewBox="0 0 1920 1080"
      preserveAspectRatio="xMidYMid slice"
    >
      {Array.from({ length: 20 }).map((_, i) => (
        <line
          key={`h${i}`}
          x1="0"
          y1={i * 54}
          x2="1920"
          y2={i * 54}
          stroke="#6366f1"
          strokeWidth="0.5"
        />
      ))}
      {Array.from({ length: 36 }).map((_, i) => (
        <line
          key={`v${i}`}
          x1={i * 53}
          y1="0"
          x2={i * 53}
          y2="1080"
          stroke="#6366f1"
          strokeWidth="0.5"
        />
      ))}
    </svg>
  );
}

function PulseRing({ frame, delay, radius, color }: { frame: number; delay: number; radius: number; color: string }) {
  const localFrame = Math.max(0, frame - delay);
  const scale = interpolate(localFrame, [0, 90], [0.2, 1.8], {
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.exp),
  });
  const opacity = interpolate(localFrame, [0, 20, 90], [0, 0.7, 0], {
    extrapolateRight: "clamp",
  });

  return (
    <circle
      cx="960"
      cy="540"
      r={radius}
      fill="none"
      stroke={color}
      strokeWidth="2"
      style={{ transform: `scale(${scale})`, transformOrigin: "960px 540px", opacity }}
    />
  );
}

function BrainNodes({ frame }: { frame: number }) {
  const nodes = [
    { x: 780, y: 400, delay: 10 },
    { x: 960, y: 320, delay: 20 },
    { x: 1140, y: 400, delay: 30 },
    { x: 1080, y: 580, delay: 15 },
    { x: 840, y: 580, delay: 25 },
    { x: 960, y: 680, delay: 5 },
    { x: 700, y: 520, delay: 35 },
    { x: 1220, y: 520, delay: 40 },
  ];

  return (
    <>
      {nodes.map((node, i) => {
        const appear = interpolate(frame, [node.delay, node.delay + 20], [0, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        });
        const pulse = interpolate(
          (frame + i * 15) % 60,
          [0, 30, 60],
          [1, 1.4, 1],
          { extrapolateRight: "clamp" }
        );
        return (
          <g key={i} opacity={appear}>
            <circle cx={node.x} cy={node.y} r={6} fill="#4f46e5" opacity={0.8} transform={`scale(${pulse}) translate(${node.x * (1 - pulse)}, ${node.y * (1 - pulse)})`} />
            <circle cx={node.x} cy={node.y} r={12} fill="none" stroke="#6366f1" strokeWidth="1" opacity={0.3} />
          </g>
        );
      })}
      {/* Connections */}
      {[
        [0, 1], [1, 2], [2, 3], [3, 4], [4, 0], [1, 3], [0, 4], [2, 4], [5, 3], [5, 4], [6, 0], [7, 2],
      ].map(([a, b], i) => {
        const appear = interpolate(frame, [40 + i * 5, 60 + i * 5], [0, 0.4], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        });
        return (
          <line
            key={i}
            x1={nodes[a].x}
            y1={nodes[a].y}
            x2={nodes[b].x}
            y2={nodes[b].y}
            stroke="#6366f1"
            strokeWidth="1"
            opacity={appear}
          />
        );
      })}
    </>
  );
}

function ScanLine({ frame }: { frame: number }) {
  const startFrame = 60;
  const endFrame = 210;
  const y = interpolate(frame, [startFrame, endFrame], [-20, 1100], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.inOut(Easing.ease),
  });
  const opacity = interpolate(frame, [startFrame, startFrame + 10, endFrame - 10, endFrame], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <g opacity={opacity}>
      <line x1="0" y1={y} x2="1920" y2={y} stroke="#818cf8" strokeWidth="2" />
      <rect x="0" y={y - 20} width="1920" height="20" fill="url(#scanGlow)" />
    </g>
  );
}

export const CorticalPulse: React.FC = () => {
  const frame = useCurrentFrame();

  const bgIntensity = interpolate(frame, [0, 150, 300, 450, 600, 750, 900], [0, 0.15, 0.1, 0.2, 0.12, 0.18, 0.08], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.inOut(Easing.ease),
  });

  const titleOpacity = interpolate(frame, [20, 60, 700, 780], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const titleY = interpolate(frame, [20, 60], [40, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.back(1.5)),
  });

  const scoreOpacity = interpolate(frame, [250, 310, 620, 700], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const scoreValue = Math.floor(
    interpolate(frame, [310, 450], [0, 87], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.out(Easing.exp),
    })
  );

  const taglineOpacity = interpolate(frame, [720, 780, 870, 900], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        background: "#020617",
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
          <radialGradient id="bgGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#312e81" stopOpacity={bgIntensity * 2} />
            <stop offset="100%" stopColor="#020617" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="scanGlow" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#818cf8" stopOpacity="0.3" />
            <stop offset="100%" stopColor="#818cf8" stopOpacity="0" />
          </linearGradient>
        </defs>

        <rect x="0" y="0" width="1920" height="1080" fill="url(#bgGlow)" />

        <NeuralGrid frame={frame} />

        <g>
          {[0, 60, 120, 180, 240].map((delay) => (
            <PulseRing key={delay} frame={frame} delay={delay} radius={200} color="#4338ca" />
          ))}
          {[30, 90, 150, 210].map((delay) => (
            <PulseRing key={delay} frame={frame} delay={delay} radius={300} color="#3730a3" />
          ))}
        </g>

        <BrainNodes frame={frame} />
        <ScanLine frame={frame} />

        {/* Score display */}
        <g opacity={scoreOpacity}>
          <text
            x="960"
            y="480"
            textAnchor="middle"
            fill="#e0e7ff"
            fontSize="220"
            fontWeight="900"
            fontFamily="system-ui, -apple-system, sans-serif"
            opacity="0.9"
          >
            {scoreValue}%
          </text>
          <text
            x="960"
            y="590"
            textAnchor="middle"
            fill="#818cf8"
            fontSize="48"
            fontWeight="400"
            letterSpacing="8"
          >
            VIRALITY PROBABILITY
          </text>
        </g>
      </svg>

      {/* Title overlay */}
      <div
        style={{
          position: "absolute",
          top: "12%",
          left: 0,
          right: 0,
          textAlign: "center",
          opacity: titleOpacity,
          transform: `translateY(${titleY}px)`,
        }}
      >
        <div
          style={{
            fontSize: 72,
            fontWeight: 900,
            letterSpacing: "-2px",
            background: "linear-gradient(135deg, #e0e7ff, #818cf8)",
            WebkitBackgroundClip: "text",
            WebkitTextFillColor: "transparent",
          }}
        >
          NeuralViral
        </div>
        <div style={{ fontSize: 28, color: "#a5b4fc", marginTop: 8, letterSpacing: "4px", fontWeight: 300 }}>
          CORTICAL PULSE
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
        }}
      >
        <div style={{ fontSize: 56, fontWeight: 800, color: "white", letterSpacing: "-1px" }}>
          Know before you post.
        </div>
        <div style={{ fontSize: 24, color: "#818cf8", marginTop: 12, letterSpacing: "6px" }}>
          NEURALVIRAL.AI
        </div>
      </div>
    </div>
  );
};
