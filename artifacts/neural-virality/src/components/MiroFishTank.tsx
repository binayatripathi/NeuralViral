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
  const [hoveredFish, setHoveredFish] = useState<{ fish: Fish; x: number; y: number } | null>(null);
  const [muted, setMuted] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const oceanSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const audioStartedRef = useRef(false);
  const emojiCounterRef = useRef(0);
  const lastEmojiRef = useRef<Record<number, number>>({});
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
    if (angerRatio >= 0.25) return "rgba(248,113,113,0.7)"; // red — high anger
    if (positiveRatio >= 0.50) return "rgba(74,222,128,0.6)"; // green — mostly positive
    if (angerRatio >= 0.10 && positiveRatio >= 0.20) return "rgba(251,191,36,0.6)"; // amber — mixed
    return "rgba(99,102,241,0.5)"; // neutral/default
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

      // Glow
      ctx.shadowColor = cfg.glow;
      ctx.shadowBlur = size * 0.8;

      // Body
      ctx.beginPath();
      ctx.ellipse(0, 0, size, size * 0.48, 0, 0, Math.PI * 2);
      ctx.fillStyle = cfg.color;
      ctx.globalAlpha = 0.88;
      ctx.fill();

      // Tail
      ctx.beginPath();
      ctx.moveTo(-size * 0.7, 0);
      ctx.lineTo(-size * 1.25, -size * 0.45);
      ctx.lineTo(-size * 1.25, size * 0.45);
      ctx.closePath();
      ctx.fillStyle = cfg.color;
      ctx.globalAlpha = 0.65;
      ctx.fill();

      // Eye
      ctx.beginPath();
      ctx.arc(size * 0.45, -size * 0.1, size * 0.13, 0, Math.PI * 2);
      ctx.fillStyle = "#000";
      ctx.globalAlpha = 0.9;
      ctx.fill();

      ctx.shadowBlur = 0;
      ctx.globalAlpha = 1;
      ctx.restore();

      // Name label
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

      // Wall avoidance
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

      // Random wander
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

      // Background
      ctx.clearRect(0, 0, W, H);
      const grad = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(W, H) / 1.5);
      grad.addColorStop(0, "#0b1437");
      grad.addColorStop(1, "#040810");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      // Caustic light shimmers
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

      // Update fish
      fishRef.current = fishRef.current.map((f) => updateFish(f, fishRef.current, W, H));

      // Draw fish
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

  // Emoji bubble spawner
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

      // Sound effects (muted by default)
      if (!muted && audioCtxRef.current) {
        playReactionSound(f.reactionType, audioCtxRef.current);
      }
    }, 400);
    return () => clearInterval(interval);
  }, [muted]);

  // Clean up old emojis
  useEffect(() => {
    const interval = setInterval(() => {
      const now = Date.now();
      setEmojis((prev) => prev.filter((e) => now - e.createdAt < 2000));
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

  // Audio: start ambient sound on first user interaction (respects browser autoplay policy)
  // Default is unmuted — sounds play at low volume as soon as AudioContext is unlocked
  const initAudio = useCallback(() => {
    if (audioStartedRef.current) return;
    audioStartedRef.current = true;
    try {
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(ctx.destination);
      gainNodeRef.current = gain;
      createOceanAmbience(ctx, gain);
      // Fade in to target volume based on current muted state
      const targetVolume = muted ? 0 : 0.06;
      const now = ctx.currentTime;
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(targetVolume, now + 2.0);
    } catch { /* audio not available */ }
  }, [muted]);

  // Fade in audio on mount when page becomes visible (triggered on first interaction)
  useEffect(() => {
    const onInteract = () => {
      initAudio();
      window.removeEventListener("click", onInteract);
      window.removeEventListener("keydown", onInteract);
      window.removeEventListener("touchstart", onInteract);
    };
    window.addEventListener("click", onInteract);
    window.addEventListener("keydown", onInteract);
    window.addEventListener("touchstart", onInteract);

    // Fade out and cleanup on unmount
    return () => {
      window.removeEventListener("click", onInteract);
      window.removeEventListener("keydown", onInteract);
      window.removeEventListener("touchstart", onInteract);
      if (gainNodeRef.current && audioCtxRef.current) {
        const now = audioCtxRef.current.currentTime;
        gainNodeRef.current.gain.cancelScheduledValues(now);
        gainNodeRef.current.gain.setValueAtTime(gainNodeRef.current.gain.value, now);
        gainNodeRef.current.gain.linearRampToValueAtTime(0, now + 1.5);
        setTimeout(() => {
          try { audioCtxRef.current?.close(); } catch { /* ignore */ }
          audioCtxRef.current = null;
          gainNodeRef.current = null;
          audioStartedRef.current = false;
        }, 1600);
      }
    };
  }, [initAudio]);

  const toggleMute = useCallback(() => {
    initAudio();
    setMuted((prev) => {
      const nextMuted = !prev;
      if (gainNodeRef.current && audioCtxRef.current) {
        const now = audioCtxRef.current.currentTime;
        gainNodeRef.current.gain.cancelScheduledValues(now);
        gainNodeRef.current.gain.setValueAtTime(gainNodeRef.current.gain.value, now);
        gainNodeRef.current.gain.linearRampToValueAtTime(nextMuted ? 0 : 0.06, now + 1.0);
      }
      return nextMuted;
    });
  }, [initAudio]);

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

        {/* Mute toggle */}
        <button
          onClick={toggleMute}
          className="absolute top-3 right-3 z-20 bg-black/50 border border-white/20 rounded-full w-8 h-8 flex items-center justify-center text-sm hover:bg-white/10 transition-colors"
          title={muted ? "Unmute ocean sounds" : "Mute ocean sounds"}
        >
          {muted ? "🔇" : "🔊"}
        </button>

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

// ─── Audio helpers ──────────────────────────────────────────────────────────

function createOceanAmbience(ctx: AudioContext, destination: GainNode) {
  try {
    // White noise buffer looped to simulate ocean ambience
    const bufferSize = ctx.sampleRate * 4;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * 0.5;
    }

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 400;
    filter.Q.value = 0.5;

    const filter2 = ctx.createBiquadFilter();
    filter2.type = "lowpass";
    filter2.frequency.value = 200;

    const oceanGain = ctx.createGain();
    oceanGain.gain.value = 0.3;

    source.connect(filter);
    filter.connect(filter2);
    filter2.connect(oceanGain);
    oceanGain.connect(destination);
    source.start();
  } catch { /* ignore */ }
}

function playReactionSound(type: ReactionType, ctx: AudioContext) {
  try {
    if (type === "like") {
      // Soft ding — distinct, clear, pleasant
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.connect(g);
      g.connect(ctx.destination);
      osc.frequency.value = 880;
      osc.type = "sine";
      g.gain.setValueAtTime(0.04, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.45);
    } else if (type === "intent_to_buy") {
      // Cash register: two ascending tones — distinct from like
      [660, 880].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.connect(g);
        g.connect(ctx.destination);
        osc.frequency.value = freq;
        osc.type = "triangle";
        const t = ctx.currentTime + i * 0.14;
        g.gain.setValueAtTime(0.05, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
        osc.start(t);
        osc.stop(t + 0.25);
      });
    }
  } catch { /* ignore */ }
}
