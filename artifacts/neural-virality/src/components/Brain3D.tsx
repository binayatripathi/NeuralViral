/**
 * Brain3D — 3D glass + neon brain visualization using React Three Fiber.
 *
 * Renders a procedural glass brain mesh with neon wireframe overlay,
 * glowing region nodes with Billboard glow halos, pulsing synapse connections,
 * and particle halos for high-activation regions. Auto-rotates with drag support.
 */

import React, { useRef, useMemo, Suspense, Component, useState, useEffect, type ReactNode } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls, Line, Billboard } from "@react-three/drei";
import { Line2 } from "three-stdlib";
import * as THREE from "three";

interface BrainRegion {
  name: string;
  score: number;
  category: string;
}

interface Brain3DProps {
  regions: BrainRegion[];
  numVertices?: number;
}

// Score 0-100 → heatmap color (blue=low, green=mid, red=high). Exported as required.
export function scoreToColor(score: number): THREE.Color {
  const t = Math.max(0, Math.min(1, score / 100));
  if (t < 0.5) {
    const r = 0 + t * 2 * 30;
    const g = 60 + t * 2 * 120;
    const b = 200 + t * 2 * (60 - 200);
    return new THREE.Color(r / 255, g / 255, b / 255);
  } else {
    const tt = (t - 0.5) * 2;
    const r = 30 + tt * 190;
    const g = 180 - tt * 140;
    const b = 60 - tt * 20;
    return new THREE.Color(r / 255, g / 255, b / 255);
  }
}

// CSS string version for the WebGL-unavailable fallback
function scoreToColorCss(score: number): string {
  const t = Math.max(0, Math.min(1, score / 100));
  if (t < 0.5) {
    const r = Math.round(0 + t * 2 * 30);
    const g = Math.round(60 + t * 2 * 120);
    const b = Math.round(200 + t * 2 * (60 - 200));
    return `rgb(${r},${g},${b})`;
  } else {
    const tt = (t - 0.5) * 2;
    const r = Math.round(30 + tt * 190);
    const g = Math.round(180 - tt * 140);
    const b = Math.round(60 - tt * 20);
    return `rgb(${r},${g},${b})`;
  }
}

// Approximate 3D anatomical positions, normalized to radius ~1.2
const REGION_3D_COORDS: Record<string, [number, number, number]> = {
  "Prefrontal Cortex":  [0.0,  0.55,  0.85],
  "Insula":             [-0.65, 0.1,  0.2],
  "Nucleus Accumbens":  [-0.25, -0.15, 0.45],
  "Hippocampus":        [-0.5, -0.45, -0.2],
  "Amygdala":           [-0.55, -0.38, 0.1],
  "Superior Temporal":  [-0.85, -0.05, -0.2],
  "Fusiform Gyrus":     [-0.5, -0.58, -0.55],
  "V1/V2 Visual":       [0.0,  0.15, -1.0],
  "Visual Cortex":      [0.0,  0.15, -1.0],
};

// Synapse connections between anatomically adjacent regions
const SYNAPSE_PAIRS: [string, string][] = [
  ["Prefrontal Cortex", "Nucleus Accumbens"],
  ["Prefrontal Cortex", "Insula"],
  ["Nucleus Accumbens", "Amygdala"],
  ["Amygdala", "Hippocampus"],
  ["Hippocampus", "Fusiform Gyrus"],
  ["Fusiform Gyrus", "V1/V2 Visual"],
  ["V1/V2 Visual", "Visual Cortex"],
  ["Superior Temporal", "Insula"],
  ["Superior Temporal", "Amygdala"],
  ["Insula", "Amygdala"],
];

// ── Realistic brain lobes using elongated, asymmetric, deformed geometry ──────
// The brain is composed of 7 lobes approximating real neuroanatomy:
//   - Frontal (large, anterior-superior)
//   - Parietal (posterior-superior)
//   - Occipital (posterior pole, smaller)
//   - Left temporal (left lateral, inferior)
//   - Right temporal (right lateral, inferior, slightly smaller for asymmetry)
//   - Left cerebellum (posterior-inferior)
//   - Right cerebellum (posterior-inferior)
// Each lobe uses an IcosahedronGeometry with vertex displacement to fake sulci wrinkles.

function DisplacedBrainLobe({
  position,
  scale,
  glassMat,
  wireMat,
  seed,
  detail = 3,
}: {
  position: [number, number, number];
  scale: [number, number, number];
  glassMat: THREE.Material;
  wireMat: THREE.Material;
  seed: number;
  detail?: number;
}) {
  const geo = useMemo(() => {
    const g = new THREE.IcosahedronGeometry(1, detail);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    // Displace vertices to simulate sulci ridges — deterministic using seed
    for (let i = 0; i < arr.length; i += 3) {
      const x = arr[i], y = arr[i + 1], z = arr[i + 2];
      // Multi-frequency sine noise to create folded surface look
      const noise =
        Math.sin(x * 4.1 + seed) * 0.08 +
        Math.sin(y * 5.3 + seed * 1.7) * 0.06 +
        Math.sin(z * 3.7 + seed * 0.9) * 0.07 +
        Math.sin((x + y) * 6.2 + seed * 2.3) * 0.04 +
        Math.sin((y + z) * 4.8 + seed * 1.1) * 0.05;
      const len = Math.sqrt(x * x + y * y + z * z) || 1;
      arr[i]     = x + (x / len) * noise;
      arr[i + 1] = y + (y / len) * noise;
      arr[i + 2] = z + (z / len) * noise;
    }
    pos.needsUpdate = true;
    g.computeVertexNormals();
    return g;
  }, [seed, detail]);

  return (
    <group position={position} scale={scale}>
      <mesh geometry={geo} material={glassMat} />
      <mesh geometry={geo} material={wireMat} scale={1.012} />
    </group>
  );
}

// ── Glass brain — realistic multi-lobe brain silhouette ────────────────────────
function GlassBrain() {
  const glassMat = useMemo(() => new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0x88ccff),
    emissive: new THREE.Color(0x0033aa),
    emissiveIntensity: 0.08,
    transparent: true,
    opacity: 0.20,
    roughness: 0.15,
    metalness: 0.0,
    transmission: 0.65,
    thickness: 1.2,
    side: THREE.DoubleSide,
  }), []);

  const wireMat = useMemo(() => new THREE.MeshBasicMaterial({
    color: new THREE.Color(0x00ffff),
    wireframe: true,
    transparent: true,
    opacity: 0.07,
  }), []);

  // Brain lobes: [position, scale, seed]
  // Frontal lobe — large, elongated anterior-superiorly
  // Parietal lobe — posterior-superior
  // Occipital lobe — small posterior pole
  // Temporal lobes — bilateral, slightly asymmetric
  // Cerebellum halves — posterior-inferior, smaller
  const lobes: { position: [number, number, number]; scale: [number, number, number]; seed: number }[] = [
    // Frontal lobe (dominant, large, slightly taller than wide)
    { position: [0.0,  0.28,  0.38],  scale: [0.92, 0.88, 0.80], seed: 1.2 },
    // Parietal lobe (posterior-superior, overlaps frontal)
    { position: [0.0,  0.30, -0.18],  scale: [0.82, 0.78, 0.72], seed: 3.5 },
    // Occipital lobe (small posterior knob)
    { position: [0.0,  0.05, -0.88],  scale: [0.60, 0.56, 0.52], seed: 6.1 },
    // Left temporal lobe (asymmetric — slightly larger)
    { position: [-0.80, -0.18, 0.05], scale: [0.52, 0.46, 0.66], seed: 2.3 },
    // Right temporal lobe (slightly smaller for anatomical asymmetry)
    { position: [ 0.75, -0.18, 0.05], scale: [0.48, 0.44, 0.62], seed: 4.7 },
    // Left cerebellum
    { position: [-0.32, -0.50, -0.58], scale: [0.42, 0.36, 0.40], seed: 7.8 },
    // Right cerebellum
    { position: [ 0.32, -0.50, -0.58], scale: [0.42, 0.36, 0.40], seed: 9.2 },
    // Brain stem (small cylinder-like blob at base)
    { position: [0.0, -0.62, -0.12],  scale: [0.22, 0.32, 0.20], seed: 5.4 },
  ];

  return (
    <group>
      {lobes.map((lobe, i) => (
        <DisplacedBrainLobe
          key={i}
          position={lobe.position}
          scale={lobe.scale}
          glassMat={glassMat}
          wireMat={wireMat}
          seed={lobe.seed}
          detail={i < 3 ? 3 : 2}
        />
      ))}
    </group>
  );
}

// ── Per-node Billboard glow sprite ────────────────────────────────────────────
function NodeGlowSprite({ color, intensity }: { color: THREE.Color; intensity: number }) {
  const spriteMat = useMemo(() => new THREE.SpriteMaterial({
    color,
    transparent: true,
    opacity: intensity * 0.35,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }), [color, intensity]);

  return (
    <Billboard>
      <sprite material={spriteMat} scale={0.28} />
    </Billboard>
  );
}

// ── Single region node ────────────────────────────────────────────────────────
function RegionNode({ position, score }: { position: [number, number, number]; score: number }) {
  const meshRef = useRef<THREE.Mesh>(null);
  const color = useMemo(() => scoreToColor(score), [score]);
  const baseIntensity = 0.6 + (score / 100) * 1.2;

  useFrame(({ clock }) => {
    if (meshRef.current) {
      const mat = meshRef.current.material as THREE.MeshStandardMaterial;
      mat.emissiveIntensity = baseIntensity + Math.sin(clock.elapsedTime * 2.0 + score) * 0.3;
    }
  });

  return (
    <group position={position}>
      <mesh ref={meshRef}>
        <sphereGeometry args={[0.06, 16, 16]} />
        <meshStandardMaterial
          color={color}
          emissive={color}
          emissiveIntensity={baseIntensity}
          roughness={0.1}
          metalness={0.3}
        />
      </mesh>
      <NodeGlowSprite color={color} intensity={score / 100} />
    </group>
  );
}

// ── Synapse connection line ───────────────────────────────────────────────────
function SynapseConnection({
  start, end, scoreA, scoreB,
}: {
  start: [number, number, number];
  end: [number, number, number];
  scoreA: number;
  scoreB: number;
}) {
  const avgScore = (scoreA + scoreB) / 2;
  const color = useMemo(() => scoreToColor(avgScore), [avgScore]);
  const lineRef = useRef<Line2>(null);

  useFrame(({ clock }) => {
    const line = lineRef.current;
    if (line?.material && "opacity" in line.material) {
      (line.material as THREE.Material & { opacity: number }).opacity =
        Math.sin(clock.elapsedTime * 1.5 + avgScore * 0.05) * 0.15 + 0.35;
    }
  });

  return (
    <Line
      ref={lineRef}
      points={[start, end]}
      color={color}
      lineWidth={1}
      transparent
      opacity={0.3}
    />
  );
}

// ── Particle halo for high-activation regions ─────────────────────────────────
function ParticleHalo({ position, score }: { position: [number, number, number]; score: number }) {
  const count = 28;
  const color = useMemo(() => scoreToColor(score), [score]);
  const particlesRef = useRef<THREE.Points>(null);

  const { positions, speeds, phases } = useMemo(() => {
    const pos = new Float32Array(count * 3);
    const spd = new Float32Array(count);
    const phs = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI;
      const r = 0.08 + Math.random() * 0.07;
      pos[i * 3]     = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      pos[i * 3 + 2] = r * Math.cos(phi);
      spd[i] = 0.3 + Math.random() * 0.5;
      phs[i] = Math.random() * Math.PI * 2;
    }
    return { positions: pos, speeds: spd, phases: phs };
  }, []);

  useFrame(({ clock }) => {
    if (!particlesRef.current) return;
    const geo = particlesRef.current.geometry;
    const pos = geo.attributes.position.array as Float32Array;
    const t = clock.elapsedTime;
    for (let i = 0; i < count; i++) {
      const theta = phases[i] + t * speeds[i];
      const phi = phases[i] * 0.7 + t * speeds[i] * 0.6;
      const r = 0.08 + (Math.sin(t * speeds[i] + phases[i]) * 0.5 + 0.5) * 0.1;
      pos[i * 3]     = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      pos[i * 3 + 2] = r * Math.cos(phi);
    }
    geo.attributes.position.needsUpdate = true;
  });

  return (
    <group position={position}>
      <points ref={particlesRef}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        </bufferGeometry>
        <pointsMaterial
          color={color}
          size={0.018}
          transparent
          opacity={0.7}
          sizeAttenuation
        />
      </points>
    </group>
  );
}

// ── Main scene ────────────────────────────────────────────────────────────────
function BrainScene({ regions }: { regions: BrainRegion[] }) {
  // Build score lookup
  const scoreMap = useMemo(() => {
    const m: Record<string, number> = {};
    for (const r of regions) {
      m[r.name] = r.score;
      if (r.name === "Visual Cortex") m["V1/V2 Visual"] = r.score;
      if (r.name === "V1/V2 Visual") m["Visual Cortex"] = r.score;
    }
    return m;
  }, [regions]);

  // Resolve region nodes that have coords
  const resolvedNodes = useMemo(() => {
    const used = new Set<string>();
    const nodes: { name: string; position: [number, number, number]; score: number }[] = [];
    for (const [name, pos] of Object.entries(REGION_3D_COORDS)) {
      if (used.has(name)) continue;
      const score =
        scoreMap[name] ??
        Object.entries(scoreMap).find(([k]) => k.includes(name.split(" ")[0]))?.[1] ??
        0;
      if (score > 0 || regions.some(r => r.name === name)) {
        nodes.push({ name, position: pos, score });
        used.add(name);
        if (name === "V1/V2 Visual") used.add("Visual Cortex");
        if (name === "Visual Cortex") used.add("V1/V2 Visual");
      }
    }
    return nodes;
  }, [scoreMap, regions]);

  // Build synapse connections
  const synapses = useMemo(() => {
    const nodeMap: Record<string, [number, number, number]> = {};
    for (const n of resolvedNodes) nodeMap[n.name] = n.position;
    if (nodeMap["V1/V2 Visual"] && !nodeMap["Visual Cortex"]) nodeMap["Visual Cortex"] = nodeMap["V1/V2 Visual"];
    if (nodeMap["Visual Cortex"] && !nodeMap["V1/V2 Visual"]) nodeMap["V1/V2 Visual"] = nodeMap["Visual Cortex"];

    return SYNAPSE_PAIRS.flatMap(([a, b]) => {
      const posA = nodeMap[a];
      const posB = nodeMap[b];
      if (!posA || !posB) return [];
      const sA = scoreMap[a] ?? 0;
      const sB = scoreMap[b] ?? 0;
      if (sA === 0 && sB === 0) return [];
      return [{ start: posA, end: posB, scoreA: sA, scoreB: sB, key: `${a}-${b}` }];
    });
  }, [resolvedNodes, scoreMap]);

  return (
    <group>
      <ambientLight intensity={0.5} />
      <pointLight position={[3, 3, 3]} intensity={1.2} color="#ffffff" />
      <pointLight position={[-3, -2, -3]} intensity={0.6} color="#4488ff" />
      <pointLight position={[0, -4, 0]} intensity={0.4} color="#ff6644" />

      <GlassBrain />

      {resolvedNodes.map((n) => (
        <RegionNode key={n.name} position={n.position} score={n.score} />
      ))}

      {synapses.map((s) => (
        <SynapseConnection key={s.key} start={s.start} end={s.end} scoreA={s.scoreA} scoreB={s.scoreB} />
      ))}

      {resolvedNodes.filter(n => n.score >= 65).map((n) => (
        <ParticleHalo key={`halo-${n.name}`} position={n.position} score={n.score} />
      ))}
    </group>
  );
}

// ── Loading fallback ──────────────────────────────────────────────────────────
function BrainFallback() {
  return (
    <div className="flex items-center justify-center h-full w-full">
      <div className="flex flex-col items-center gap-2">
        <div className="w-8 h-8 rounded-full border-2 border-cyan-400 border-t-transparent animate-spin" />
        <span className="text-xs text-muted-foreground">Loading 3D view…</span>
      </div>
    </div>
  );
}

function WebGLFallback({ regions }: { regions: BrainRegion[] }) {
  return (
    <div className="flex flex-col items-center justify-center h-full w-full gap-3 text-center px-4">
      <div className="text-2xl opacity-30">🧠</div>
      <p className="text-xs text-muted-foreground">
        3D brain visualization unavailable in this environment.
      </p>
      <div className="flex flex-wrap gap-1 justify-center max-w-xs">
        {regions.slice(0, 6).map(r => {
          const color = scoreToColorCss(r.score);
          return (
            <span
              key={r.name}
              className="text-[10px] px-2 py-0.5 rounded-full border border-white/10"
              style={{ color, borderColor: color + "44" }}
            >
              {r.name}: {Math.round(r.score)}
            </span>
          );
        })}
      </div>
    </div>
  );
}

// ── Error boundary for WebGL failures ────────────────────────────────────────
interface ErrorBoundaryState { hasError: boolean }
class WebGLErrorBoundary extends Component<
  { children: ReactNode; fallback: ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: ReactNode; fallback: ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() { return { hasError: true }; }
  componentDidCatch() {}
  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

// ── WebGL capability detection ────────────────────────────────────────────────
function isWebGLAvailable(): boolean {
  try {
    const canvas = document.createElement("canvas");
    return !!(
      window.WebGLRenderingContext &&
      (canvas.getContext("webgl") || canvas.getContext("experimental-webgl"))
    );
  } catch {
    return false;
  }
}

// ── Public component ──────────────────────────────────────────────────────────
export function Brain3D({ regions, numVertices }: Brain3DProps) {
  const [webglAvailable, setWebglAvailable] = useState<boolean | null>(null);

  useEffect(() => {
    setWebglAvailable(isWebGLAvailable());
  }, []);

  return (
    <div className="relative">
      <div style={{ height: 300 }} className="w-full rounded-lg overflow-hidden">
        {webglAvailable === null ? (
          <BrainFallback />
        ) : !webglAvailable ? (
          <WebGLFallback regions={regions} />
        ) : (
          <WebGLErrorBoundary fallback={<WebGLFallback regions={regions} />}>
            <Suspense fallback={<BrainFallback />}>
              <Canvas
                camera={{ position: [0, 0.5, 3.2], fov: 45 }}
                style={{ background: "transparent" }}
                gl={{ alpha: true, antialias: true, failIfMajorPerformanceCaveat: false }}
                onCreated={({ gl }) => {
                  gl.setClearAlpha(0);
                }}
              >
                <BrainScene regions={regions} />
                <OrbitControls
                  enablePan={false}
                  enableZoom={false}
                  autoRotate
                  autoRotateSpeed={0.6}
                  dampingFactor={0.1}
                  enableDamping
                />
              </Canvas>
            </Suspense>
          </WebGLErrorBoundary>
        )}
      </div>

      {/* Gradient legend */}
      <div className="mt-2 flex items-center gap-2">
        <span className="text-xs text-muted-foreground">0</span>
        <div
          className="h-2 flex-1 rounded-full"
          style={{
            background: "linear-gradient(to right, rgb(0,60,200), rgb(30,180,60), rgb(220,40,40))",
          }}
        />
        <span className="text-xs text-muted-foreground">100</span>
      </div>
      {numVertices != null && numVertices > 0 && (
        <p className="mt-1.5 text-[10px] text-muted-foreground text-center">
          Derived from {numVertices.toLocaleString()} cortical vertices (TRIBE v2 GPU prediction)
        </p>
      )}
    </div>
  );
}
