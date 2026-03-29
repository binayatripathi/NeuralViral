import { useEffect, useState, useRef } from "react";

const STAGES = [
  { id: "tribe", label: "TRIBE v2", color: "#00e5ff" },
  { id: "mirofish", label: "MiroFish", color: "#a855f7" },
  { id: "autoresearch", label: "AutoResearch", color: "#22c55e" },
];

const BRAIN_REGIONS = [
  { id: "visual", label: "Visual Cortex", cx: 50, cy: 30, rx: 18, ry: 12 },
  { id: "amygdala", label: "Amygdala", cx: 25, cy: 60, rx: 14, ry: 10 },
  { id: "nucleus", label: "Nucleus Accumbens", cx: 75, cy: 60, rx: 14, ry: 10 },
  { id: "prefrontal", label: "Prefrontal Cortex", cx: 50, cy: 78, rx: 20, ry: 11 },
];

const ARCHETYPES = [
  { id: "genz", label: "Gen-Z Creator", color: "#a855f7", x: 50, y: 50 },
  { id: "parent", label: "Parent", color: "#22c55e", x: 20, y: 30 },
  { id: "boomer", label: "Boomer", color: "#f97316", x: 80, y: 25 },
  { id: "millennial", label: "Millennial", color: "#00e5ff", x: 15, y: 70 },
  { id: "professional", label: "Professional", color: "#f43f5e", x: 85, y: 70 },
  { id: "teenager", label: "Teenager", color: "#eab308", x: 50, y: 85 },
];

const VARIANTS = [
  { title: "Variant A — Hook-First", score: 87, improvements: ["Open loop in first 2s", "Add curiosity gap", "Front-load value"] },
  { title: "Variant B — Story Arc", score: 91, improvements: ["Hero's journey structure", "Emotional peak at 0:45", "CTA with identity"] },
  { title: "Variant C — Pattern Interrupt", score: 76, improvements: ["Unexpected visual cut", "Contrast color palette", "Reframe the premise"] },
];

function BrainStage() {
  const [activeRegion, setActiveRegion] = useState(0);

  useEffect(() => {
    const interval = setInterval(() => {
      setActiveRegion((r) => (r + 1) % BRAIN_REGIONS.length);
    }, 900);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="flex flex-col items-center w-full h-full">
      <svg viewBox="0 0 100 100" className="w-56 h-56">
        <defs>
          {BRAIN_REGIONS.map((r) => (
            <filter key={r.id} id={`glow-${r.id}`}>
              <feGaussianBlur stdDeviation="3" result="coloredBlur" />
              <feMerge>
                <feMergeNode in="coloredBlur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          ))}
        </defs>
        <ellipse cx="50" cy="50" rx="44" ry="40" fill="none" stroke="#334155" strokeWidth="0.8" />
        <ellipse cx="50" cy="50" rx="30" ry="28" fill="none" stroke="#1e293b" strokeWidth="0.5" />
        <path d="M20 50 Q35 20 50 30 Q65 20 80 50 Q65 80 50 70 Q35 80 20 50Z" fill="none" stroke="#0f172a" strokeWidth="0.3" />
        {BRAIN_REGIONS.map((r, i) => {
          const isActive = i === activeRegion;
          return (
            <g key={r.id}>
              <ellipse
                cx={r.cx} cy={r.cy} rx={r.rx} ry={r.ry}
                fill={isActive ? "rgba(0,229,255,0.15)" : "rgba(30,41,59,0.6)"}
                stroke={isActive ? "#00e5ff" : "#334155"}
                strokeWidth={isActive ? 1.5 : 0.5}
                style={{ transition: "all 0.4s ease", filter: isActive ? `url(#glow-${r.id})` : "none" }}
              />
              <text
                x={r.cx} y={r.cy + 1}
                textAnchor="middle"
                fontSize="4"
                fill={isActive ? "#00e5ff" : "#64748b"}
                style={{ transition: "fill 0.4s ease" }}
              >
                {r.label.split(" ").slice(0, 1)[0]}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="mt-2 space-y-1 w-full px-4">
        {BRAIN_REGIONS.map((r, i) => (
          <div key={r.id} className="flex items-center gap-2">
            <div
              className="w-2 h-2 rounded-full"
              style={{ background: i === activeRegion ? "#00e5ff" : "#334155", transition: "background 0.4s" }}
            />
            <span className="text-xs font-mono" style={{ color: i === activeRegion ? "#00e5ff" : "#64748b", transition: "color 0.4s" }}>
              {r.label}
            </span>
            <span className="ml-auto text-xs font-mono" style={{ color: i < activeRegion ? "#00e5ff" : "#334155" }}>
              {i < activeRegion ? Math.floor(60 + Math.random() * 35) : "..."}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function MiroFishStage() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameRef = useRef(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const center = { x: canvas.width / 2, y: canvas.height / 2 };
    const nodes = ARCHETYPES.map((a, i) => ({
      ...a,
      px: center.x,
      py: center.y,
      tx: (a.x / 100) * canvas.width,
      ty: (a.y / 100) * canvas.height,
      progress: 0,
      delay: i * 0.15,
    }));

    let t = 0;
    function animate() {
      ctx!.clearRect(0, 0, canvas!.width, canvas!.height);
      t += 0.012;

      nodes.forEach((n) => {
        n.progress = Math.min(1, Math.max(0, (t - n.delay) * 1.5));
        n.px = center.x + (n.tx - center.x) * n.progress;
        n.py = center.y + (n.ty - center.y) * n.progress;
      });

      nodes.forEach((n) => {
        ctx!.beginPath();
        ctx!.moveTo(center.x, center.y);
        ctx!.lineTo(n.px, n.py);
        ctx!.strokeStyle = n.color + "60";
        ctx!.lineWidth = 1;
        ctx!.stroke();

        const pulse = Math.sin(t * 3 + n.delay * 10) * 0.5 + 0.5;
        const dotX = center.x + (n.px - center.x) * ((t * 1.5) % 1);
        const dotY = center.y + (n.py - center.y) * ((t * 1.5) % 1);
        ctx!.beginPath();
        ctx!.arc(dotX, dotY, 2.5, 0, Math.PI * 2);
        ctx!.fillStyle = n.color;
        ctx!.fill();
      });

      ctx!.beginPath();
      ctx!.arc(center.x, center.y, 12, 0, Math.PI * 2);
      ctx!.fillStyle = "#a855f7";
      ctx!.fill();
      ctx!.fillStyle = "#fff";
      ctx!.font = "bold 8px monospace";
      ctx!.textAlign = "center";
      ctx!.textBaseline = "middle";
      ctx!.fillText("AI", center.x, center.y);

      nodes.forEach((n) => {
        if (n.progress > 0.3) {
          ctx!.beginPath();
          ctx!.arc(n.px, n.py, 7 + Math.sin(t * 4 + n.delay) * 1.5, 0, Math.PI * 2);
          ctx!.fillStyle = n.color + "30";
          ctx!.fill();
          ctx!.beginPath();
          ctx!.arc(n.px, n.py, 5, 0, Math.PI * 2);
          ctx!.fillStyle = n.color;
          ctx!.fill();
          ctx!.fillStyle = "#fff";
          ctx!.font = "5px monospace";
          ctx!.textAlign = "center";
          ctx!.textBaseline = "middle";
          ctx!.fillText(n.label.split(" ")[0], n.px, n.py + 12);
        }
      });

      if (t > 4) t = 0;
      frameRef.current = requestAnimationFrame(animate);
    }

    frameRef.current = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frameRef.current);
  }, []);

  return (
    <canvas
      ref={canvasRef}
      width={280}
      height={220}
      className="rounded-lg"
      style={{ background: "transparent" }}
    />
  );
}

function AutoResearchStage() {
  const [variantIdx, setVariantIdx] = useState(0);
  const [visibleLines, setVisibleLines] = useState(0);
  const [score, setScore] = useState(0);
  const [flipping, setFlipping] = useState(false);

  useEffect(() => {
    const variant = VARIANTS[variantIdx];
    setVisibleLines(0);
    setScore(0);
    setFlipping(false);

    let line = 0;
    const lineInterval = setInterval(() => {
      line++;
      setVisibleLines(line);
      if (line >= variant.improvements.length) clearInterval(lineInterval);
    }, 600);

    let s = 0;
    const scoreInterval = setInterval(() => {
      s += 3;
      if (s >= variant.score) { s = variant.score; clearInterval(scoreInterval); }
      setScore(s);
    }, 40);

    const flipTimer = setTimeout(() => {
      setFlipping(true);
      setTimeout(() => {
        setVariantIdx((v) => (v + 1) % VARIANTS.length);
      }, 300);
    }, 3500);

    return () => {
      clearInterval(lineInterval);
      clearInterval(scoreInterval);
      clearTimeout(flipTimer);
    };
  }, [variantIdx]);

  const variant = VARIANTS[variantIdx];

  return (
    <div
      className="w-full px-4"
      style={{
        transform: flipping ? "rotateY(90deg)" : "rotateY(0deg)",
        transition: "transform 0.3s ease",
        transformStyle: "preserve-3d",
      }}
    >
      <div className="rounded-xl border border-green-500/30 bg-green-950/20 p-4">
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs font-mono text-green-400">{variant.title}</span>
          <div className="text-2xl font-bold text-green-400 font-mono">{score}</div>
        </div>
        <div className="space-y-1.5">
          {variant.improvements.map((imp, i) => (
            <div
              key={i}
              className="flex items-center gap-2 text-xs font-mono"
              style={{
                opacity: i < visibleLines ? 1 : 0,
                transform: i < visibleLines ? "translateX(0)" : "translateX(-10px)",
                transition: "all 0.4s ease",
                color: "#86efac",
              }}
            >
              <span className="text-green-500">▶</span>
              {imp}
            </div>
          ))}
        </div>
      </div>
      <div className="flex gap-1.5 mt-3 justify-center">
        {VARIANTS.map((_, i) => (
          <div
            key={i}
            className="h-1 rounded-full transition-all duration-300"
            style={{
              width: i === variantIdx ? "24px" : "8px",
              background: i === variantIdx ? "#22c55e" : "#334155",
            }}
          />
        ))}
      </div>
    </div>
  );
}

export default function SimVisualA() {
  const [stageIdx, setStageIdx] = useState(0);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const progressInterval = setInterval(() => {
      setProgress((p) => (p >= 100 ? 100 : p + 1));
    }, 120);

    const stageTimer = setInterval(() => {
      setStageIdx((s) => (s + 1) % STAGES.length);
      setProgress(0);
    }, 12000);

    return () => {
      clearInterval(progressInterval);
      clearInterval(stageTimer);
    };
  }, []);

  const stage = STAGES[stageIdx];

  return (
    <div
      className="w-full h-screen flex flex-col items-center justify-between py-6"
      style={{ background: "#020617", fontFamily: "monospace" }}
    >
      <div className="text-center">
        <div className="text-xs tracking-widest mb-1" style={{ color: stage.color }}>
          OPTION A — STAGE-MATCHED
        </div>
        <h1 className="text-lg font-bold text-white">AI Pipeline Processing</h1>
      </div>

      <div className="flex-1 flex items-center justify-center w-full">
        {stageIdx === 0 && <BrainStage />}
        {stageIdx === 1 && <MiroFishStage />}
        {stageIdx === 2 && <AutoResearchStage />}
      </div>

      <div className="w-full px-6 pb-2 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-mono" style={{ color: stage.color }}>{stage.label}</span>
          <span className="text-xs font-mono text-slate-400">{progress}%</span>
        </div>
        <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-200"
            style={{
              width: `${progress}%`,
              background: `linear-gradient(90deg, ${stage.color}, ${stage.color}99)`,
              boxShadow: `0 0 8px ${stage.color}`,
            }}
          />
        </div>
        <div className="flex gap-4 justify-center">
          {STAGES.map((s, i) => (
            <div key={s.id} className="flex items-center gap-1.5">
              <div
                className="w-2 h-2 rounded-full"
                style={{
                  background: i <= stageIdx ? s.color : "#334155",
                  boxShadow: i === stageIdx ? `0 0 6px ${s.color}` : "none",
                }}
              />
              <span className="text-xs" style={{ color: i <= stageIdx ? s.color : "#475569" }}>{s.label}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
