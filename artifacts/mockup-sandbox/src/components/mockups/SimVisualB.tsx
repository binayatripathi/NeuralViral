import { useEffect, useRef, useState } from "react";

const STAGES = [
  { id: "tribe", label: "TRIBE v2", color: "#00e5ff", tempFrom: "#0ea5e9", tempTo: "#00e5ff" },
  { id: "mirofish", label: "MiroFish", color: "#f97316", tempFrom: "#f97316", tempTo: "#ef4444" },
  { id: "autoresearch", label: "AutoResearch", color: "#4ade80", tempFrom: "#22c55e", tempTo: "#86efac" },
];

interface Node {
  x: number;
  y: number;
  vx: number;
  vy: number;
  connections: number[];
  pulsePhase: number;
}

function createNodes(count: number, w: number, h: number): Node[] {
  const nodes: Node[] = [];
  for (let i = 0; i < count; i++) {
    nodes.push({
      x: Math.random() * w,
      y: Math.random() * h,
      vx: (Math.random() - 0.5) * 0.4,
      vy: (Math.random() - 0.5) * 0.4,
      connections: [],
      pulsePhase: Math.random() * Math.PI * 2,
    });
  }
  for (let i = 0; i < count; i++) {
    for (let j = i + 1; j < count; j++) {
      const dx = nodes[i].x - nodes[j].x;
      const dy = nodes[i].y - nodes[j].y;
      if (Math.sqrt(dx * dx + dy * dy) < 100) {
        nodes[i].connections.push(j);
      }
    }
  }
  return nodes;
}

interface Pulse {
  fromIdx: number;
  toIdx: number;
  t: number;
  color: string;
}

export default function SimVisualB() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameRef = useRef(0);
  const [stageIdx, setStageIdx] = useState(0);
  const [progress, setProgress] = useState(0);
  const [ringProgress, setRingProgress] = useState(0);
  const stageIdxRef = useRef(0);

  useEffect(() => {
    const progressTimer = setInterval(() => {
      setProgress((p) => {
        const next = p + 1;
        if (next > 100) return 0;
        return next;
      });
      setRingProgress((p) => {
        const next = p + 1;
        if (next > 100) return 0;
        return next;
      });
    }, 120);

    const stageTimer = setInterval(() => {
      stageIdxRef.current = (stageIdxRef.current + 1) % STAGES.length;
      setStageIdx(stageIdxRef.current);
      setProgress(0);
      setRingProgress(0);
    }, 12000);

    return () => {
      clearInterval(progressTimer);
      clearInterval(stageTimer);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const nodes = createNodes(28, w, h);
    const pulses: Pulse[] = [];
    let t = 0;

    function getStageColor() {
      return STAGES[stageIdxRef.current].color;
    }

    function animate() {
      ctx!.clearRect(0, 0, w, h);

      const stageColor = getStageColor();

      nodes.forEach((n) => {
        n.x += n.vx;
        n.y += n.vy;
        if (n.x < 0 || n.x > w) n.vx *= -1;
        if (n.y < 0 || n.y > h) n.vy *= -1;
      });

      if (Math.random() < 0.12 && nodes.length > 0) {
        const from = Math.floor(Math.random() * nodes.length);
        if (nodes[from].connections.length > 0) {
          const to = nodes[from].connections[Math.floor(Math.random() * nodes[from].connections.length)];
          pulses.push({ fromIdx: from, toIdx: to, t: 0, color: stageColor });
        }
      }

      nodes.forEach((n, i) => {
        n.connections.forEach((j) => {
          const n2 = nodes[j];
          const dx = n.x - n2.x;
          const dy = n.y - n2.y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          const alpha = Math.max(0, 0.15 - dist / 800);
          ctx!.beginPath();
          ctx!.moveTo(n.x, n.y);
          ctx!.lineTo(n2.x, n2.y);
          ctx!.strokeStyle = stageColor + Math.floor(alpha * 255).toString(16).padStart(2, "0");
          ctx!.lineWidth = 0.5;
          ctx!.stroke();
        });
      });

      for (let i = pulses.length - 1; i >= 0; i--) {
        const p = pulses[i];
        p.t += 0.025;
        if (p.t >= 1) { pulses.splice(i, 1); continue; }
        const from = nodes[p.fromIdx];
        const to = nodes[p.toIdx];
        const px = from.x + (to.x - from.x) * p.t;
        const py = from.y + (to.y - from.y) * p.t;
        ctx!.beginPath();
        ctx!.arc(px, py, 2.5, 0, Math.PI * 2);
        ctx!.fillStyle = p.color;
        ctx!.shadowBlur = 8;
        ctx!.shadowColor = p.color;
        ctx!.fill();
        ctx!.shadowBlur = 0;
      }

      nodes.forEach((n) => {
        const glow = Math.sin(t * 1.5 + n.pulsePhase) * 0.5 + 0.5;
        ctx!.beginPath();
        ctx!.arc(n.x, n.y, 2.5, 0, Math.PI * 2);
        ctx!.fillStyle = stageColor + Math.floor(80 + glow * 100).toString(16).padStart(2, "0");
        ctx!.fill();
      });

      t += 0.016;
      frameRef.current = requestAnimationFrame(animate);
    }

    frameRef.current = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frameRef.current);
  }, []);

  const stage = STAGES[stageIdx];
  const ringDash = (ringProgress / 100) * 2 * Math.PI * 38;

  return (
    <div
      className="relative w-full h-screen overflow-hidden"
      style={{ background: "#020617" }}
    >
      <canvas
        ref={canvasRef}
        width={480}
        height={600}
        className="absolute inset-0 w-full h-full"
        style={{ opacity: 0.85 }}
      />

      <div
        className="absolute inset-0"
        style={{
          background: `radial-gradient(ellipse at center, ${stage.tempFrom}08 0%, transparent 70%)`,
          transition: "background 2s ease",
        }}
      />

      <div className="absolute top-4 left-0 right-0 text-center">
        <div className="text-xs tracking-widest mb-1" style={{ color: stage.color }}>OPTION B — NEURAL DATA STREAM</div>
        <div className="text-white font-bold text-lg">AI Pipeline Processing</div>
      </div>

      <div className="absolute inset-0 flex items-center justify-center">
        <div className="relative flex items-center justify-center">
          <svg width="100" height="100" style={{ transform: "rotate(-90deg)" }}>
            <circle cx="50" cy="50" r="38" fill="none" stroke="#1e293b" strokeWidth="5" />
            <circle
              cx="50" cy="50" r="38"
              fill="none"
              stroke={stage.color}
              strokeWidth="5"
              strokeLinecap="round"
              strokeDasharray={`${ringDash} ${2 * Math.PI * 38}`}
              style={{ transition: "stroke 2s ease", filter: `drop-shadow(0 0 6px ${stage.color})` }}
            />
          </svg>
          <div className="absolute text-center">
            <div className="text-xl font-bold font-mono" style={{ color: stage.color }}>{ringProgress}%</div>
            <div className="text-xs text-slate-400 font-mono">done</div>
          </div>
        </div>
      </div>

      <div className="absolute bottom-6 left-0 right-0 px-6 space-y-2">
        <div
          className="text-center font-mono font-bold text-sm py-1.5 px-4 rounded-full border mx-auto w-fit"
          style={{ color: stage.color, borderColor: stage.color + "60", background: stage.color + "15", transition: "all 2s ease" }}
        >
          {stage.label}
        </div>
        <div className="flex gap-3 justify-center mt-2">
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
