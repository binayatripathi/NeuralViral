import { useEffect, useState, useRef } from "react";

const STAGES = [
  { id: "tribe", label: "TRIBE v2", color: "#00e5ff" },
  { id: "mirofish", label: "MiroFish", color: "#a855f7" },
  { id: "autoresearch", label: "AutoResearch", color: "#22c55e" },
];

const STAGE_METRICS: Record<string, { label: string; value: string; delay: number }[]> = {
  tribe: [
    { label: "Visual Cortex Score", value: "87", delay: 0 },
    { label: "Amygdala Activation", value: "91", delay: 0.8 },
    { label: "Nucleus Accumbens", value: "78", delay: 1.6 },
    { label: "Prefrontal Cortex", value: "83", delay: 2.4 },
    { label: "Cognitive Load Index", value: "0.42", delay: 3.2 },
    { label: "Emotional Salience", value: "HIGH", delay: 4.0 },
  ],
  mirofish: [
    { label: "Gen-Z Creator", value: "73% share prob", delay: 0 },
    { label: "Parent Persona", value: "41% share prob", delay: 0.8 },
    { label: "Millennial", value: "58% share prob", delay: 1.6 },
    { label: "Professional", value: "35% share prob", delay: 2.4 },
    { label: "Network Reach", value: "2.4M nodes", delay: 3.2 },
    { label: "Viral Coefficient", value: "1.87", delay: 4.0 },
  ],
  autoresearch: [
    { label: "Hook Strength", value: "91/100", delay: 0 },
    { label: "Retention @ 5s", value: "84%", delay: 0.8 },
    { label: "Pattern Interrupt", value: "ENABLED", delay: 1.6 },
    { label: "CTA Clarity", value: "HIGH", delay: 2.4 },
    { label: "Optimization Score", value: "88", delay: 3.2 },
    { label: "Deploy Readiness", value: "READY ✓", delay: 4.0 },
  ],
};

function TypewriterLine({ text, active }: { text: string; active: boolean }) {
  const [displayed, setDisplayed] = useState("");
  const [cursorVisible, setCursorVisible] = useState(true);

  useEffect(() => {
    if (!active) { setDisplayed(""); return; }
    let i = 0;
    setDisplayed("");
    const interval = setInterval(() => {
      i++;
      setDisplayed(text.slice(0, i));
      if (i >= text.length) clearInterval(interval);
    }, 28);
    return () => clearInterval(interval);
  }, [active, text]);

  useEffect(() => {
    const blink = setInterval(() => setCursorVisible((v) => !v), 500);
    return () => clearInterval(blink);
  }, []);

  return (
    <span>
      {displayed}
      {active && displayed.length < text.length && (
        <span style={{ opacity: cursorVisible ? 1 : 0 }}>_</span>
      )}
    </span>
  );
}

export default function SimVisualC() {
  const [stageIdx, setStageIdx] = useState(0);
  const [progress, setProgress] = useState(0);
  const [visibleLines, setVisibleLines] = useState(0);
  const [completedStages, setCompletedStages] = useState<number[]>([]);
  const [scanY, setScanY] = useState(0);

  useEffect(() => {
    const scanInterval = setInterval(() => {
      setScanY((y) => (y + 1.5) % 110);
    }, 16);
    return () => clearInterval(scanInterval);
  }, []);

  useEffect(() => {
    setVisibleLines(0);
    setProgress(0);
    const stage = STAGES[stageIdx];
    const metrics = STAGE_METRICS[stage.id];

    const timers = metrics.map((m, i) =>
      setTimeout(() => setVisibleLines(i + 1), m.delay * 1000)
    );

    const progressInterval = setInterval(() => {
      setProgress((p) => {
        if (p >= 100) { clearInterval(progressInterval); return 100; }
        return p + 1;
      });
    }, 120);

    const nextStageTimer = setTimeout(() => {
      setCompletedStages((cs) => [...cs, stageIdx]);
      setStageIdx((s) => (s + 1) % STAGES.length);
      if (stageIdx === STAGES.length - 1) setCompletedStages([]);
    }, 12000);

    return () => {
      timers.forEach(clearTimeout);
      clearInterval(progressInterval);
      clearTimeout(nextStageTimer);
    };
  }, [stageIdx]);

  const stage = STAGES[stageIdx];
  const metrics = STAGE_METRICS[stage.id];

  return (
    <div
      className="w-full h-screen overflow-hidden relative flex"
      style={{ background: "#030712", fontFamily: "'Courier New', Courier, monospace" }}
    >
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: `repeating-linear-gradient(0deg, transparent, transparent 2px, rgba(0,0,0,0.03) 2px, rgba(0,0,0,0.03) 4px)`,
        }}
      />
      <div
        className="absolute left-0 right-0 h-8 pointer-events-none"
        style={{
          top: `${scanY}%`,
          background: "linear-gradient(to bottom, transparent, rgba(255,255,255,0.02), transparent)",
          transition: "top 0.016s linear",
        }}
      />

      <div className="w-20 flex-shrink-0 flex flex-col items-center pt-16 pb-6 border-r border-slate-800">
        <div className="text-xs text-slate-600 mb-4 rotate-90 whitespace-nowrap" style={{ marginBottom: "3rem" }}>PIPELINE</div>
        {STAGES.map((s, i) => {
          const isDone = completedStages.includes(i);
          const isCurrent = i === stageIdx;
          return (
            <div key={s.id} className="flex flex-col items-center gap-0.5 mb-6">
              <div
                className="w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold border-2"
                style={{
                  borderColor: isDone ? "#22c55e" : isCurrent ? s.color : "#334155",
                  background: isDone ? "#22c55e20" : isCurrent ? s.color + "20" : "transparent",
                  color: isDone ? "#22c55e" : isCurrent ? s.color : "#475569",
                }}
              >
                {isDone ? "✓" : i + 1}
              </div>
              <div
                className="text-center"
                style={{
                  fontSize: "7px",
                  color: isDone ? "#22c55e" : isCurrent ? s.color : "#475569",
                  maxWidth: "56px",
                  lineHeight: 1.2,
                }}
              >
                {s.label}
              </div>
              {i < STAGES.length - 1 && (
                <div
                  className="w-0.5 h-8 mt-1"
                  style={{ background: isDone ? "#22c55e40" : "#334155" }}
                />
              )}
            </div>
          );
        })}
      </div>

      <div className="flex-1 flex flex-col p-4 overflow-hidden">
        <div className="text-xs text-slate-600 mb-1">OPTION C — LIVE METRICS TICKER</div>
        <div className="flex items-center gap-2 mb-3">
          <span className="w-2 h-2 rounded-full animate-pulse" style={{ background: stage.color }} />
          <span className="text-sm font-bold" style={{ color: stage.color }}>
            {stage.label} // PROCESSING
          </span>
          <span className="ml-auto text-xs text-slate-500">{progress}%</span>
        </div>

        <div className="text-xs text-slate-600 mb-2">
          {">"} Analyzing neural engagement signatures...
        </div>

        <div className="flex-1 overflow-hidden space-y-1.5">
          {metrics.map((m, i) => {
            const isActive = i === visibleLines - 1;
            const isVisible = i < visibleLines;
            return (
              <div
                key={m.label}
                className="flex items-baseline gap-2"
                style={{
                  opacity: isVisible ? 1 : 0,
                  transition: "opacity 0.3s ease",
                }}
              >
                <span className="text-xs" style={{ color: stage.color + "80" }}>{">"}</span>
                <span className="text-xs text-slate-400">{m.label}:</span>
                <span className="text-xs font-bold ml-auto" style={{ color: stage.color }}>
                  {isVisible && (
                    <TypewriterLine
                      text={m.value}
                      active={isActive}
                    />
                  )}
                </span>
              </div>
            );
          })}
        </div>

        <div className="mt-3 space-y-1.5">
          <div className="flex justify-between text-xs text-slate-500">
            <span>Progress</span>
            <span style={{ color: stage.color }}>{progress}%</span>
          </div>
          <div className="h-1 rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-200"
              style={{
                width: `${progress}%`,
                background: stage.color,
                boxShadow: `0 0 6px ${stage.color}`,
              }}
            />
          </div>
          <div className="text-xs text-slate-600 mt-1">
            {">"} <span style={{ color: stage.color }}>_</span>
          </div>
        </div>
      </div>
    </div>
  );
}
