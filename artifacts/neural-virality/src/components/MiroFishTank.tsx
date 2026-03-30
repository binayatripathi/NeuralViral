import React, { useRef, useEffect, useState, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";

export type ReactionType = "like" | "comment" | "intent_to_buy" | "question" | "anger" | "share" | "wow" | "scroll_past";

export interface SwarmPersona {
  name: string;
  age: number;
  archetype: string;
  shareProb: number;
  reaction: string;
  reactionType?: ReactionType;
}

interface MiroFishTankProps {
  personas: SwarmPersona[];
  visibleCount?: number;
  isLoading?: boolean;
}

const REACTION_CONFIG: Record<ReactionType, { color: string; glow: string; emoji: string; label: string }> = {
  like:          { color: "#4ade80", glow: "rgba(74,222,128,0.6)",   emoji: "❤️",  label: "Like" },
  comment:       { color: "#60a5fa", glow: "rgba(96,165,250,0.6)",   emoji: "💬",  label: "Comment" },
  intent_to_buy: { color: "#fbbf24", glow: "rgba(251,191,36,0.6)",   emoji: "💰",  label: "Intent to Buy" },
  question:      { color: "#38bdf8", glow: "rgba(56,189,248,0.6)",   emoji: "❓",  label: "Question" },
  anger:         { color: "#f87171", glow: "rgba(248,113,113,0.6)",   emoji: "😡",  label: "Anger" },
  share:         { color: "#c084fc", glow: "rgba(192,132,252,0.6)",   emoji: "🔄",  label: "Share" },
  wow:           { color: "#22d3ee", glow: "rgba(34,211,238,0.6)",   emoji: "😮",  label: "Wow" },
  scroll_past:   { color: "#94a3b8", glow: "rgba(148,163,184,0.4)",  emoji: "👻",  label: "Scroll Past" },
};

interface Fish {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  persona: SwarmPersona;
  reactionType: ReactionType;
  size: number;
  wobblePhase: number;
  wobbleSpeed: number;
}

interface EmojiParticle {
  id: number;
  x: number;
  y: number;
  emoji: string;
  createdAt: number;
}

interface SocialBubble {
  id: number;
  x: number;
  y: number;
  emoji: string;
  label: string;
  color: string;
  createdAt: number;
}

const MIN_FISH_SIZE = 14;
const MAX_FISH_SIZE = 26;
const MAX_SPEED = 1.2;
const MIN_SPEED = 0.3;
const AVOID_WALL_MARGIN = 40;
const SEPARATION_DIST = 50;
const ALIGNMENT_DIST = 120;
const COHESION_DIST = 150;

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

export function MiroFishTank({ personas, visibleCount, isLoading = false }: MiroFishTankProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fishRef = useRef<Fish[]>([]);
  const rafRef = useRef<number>(0);
  const [emojis, setEmojis] = useState<EmojiParticle[]>([]);
  const [socialBubbles, setSocialBubbles] = useState<SocialBubble[]>([]);
  const [hoveredFish, setHoveredFish] = useState<{ fish: Fish; x: number; y: number } | null>(null);
  const emojiCounterRef = useRef(0);
  const bubbleCounterRef = useRef(0);
  const lastEmojiRef = useRef<Record<number, number>>({});
  const lastBubbleRef = useRef<Record<number, number>>({});
  const containerRef = useRef<HTMLDivElement>(null);

  const displayed = visibleCount !== undefined ? visibleCount : personas.length;
  const visiblePersonas = personas.slice(0, displayed);

  // Border glow: green if mostly positive, red if high anger, amber if mixed, else neutral
  const dominantColor = (() => {
    if (!visiblePersonas.length) return "rgba(99,102,241,0.5)";
    const total = visiblePersonas.length;
    let positiveCount = 0;
    let angerCount = 0;
    for (const p of visiblePersonas) {
      const rt = (p.reactionType ?? "scroll_past") as ReactionType;
      if (rt === "like" || rt === "intent_to_buy" || rt === "share" || rt === "wow") positiveCount++;
      if (rt === "anger") angerCount++;
    }
    const positiveRatio = positiveCount / total;
    const angerRatio = angerCount / total;
    if (angerRatio >= 0.25) return "rgba(248,113,113,0.7)";
    if (positiveRatio >= 0.50) return "rgba(74,222,128,0.6)";
    if (angerRatio >= 0.10 && positiveRatio >= 0.20) return "rgba(251,191,36,0.6)";
    return "rgba(99,102,241,0.5)";
  })();

  // Initialize/update fish when visible personas change
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const W = canvas.width;
    const H = canvas.height;

    const existing = fishRef.current;
    const newFish: Fish[] = visiblePersonas.map((p, i) => {
      const existing_fish = existing.find((f) => f.id === i);
      if (existing_fish) return { ...existing_fish, persona: p };
      const rt = (p.reactionType ?? "scroll_past") as ReactionType;
      const size = lerp(MIN_FISH_SIZE, MAX_FISH_SIZE, clamp(p.shareProb, 0, 1));
      const angle = Math.random() * Math.PI * 2;
      const speed = MIN_SPEED + Math.random() * (MAX_SPEED - MIN_SPEED);
      return {
        id: i,
        x: AVOID_WALL_MARGIN + Math.random() * (W - AVOID_WALL_MARGIN * 2),
        y: AVOID_WALL_MARGIN + Math.random() * (H - AVOID_WALL_MARGIN * 2),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        persona: p,
        reactionType: rt,
        size,
        wobblePhase: Math.random() * Math.PI * 2,
        wobbleSpeed: 0.03 + Math.random() * 0.03,
      };
    });
    fishRef.current = newFish;
  }, [displayed, personas]);

  // Canvas render loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animating = true;

    const drawFish = (fish: Fish, t: number) => {
      const { x, y, vx, vy, size, reactionType, wobblePhase, wobbleSpeed } = fish;
      const cfg = REACTION_CONFIG[reactionType];
      const angle = Math.atan2(vy, vx);
      const wobble = Math.sin(wobblePhase + t * wobbleSpeed * 60) * 0.15;

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle + wobble);

      ctx.shadowColor = cfg.glow;
      ctx.shadowBlur = size * 0.8;

      ctx.beginPath();
      ctx.ellipse(0, 0, size, size * 0.48, 0, 0, Math.PI * 2);
      ctx.fillStyle = cfg.color;
      ctx.globalAlpha = 0.88;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(-size * 0.7, 0);
      ctx.lineTo(-size * 1.25, -size * 0.45);
      ctx.lineTo(-size * 1.25, size * 0.45);
      ctx.closePath();
      ctx.fillStyle = cfg.color;
      ctx.globalAlpha = 0.65;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(size * 0.45, -size * 0.1, size * 0.13, 0, Math.PI * 2);
      ctx.fillStyle = "#000";
      ctx.globalAlpha = 0.9;
      ctx.fill();

      ctx.shadowBlur = 0;
      ctx.globalAlpha = 1;
      ctx.restore();

      ctx.save();
      ctx.font = `bold ${Math.max(9, size * 0.55)}px sans-serif`;
      ctx.fillStyle = "rgba(255,255,255,0.75)";
      ctx.textAlign = "center";
      ctx.fillText(fish.persona.name, x, y - size - 4);
      ctx.restore();
    };

    const updateFish = (fish: Fish, allFish: Fish[], W: number, H: number) => {
      let ax = 0;
      let ay = 0;

      if (fish.x < AVOID_WALL_MARGIN) ax += (AVOID_WALL_MARGIN - fish.x) * 0.05;
      if (fish.x > W - AVOID_WALL_MARGIN) ax -= (fish.x - (W - AVOID_WALL_MARGIN)) * 0.05;
      if (fish.y < AVOID_WALL_MARGIN) ay += (AVOID_WALL_MARGIN - fish.y) * 0.05;
      if (fish.y > H - AVOID_WALL_MARGIN) ay -= (fish.y - (H - AVOID_WALL_MARGIN)) * 0.05;

      let sepX = 0, sepY = 0, sepCount = 0;
      let alignX = 0, alignY = 0, alignCount = 0;
      let cohX = 0, cohY = 0, cohCount = 0;

      for (const other of allFish) {
        if (other.id === fish.id) continue;
        const dx = other.x - fish.x;
        const dy = other.y - fish.y;
        const dist = Math.sqrt(dx * dx + dy * dy);

        if (dist < SEPARATION_DIST && dist > 0) {
          sepX -= dx / dist;
          sepY -= dy / dist;
          sepCount++;
        }
        if (dist < ALIGNMENT_DIST && other.reactionType === fish.reactionType) {
          alignX += other.vx;
          alignY += other.vy;
          alignCount++;
        }
        if (dist < COHESION_DIST && other.reactionType === fish.reactionType) {
          cohX += other.x;
          cohY += other.y;
          cohCount++;
        }
      }

      if (sepCount > 0) { ax += (sepX / sepCount) * 0.04; ay += (sepY / sepCount) * 0.04; }
      if (alignCount > 0) { ax += (alignX / alignCount - fish.vx) * 0.01; ay += (alignY / alignCount - fish.vy) * 0.01; }
      if (cohCount > 0) {
        ax += (cohX / cohCount - fish.x) * 0.001;
        ay += (cohY / cohCount - fish.y) * 0.001;
      }

      ax += (Math.random() - 0.5) * 0.03;
      ay += (Math.random() - 0.5) * 0.03;

      let nvx = fish.vx + ax;
      let nvy = fish.vy + ay;
      const speed = Math.sqrt(nvx * nvx + nvy * nvy);
      if (speed > MAX_SPEED) { nvx = (nvx / speed) * MAX_SPEED; nvy = (nvy / speed) * MAX_SPEED; }
      if (speed < MIN_SPEED && speed > 0) { nvx = (nvx / speed) * MIN_SPEED; nvy = (nvy / speed) * MIN_SPEED; }

      return {
        ...fish,
        x: clamp(fish.x + nvx, 0, W),
        y: clamp(fish.y + nvy, 0, H),
        vx: nvx,
        vy: nvy,
        wobblePhase: fish.wobblePhase + fish.wobbleSpeed,
      };
    };

    let frame = 0;
    const animate = () => {
      if (!animating) return;
      frame++;
      const W = canvas.width;
      const H = canvas.height;

      ctx.clearRect(0, 0, W, H);
      const grad = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(W, H) / 1.5);
      grad.addColorStop(0, "#0b1437");
      grad.addColorStop(1, "#040810");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      ctx.save();
      ctx.globalAlpha = 0.04;
      for (let i = 0; i < 6; i++) {
        const cx = (W * (i + 1)) / 7 + Math.sin(frame * 0.007 + i) * 30;
        const cy = H * 0.25 + Math.cos(frame * 0.005 + i * 1.2) * 20;
        const r = ctx.createRadialGradient(cx, cy, 0, cx, cy, 60);
        r.addColorStop(0, "rgba(100,180,255,0.8)");
        r.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = r;
        ctx.fillRect(0, 0, W, H);
      }
      ctx.restore();

      fishRef.current = fishRef.current.map((f) => updateFish(f, fishRef.current, W, H));

      for (const fish of fishRef.current) {
        drawFish(fish, frame);
      }

      rafRef.current = requestAnimationFrame(animate);
    };

    rafRef.current = requestAnimationFrame(animate);
    return () => {
      animating = false;
      cancelAnimationFrame(rafRef.current);
    };
  }, []);

  // Emoji bubble spawner (small emoji floats)
  useEffect(() => {
    const interval = setInterval(() => {
      const fish = fishRef.current;
      if (!fish.length) return;
      const idx = Math.floor(Math.random() * fish.length);
      const f = fish[idx];
      if (!f) return;
      const now = Date.now();
      const lastTime = lastEmojiRef.current[f.id] ?? 0;
      if (now - lastTime < 2000) return;
      lastEmojiRef.current[f.id] = now;

      const cfg = REACTION_CONFIG[f.reactionType];
      const id = ++emojiCounterRef.current;
      setEmojis((prev) => [...prev.slice(-30), { id, x: f.x, y: f.y, emoji: cfg.emoji, createdAt: now }]);
    }, 400);
    return () => clearInterval(interval);
  }, []);

  // Social reaction bubble spawner — true per-fish timer, each fish emits every 3-8s independently
  useEffect(() => {
    const fish = fishRef.current;
    if (!fish.length) return;

    // Initialize next-fire timestamps for each fish with staggered starts
    const nextFireAt: Record<number, number> = {};
    fish.forEach((f, idx) => {
      // Stagger initial fire so not all fish emit at once
      const randomDelay = 1000 + ((f.id * 1847 + 937) % 5000) + idx * 200;
      nextFireAt[f.id] = Date.now() + randomDelay;
    });

    const interval = setInterval(() => {
      const now = Date.now();
      const currentFish = fishRef.current;
      if (!currentFish.length) return;

      const newBubbles: SocialBubble[] = [];
      currentFish.forEach((f) => {
        if (now >= (nextFireAt[f.id] ?? 0)) {
          // Emit a bubble for this fish
          const cfg = REACTION_CONFIG[f.reactionType];
          const id = ++bubbleCounterRef.current;
          newBubbles.push({ id, x: f.x, y: f.y, emoji: cfg.emoji, label: cfg.label, color: cfg.color, createdAt: now });
          lastBubbleRef.current[f.id] = now;
          // Schedule next fire: 3-8s from now, randomized per fish
          const nextDelay = 3000 + Math.floor(Math.random() * 5000);
          nextFireAt[f.id] = now + nextDelay;
        }
      });

      if (newBubbles.length > 0) {
        setSocialBubbles((prev) => [...prev.slice(-25), ...newBubbles]);
      }
    }, 200);
    return () => clearInterval(interval);
  }, []);

  // Clean up old emojis
  useEffect(() => {
    const interval = setInterval(() => {
      const now = Date.now();
      setEmojis((prev) => prev.filter((e) => now - e.createdAt < 2000));
    }, 500);
    return () => clearInterval(interval);
  }, []);

  // Clean up old social bubbles
  useEffect(() => {
    const interval = setInterval(() => {
      const now = Date.now();
      setSocialBubbles((prev) => prev.filter((b) => now - b.createdAt < 3500));
    }, 500);
    return () => clearInterval(interval);
  }, []);

  // Hover detection
  const handleMouseMove = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const mx = (e.clientX - rect.left) * scaleX;
    const my = (e.clientY - rect.top) * scaleY;

    let found: Fish | null = null;
    for (const f of fishRef.current) {
      const dist = Math.sqrt((f.x - mx) ** 2 + (f.y - my) ** 2);
      if (dist < f.size * 1.5) { found = f; break; }
    }

    if (found) {
      setHoveredFish({ fish: found, x: e.clientX, y: e.clientY });
    } else {
      setHoveredFish(null);
    }
  }, []);

  const handleMouseLeave = useCallback(() => setHoveredFish(null), []);

  // Canvas size
  const [canvasSize, setCanvasSize] = useState({ w: 900, h: 400 });
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const obs = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.floor(entry.contentRect.width);
      setCanvasSize({ w, h: Math.max(300, Math.min(420, w * 0.44)) });
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const borderStyle = {
    boxShadow: `0 0 24px 4px ${dominantColor}, inset 0 0 40px 8px rgba(0,0,30,0.7)`,
    animation: "tankPulse 3s ease-in-out infinite",
  };

  return (
    <div ref={containerRef} className="relative w-full select-none">
      <style>{`
        @keyframes tankPulse {
          0%, 100% { box-shadow: 0 0 20px 3px ${dominantColor}, inset 0 0 40px 8px rgba(0,0,30,0.7); }
          50% { box-shadow: 0 0 40px 8px ${dominantColor}, inset 0 0 40px 8px rgba(0,0,30,0.7); }
        }
      `}</style>

      <div
        className="relative rounded-2xl overflow-hidden border border-white/10"
        style={borderStyle}
      >
        <canvas
          ref={canvasRef}
          width={canvasSize.w}
          height={canvasSize.h}
          className="w-full block"
          onMouseMove={handleMouseMove}
          onMouseLeave={handleMouseLeave}
          style={{ cursor: hoveredFish ? "pointer" : "default" }}
        />

        {/* Loading overlay */}
        {isLoading && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/30 backdrop-blur-sm z-10">
            <div className="text-white/80 text-sm font-medium">
              Simulating agent {displayed} / 20…
            </div>
            <div className="mt-2 w-48 h-1.5 bg-white/10 rounded-full overflow-hidden">
              <div
                className="h-full bg-accent rounded-full transition-all duration-500"
                style={{ width: `${(displayed / 20) * 100}%` }}
              />
            </div>
          </div>
        )}

        {/* Emoji particles */}
        <div className="absolute inset-0 pointer-events-none z-10">
          <AnimatePresence>
            {emojis.map((e) => (
              <motion.div
                key={e.id}
                initial={{ opacity: 1, y: 0, scale: 1 }}
                animate={{ opacity: 0, y: -55, scale: 1.3 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 1.8, ease: "easeOut" }}
                className="absolute text-lg pointer-events-none"
                style={{
                  left: `${(e.x / canvasSize.w) * 100}%`,
                  top: `${(e.y / canvasSize.h) * 100}%`,
                  transform: "translate(-50%, -50%)",
                }}
              >
                {e.emoji}
              </motion.div>
            ))}
          </AnimatePresence>
        </div>

        {/* Social reaction notification bubbles */}
        <div className="absolute inset-0 pointer-events-none z-20">
          <AnimatePresence>
            {socialBubbles.map((b) => (
              <motion.div
                key={b.id}
                initial={{ opacity: 0, y: 0, scale: 0.7 }}
                animate={{ opacity: 1, y: -70, scale: 1 }}
                exit={{ opacity: 0, y: -100, scale: 0.8 }}
                transition={{ duration: 2.8, ease: [0.22, 1, 0.36, 1] }}
                className="absolute flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-semibold shadow-lg border pointer-events-none"
                style={{
                  left: `${Math.min(88, Math.max(5, (b.x / canvasSize.w) * 100))}%`,
                  top: `${Math.min(85, Math.max(5, (b.y / canvasSize.h) * 100))}%`,
                  transform: "translate(-50%, -50%)",
                  backgroundColor: "rgba(10,15,30,0.88)",
                  borderColor: b.color + "55",
                  color: b.color,
                  backdropFilter: "blur(6px)",
                }}
              >
                <span style={{ fontSize: "14px" }}>{b.emoji}</span>
                <span>{b.label}</span>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      </div>

      {/* Hover tooltip */}
      <AnimatePresence>
        {hoveredFish && (
          <motion.div
            key="tooltip"
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.9 }}
            transition={{ duration: 0.15 }}
            className="fixed z-50 pointer-events-none bg-[hsl(var(--card))] border border-white/15 rounded-xl shadow-2xl p-3 w-64"
            style={{ left: hoveredFish.x + 14, top: hoveredFish.y - 10 }}
          >
            <div className="flex items-center gap-2 mb-1.5">
              <span
                className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                style={{ backgroundColor: REACTION_CONFIG[hoveredFish.fish.reactionType].color }}
              />
              <span className="font-bold text-white text-sm">{hoveredFish.fish.persona.name}</span>
              <span className="text-xs text-muted-foreground">age {hoveredFish.fish.persona.age}</span>
            </div>
            <p className="text-xs text-accent mb-1">{hoveredFish.fish.persona.archetype}</p>
            <p className="text-xs text-muted-foreground mb-2">
              Share prob: <span className="text-white font-semibold">{(hoveredFish.fish.persona.shareProb * 100).toFixed(0)}%</span>
              <span className="ml-2 px-1.5 py-0.5 rounded text-[10px] font-medium" style={{ backgroundColor: REACTION_CONFIG[hoveredFish.fish.reactionType].glow, color: "#fff" }}>
                {REACTION_CONFIG[hoveredFish.fish.reactionType].label}
              </span>
            </p>
            <p className="text-xs text-gray-300 italic leading-relaxed">"{hoveredFish.fish.persona.reaction}"</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
