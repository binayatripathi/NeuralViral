import { useEffect, useState, useRef } from "react";

const STAGES = [
  { id: "tribe", label: "TRIBE v2", color: "#00e5ff" },
  { id: "mirofish", label: "MiroFish", color: "#a855f7" },
  { id: "autoresearch", label: "AutoResearch", color: "#22c55e" },
];

const DATA_CARDS = [
  [
    { label: "Visual Cortex", value: "91", unit: "pts" },
    { label: "Amygdala", value: "87", unit: "pts" },
    { label: "Cognitive Load", value: "0.38", unit: "" },
    { label: "Hook Strength", value: "HIGH", unit: "" },
  ],
  [
    { label: "Share Prob", value: "68%", unit: "" },
    { label: "Gen-Z Reach", value: "2.1M", unit: "" },
    { label: "Viral Coeff", value: "1.92", unit: "" },
    { label: "Network Nodes", value: "847k", unit: "" },
  ],
  [
    { label: "Retention 5s", value: "84%", unit: "" },
    { label: "Opt Score", value: "88", unit: "pts" },
    { label: "Pattern Score", value: "91", unit: "" },
    { label: "Deploy Ready", value: "YES", unit: "" },
  ],
];

function FloatingCard({
  label,
  value,
  unit,
  angle,
  radius,
  color,
  delay,
  t,
}: {
  label: string;
  value: string;
  unit: string;
  angle: number;
  radius: number;
  color: string;
  delay: number;
  t: number;
}) {
  const orbitAngle = angle + t * 0.4;
  const x = Math.cos(orbitAngle) * radius;
  const y = Math.sin(orbitAngle) * (radius * 0.45);
  const opacity = Math.min(1, Math.max(0, (t - delay) * 2));

  return (
    <div
      className="absolute flex flex-col items-center"
      style={{
        left: `calc(50% + ${x}px)`,
        top: `calc(50% + ${y}px)`,
        transform: "translate(-50%, -50%)",
        opacity,
        transition: "opacity 0.5s ease",
        pointerEvents: "none",
      }}
    >
      <div
        className="rounded-lg border px-2 py-1 text-center"
        style={{
          borderColor: color + "50",
          background: `linear-gradient(135deg, #020617ee, #0f172aee)`,
          minWidth: "64px",
          boxShadow: `0 0 12px ${color}30`,
        }}
      >
        <div className="text-xs font-mono font-bold" style={{ color }}>{value}<span className="text-xs ml-0.5 opacity-60">{unit}</span></div>
        <div className="text-xs font-mono text-slate-500">{label}</div>
      </div>
    </div>
  );
}

export default function SimVisualD() {
  const [stageIdx, setStageIdx] = useState(0);
  const [progress, setProgress] = useState(0);
  const [t, setT] = useState(0);
  const [scanY, setScanY] = useState(-20);
  const animFrameRef = useRef(0);
  const lastTimeRef = useRef<number | null>(null);
  const stageIdxRef = useRef(0);

  useEffect(() => {
    const progressInterval = setInterval(() => {
      setProgress((p) => {
        if (p >= 100) return 0;
        return p + 1;
      });
    }, 120);

    const stageTimer = setInterval(() => {
      stageIdxRef.current = (stageIdxRef.current + 1) % STAGES.length;
      setStageIdx(stageIdxRef.current);
      setProgress(0);
    }, 12000);

    return () => {
      clearInterval(progressInterval);
      clearInterval(stageTimer);
    };
  }, []);

  useEffect(() => {
    function loop(timestamp: number) {
      if (lastTimeRef.current === null) lastTimeRef.current = timestamp;
      const dt = (timestamp - lastTimeRef.current) / 1000;
      lastTimeRef.current = timestamp;
      setT((prev) => prev + dt);
      setScanY((y) => {
        const next = y + 150 * dt;
        return next > 120 ? -20 : next;
      });
      animFrameRef.current = requestAnimationFrame(loop);
    }
    animFrameRef.current = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(animFrameRef.current);
  }, []);

  const stage = STAGES[stageIdx];
  const cards = DATA_CARDS[stageIdx];
  const ringDash = (progress / 100) * 2 * Math.PI * 14;
  const rotationDeg = t * 8;

  const angles = [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2];

  return (
    <div
      className="relative w-full h-screen overflow-hidden flex flex-col"
      style={{ background: "#020617" }}
    >
      <div
        className="absolute left-0 right-0 h-12 pointer-events-none z-20"
        style={{
          top: `${(scanY / 100) * 100}%`,
          background: "linear-gradient(to bottom, transparent, rgba(255,255,255,0.04), rgba(255,255,255,0.07), rgba(255,255,255,0.04), transparent)",
          transition: "none",
        }}
      />

      <div className="absolute top-4 right-4 z-30 flex flex-col items-center gap-1">
        <svg width="44" height="44" style={{ transform: "rotate(-90deg)" }}>
          <circle cx="22" cy="22" r="14" fill="none" stroke="#1e293b" strokeWidth="3" />
          <circle
            cx="22" cy="22" r="14"
            fill="none"
            stroke={stage.color}
            strokeWidth="3"
            strokeLinecap="round"
            strokeDasharray={`${ringDash} ${2 * Math.PI * 14}`}
            style={{ filter: `drop-shadow(0 0 4px ${stage.color})` }}
          />
        </svg>
        <div className="text-xs font-mono font-bold" style={{ color: stage.color }}>{progress}%</div>
        <div className="text-xs font-mono text-slate-500">{stage.label}</div>
      </div>

      <div className="absolute top-4 left-4 z-30">
        <div className="text-xs text-slate-600">OPTION D — CINEMATIC BRAIN</div>
      </div>

      <div className="flex-1 relative flex items-center justify-center">
        <div
          className="relative"
          style={{ width: 220, height: 220 }}
        >
          <svg
            viewBox="0 0 200 200"
            width="220"
            height="220"
            style={{
              transform: `perspective(600px) rotateY(${rotationDeg % 360}deg)`,
              transformStyle: "preserve-3d",
            }}
          >
            <defs>
              <radialGradient id="brainGrad" cx="50%" cy="40%">
                <stop offset="0%" stopColor="#1e293b" />
                <stop offset="100%" stopColor="#0a0f1e" />
              </radialGradient>
              <filter id="brainGlow">
                <feGaussianBlur stdDeviation="2" result="blur" />
                <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
              </filter>
            </defs>

            <ellipse cx="100" cy="100" rx="78" ry="70" fill="url(#brainGrad)" stroke="#334155" strokeWidth="1" />
            <ellipse cx="100" cy="100" rx="55" ry="50" fill="none" stroke="#1e293b" strokeWidth="0.5" />

            <path d="M45 80 Q60 50 80 65 Q100 45 120 65 Q140 50 155 80 Q160 100 150 120 Q140 140 120 135 Q100 155 80 135 Q60 140 50 120 Q40 100 45 80Z"
              fill="none" stroke="#334155" strokeWidth="0.8" opacity="0.6" />

            <ellipse cx="100" cy="72" rx="28" ry="16"
              fill={stageIdx === 0 ? stage.color + "25" : "transparent"}
              stroke={stageIdx === 0 ? stage.color : "#1e293b"}
              strokeWidth={stageIdx === 0 ? 1.5 : 0.5}
              style={{ filter: stageIdx === 0 ? `url(#brainGlow)` : "none", transition: "all 1s ease" }}
            />

            <ellipse cx="68" cy="105" rx="20" ry="14"
              fill={stageIdx === 1 ? stage.color + "25" : "transparent"}
              stroke={stageIdx === 1 ? stage.color : "#1e293b"}
              strokeWidth={stageIdx === 1 ? 1.5 : 0.5}
              style={{ filter: stageIdx === 1 ? `url(#brainGlow)` : "none", transition: "all 1s ease" }}
            />

            <ellipse cx="132" cy="105" rx="20" ry="14"
              fill={stageIdx === 1 ? stage.color + "25" : "transparent"}
              stroke={stageIdx === 1 ? stage.color : "#1e293b"}
              strokeWidth={stageIdx === 1 ? 1.5 : 0.5}
              style={{ filter: stageIdx === 1 ? `url(#brainGlow)` : "none", transition: "all 1s ease" }}
            />

            <ellipse cx="100" cy="132" rx="32" ry="16"
              fill={stageIdx === 2 ? stage.color + "25" : "transparent"}
              stroke={stageIdx === 2 ? stage.color : "#1e293b"}
              strokeWidth={stageIdx === 2 ? 1.5 : 0.5}
              style={{ filter: stageIdx === 2 ? `url(#brainGlow)` : "none", transition: "all 1s ease" }}
            />

            <circle cx="100" cy="100" r="8" fill={stage.color + "40"} stroke={stage.color} strokeWidth="1"
              style={{ filter: `url(#brainGlow)` }}
            />
          </svg>

          {cards.map((card, i) => (
            <FloatingCard
              key={`${stageIdx}-${i}`}
              label={card.label}
              value={card.value}
              unit={card.unit}
              angle={angles[i]}
              radius={140}
              color={stage.color}
              delay={i * 0.5}
              t={t % 30}
            />
          ))}
        </div>
      </div>

      <div className="px-6 pb-6 space-y-2 z-10">
        <div className="flex justify-between text-xs font-mono text-slate-500">
          <span>Neural Analysis Progress</span>
          <span style={{ color: stage.color }}>{progress}%</span>
        </div>
        <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-200"
            style={{
              width: `${progress}%`,
              background: `linear-gradient(90deg, ${stage.color}, ${stage.color}80)`,
              boxShadow: `0 0 8px ${stage.color}`,
            }}
          />
        </div>
        <div className="flex gap-4 justify-center pt-1">
          {STAGES.map((s, i) => (
            <div key={s.id} className="flex items-center gap-1.5">
              <div
                className="w-2 h-2 rounded-full"
                style={{
                  background: i <= stageIdx ? s.color : "#334155",
                  boxShadow: i === stageIdx ? `0 0 6px ${s.color}` : "none",
                  transition: "all 0.5s",
                }}
              />
              <span className="text-xs font-mono" style={{ color: i <= stageIdx ? s.color : "#475569" }}>{s.label}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
