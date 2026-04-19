/**
 * CorticalBrainMap — TRIBE v2-style cortical activation visual.
 *
 * Approach (chosen over a 3D mesh): a high-fidelity SVG cortex with
 * per-view anatomical line work (gyrus/sulcus stylization) for three
 * standard angles — lateral, medial, dorsal. Region "hotspots" are
 * radial-gradient overlays placed at anatomically-plausible anchor
 * points. Each region is tinted by an additive blend of three modality
 * channels — text (red), audio (green), video (blue) — mirroring
 * Meta's TRIBE v2 demo (https://aidemos.atmeta.com/tribev2) which tints
 * each cortical region by which modality is driving its response. We
 * avoid react-three-fiber and a multi-MB inflated-mesh asset to keep
 * the bundle small and to guarantee that the map renders on devices
 * without WebGL.
 *
 * Modality channels: when TRIBE emits per-modality curves
 * (`activationCurveByModality`), we sample them directly. Otherwise we
 * approximate the split client-side from anatomical priors
 * (`MODALITY_AFFINITY`) gated by the upload's actual modality presence
 * — e.g. a text-only ad never lights up the audio (green) channel.
 *
 * Time-synced playback: the parent passes either a `currentTime`
 * (driven by an external <video>) or lets this component drive its own
 * clock with built-in Play/Pause + scrubber. Per-second activation
 * arrays from `activationCurve.regions[name]` (or
 * `activationCurveByModality.regions[name].{text,audio,video}`) are
 * linearly interpolated to the requested time.
 *
 * Static fallback: when both curves are absent on older simulations,
 * the same component renders using the per-region scores with playback
 * controls hidden.
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Play, Pause, RotateCcw } from "lucide-react";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface BrainRegionScore {
  name: string;
  score: number;
  category?: string;
}

export interface ActivationCurve {
  duration_s: number;
  regions: Record<string, number[]>;
}

export interface ActivationCurveByModality {
  duration_s: number;
  regions: Record<string, { text?: number[]; audio?: number[]; video?: number[] }>;
}

export type UploadModality = "text" | "audio" | "video" | "image" | "unknown";

interface CorticalBrainMapProps {
  regions: BrainRegionScore[];
  activationCurve?: ActivationCurve | null;
  /**
   * Per-modality activation channels (text/audio/video). When supplied,
   * each region's color is the additive blend of its three channels
   * (R=text, G=audio, B=video) instead of a single hot colormap.
   */
  activationCurveByModality?: ActivationCurveByModality | null;
  /**
   * The uploaded ad's content type. Used to approximate per-modality
   * channels client-side when TRIBE didn't emit per-modality curves —
   * e.g. a "text" upload only lights up the text (red) channel.
   */
  uploadModality?: UploadModality;
  /**
   * External time controller (seconds). When provided, this overrides
   * the component's internal clock — used to sync the brain to a video
   * player's `currentTime`.
   */
  currentTime?: number;
  /** Suppress the built-in play/pause/scrubber UI. */
  hideControls?: boolean;
}

type ViewMode = "lateral" | "medial" | "dorsal";

// ─── Per-modality channel colors & region affinities ────────────────────────
// Channels map to distinct hues so the additive blend is legible:
//   text  → red   (R), audio → green (G), video → blue  (B).
// Mirrors Meta's TRIBE v2 demo, which tints each cortical region by which
// modality is driving its response.
const MODALITY_RGB = {
  text:  { r: 255, g: 70,  b: 90  },
  audio: { r: 90,  g: 230, b: 120 },
  video: { r: 90,  g: 150, b: 255 },
} as const;

// Anatomical priors used to approximate per-modality contribution when
// TRIBE doesn't emit per-modality curves. Values are unnormalized affinity
// weights (0..1); we scale them by what the upload actually contains so
// e.g. a text-only ad never lights up the audio (green) channel.
const MODALITY_AFFINITY: Record<string, { text: number; audio: number; video: number }> = {
  "Visual Cortex":     { text: 0.05, audio: 0.0,  video: 1.0  },
  "V1/V2 Visual":      { text: 0.05, audio: 0.0,  video: 1.0  },
  "Fusiform Gyrus":    { text: 0.10, audio: 0.0,  video: 0.9  },
  "Superior Temporal": { text: 0.20, audio: 1.0,  video: 0.10 },
  "Auditory Cortex":   { text: 0.10, audio: 1.0,  video: 0.05 },
  "Language":          { text: 1.0,  audio: 0.5,  video: 0.10 },
  "Language Network":  { text: 1.0,  audio: 0.5,  video: 0.10 },
  "Prefrontal Cortex": { text: 0.7,  audio: 0.5,  video: 0.5  },
  "Insula":            { text: 0.4,  audio: 0.5,  video: 0.6  },
  "Hippocampus":       { text: 0.5,  audio: 0.4,  video: 0.6  },
  "Amygdala":          { text: 0.3,  audio: 0.5,  video: 0.7  },
  "Nucleus Accumbens": { text: 0.4,  audio: 0.5,  video: 0.7  },
};

function uploadModalityPresence(
  modality: UploadModality | undefined,
): { text: number; audio: number; video: number } {
  switch (modality) {
    case "text":  return { text: 1.0, audio: 0.0, video: 0.0 };
    case "audio": return { text: 0.0, audio: 1.0, video: 0.0 };
    case "image": return { text: 0.0, audio: 0.0, video: 1.0 };
    case "video": return { text: 0.4, audio: 0.7, video: 1.0 };
    default:      return { text: 0.6, audio: 0.6, video: 0.8 };
  }
}

interface ModalityIntensity { text: number; audio: number; video: number; }

function approxModalitySplit(
  name: string,
  intensity: number,
  presence: { text: number; audio: number; video: number },
): ModalityIntensity {
  const aff = MODALITY_AFFINITY[name];
  if (!aff) {
    // Unknown region → split proportionally to upload presence only.
    const sum = Math.max(1e-6, presence.text + presence.audio + presence.video);
    return {
      text:  intensity * (presence.text  / sum),
      audio: intensity * (presence.audio / sum),
      video: intensity * (presence.video / sum),
    };
  }
  const wt = aff.text  * presence.text;
  const wa = aff.audio * presence.audio;
  const wv = aff.video * presence.video;
  const sum = wt + wa + wv;
  if (sum <= 1e-6) return { text: 0, audio: 0, video: 0 };
  return {
    text:  intensity * (wt / sum),
    audio: intensity * (wa / sum),
    video: intensity * (wv / sum),
  };
}

function modalityBlendCss(m: ModalityIntensity, alpha = 1): string {
  // Additive blend across the three modality hues, normalized so a fully
  // saturated single channel still reaches its hue's brightness.
  const r = Math.min(255, Math.round(
    m.text * MODALITY_RGB.text.r + m.audio * MODALITY_RGB.audio.r + m.video * MODALITY_RGB.video.r,
  ));
  const g = Math.min(255, Math.round(
    m.text * MODALITY_RGB.text.g + m.audio * MODALITY_RGB.audio.g + m.video * MODALITY_RGB.video.g,
  ));
  const b = Math.min(255, Math.round(
    m.text * MODALITY_RGB.text.b + m.audio * MODALITY_RGB.audio.b + m.video * MODALITY_RGB.video.b,
  ));
  return `rgba(${r},${g},${b},${alpha})`;
}

function findModalityChannels(
  name: string,
  byModality: ActivationCurveByModality["regions"] | undefined,
): { text?: number[]; audio?: number[]; video?: number[] } | null {
  if (!byModality) return null;
  if (byModality[name]) return byModality[name];
  const lcName = name.toLowerCase();
  const firstTok = lcName.split(/[\s/]+/)[0];
  for (const [k, v] of Object.entries(byModality)) {
    const lk = k.toLowerCase();
    if (lk === lcName) return v;
    if (lk.startsWith(firstTok) || lcName.startsWith(lk.split(/[\s/]+/)[0])) return v;
  }
  return null;
}

// ─── Region anchor geometry per view ─────────────────────────────────────────
// Coordinates target a 400x300 viewBox. Each region has anchors per view; some
// regions are deep / medial and have no useful lateral anchor — flagged as
// `null` so we don't paint nonsense.

interface Anchor { cx: number; cy: number; r: number; }

const REGION_ANCHORS: Record<string, Partial<Record<ViewMode, Anchor>>> = {
  // ── Visual / occipital ────────────────────────────────────────────────────
  "Visual Cortex":     { lateral: { cx: 360, cy: 175, r: 30 }, medial: { cx: 60,  cy: 175, r: 28 }, dorsal: { cx: 200, cy: 240, r: 30 } },
  "V1/V2 Visual":      { lateral: { cx: 360, cy: 175, r: 30 }, medial: { cx: 60,  cy: 175, r: 28 }, dorsal: { cx: 200, cy: 240, r: 30 } },
  // ── Fusiform / inferior temporal ──────────────────────────────────────────
  "Fusiform Gyrus":    { lateral: { cx: 320, cy: 220, r: 24 }, medial: { cx: 110, cy: 220, r: 22 } },
  // ── Auditory / superior temporal ──────────────────────────────────────────
  "Superior Temporal": { lateral: { cx: 235, cy: 215, r: 30 }, medial: { cx: 195, cy: 215, r: 24 } },
  "Auditory Cortex":   { lateral: { cx: 235, cy: 215, r: 30 }, medial: { cx: 195, cy: 215, r: 24 } },
  // ── Language (broca-ish) ──────────────────────────────────────────────────
  "Language":          { lateral: { cx: 130, cy: 175, r: 24 }, dorsal: { cx: 140, cy: 130, r: 22 } },
  "Language Network":  { lateral: { cx: 130, cy: 175, r: 24 }, dorsal: { cx: 140, cy: 130, r: 22 } },
  // ── Prefrontal cortex ─────────────────────────────────────────────────────
  "Prefrontal Cortex": { lateral: { cx: 75,  cy: 130, r: 38 }, medial: { cx: 320, cy: 130, r: 34 }, dorsal: { cx: 200, cy: 75,  r: 42 } },
  // ── Insula (deep, project to lateral via opercular cover) ────────────────
  "Insula":            { lateral: { cx: 195, cy: 165, r: 18 } },
  // ── Subcortical / medial-only ─────────────────────────────────────────────
  "Hippocampus":       { medial: { cx: 175, cy: 195, r: 22 } },
  "Amygdala":          { medial: { cx: 200, cy: 215, r: 16 } },
  "Nucleus Accumbens": { medial: { cx: 235, cy: 165, r: 14 } },
};

// ─── Cortex outlines per view ────────────────────────────────────────────────
function CortexOutline({ view }: { view: ViewMode }) {
  const stroke = "rgba(255,255,255,0.45)";
  const sulcus = "rgba(255,255,255,0.18)";
  if (view === "lateral") {
    return (
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path
          d="M 80 260 C 40 260 20 220 20 180 C 20 120 40 80 80 60 C 110 44 150 38 195 38 C 250 38 300 55 340 88 C 370 112 390 145 390 175 C 390 210 370 240 340 255 C 310 270 280 275 250 275 C 220 275 195 268 175 260 C 155 252 130 260 105 260 Z"
          stroke={stroke} strokeWidth={1.6}
        />
        {/* Brainstem */}
        <path d="M 200 270 C 198 285 200 295 210 298 C 222 300 232 295 232 282" stroke={stroke} strokeWidth={1.3} />
        {/* Cerebellum hint */}
        <path d="M 312 245 C 330 252 350 252 358 245" stroke={stroke} strokeWidth={1} opacity={0.6} />
        {/* Major sulci — subtle gyration lines */}
        <path d="M 220 50 C 215 95 208 135 198 165" stroke={sulcus} strokeWidth={1.2} />
        <path d="M 100 165 C 150 158 200 152 245 152" stroke={sulcus} strokeWidth={1.2} />
        <path d="M 60 110 C 110 100 160 95 210 90"   stroke={sulcus} strokeWidth={0.9} />
        <path d="M 80 200 C 130 195 180 192 230 195" stroke={sulcus} strokeWidth={0.9} />
        <path d="M 280 80 C 295 110 308 145 320 175" stroke={sulcus} strokeWidth={0.9} />
        <path d="M 295 200 C 320 205 345 210 365 215" stroke={sulcus} strokeWidth={0.9} />
        <path d="M 50 150 C 60 165 75 175 95 178"    stroke={sulcus} strokeWidth={0.7} />
      </g>
    );
  }
  if (view === "medial") {
    // Mirror of lateral with corpus callosum and brainstem visible.
    return (
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path
          d="M 320 260 C 360 260 380 220 380 180 C 380 120 360 80 320 60 C 290 44 250 38 205 38 C 150 38 100 55 60 88 C 30 112 10 145 10 175 C 10 210 30 240 60 255 C 90 270 120 275 150 275 C 180 275 205 268 225 260 C 245 252 270 260 295 260 Z"
          stroke={stroke} strokeWidth={1.6}
        />
        {/* Corpus callosum (medial-only landmark) */}
        <path d="M 110 150 C 150 110 250 110 290 150 C 295 165 290 175 280 178 C 230 175 170 175 120 178 C 110 175 105 165 110 150 Z"
          stroke={sulcus} strokeWidth={1.1} />
        {/* Brainstem + cerebellum */}
        <path d="M 200 200 C 195 235 200 270 210 290 C 218 295 230 295 240 285" stroke={stroke} strokeWidth={1.3} />
        <path d="M 40 240 C 30 230 25 215 30 200 C 50 200 70 215 75 232" stroke={sulcus} strokeWidth={0.9} />
        {/* Calcarine sulcus (medial occipital) */}
        <path d="M 80 175 C 50 178 35 185 25 200" stroke={sulcus} strokeWidth={1.2} />
        {/* Cingulate */}
        <path d="M 100 130 C 150 100 250 100 300 130" stroke={sulcus} strokeWidth={0.9} />
        {/* Hippocampal arch */}
        <path d="M 145 220 C 170 200 220 195 245 215" stroke={sulcus} strokeWidth={0.9} />
      </g>
    );
  }
  // dorsal
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      {/* Top-down: two hemispheres divided by interhemispheric fissure */}
      <path
        d="M 200 30 C 110 30 50 90 50 160 C 50 220 100 270 200 270 C 300 270 350 220 350 160 C 350 90 290 30 200 30 Z"
        stroke={stroke} strokeWidth={1.6}
      />
      {/* Interhemispheric fissure */}
      <path d="M 200 30 L 200 270" stroke={stroke} strokeWidth={1.1} strokeDasharray="3 3" />
      {/* Central sulcus per hemisphere */}
      <path d="M 90  130 C 130 130 165 130 195 130" stroke={sulcus} strokeWidth={1.1} />
      <path d="M 205 130 C 235 130 270 130 310 130" stroke={sulcus} strokeWidth={1.1} />
      {/* Frontal gyration */}
      <path d="M 80  90 C 120 80 160 78 190 85"  stroke={sulcus} strokeWidth={0.8} />
      <path d="M 210 85 C 240 78 280 80 320 90"  stroke={sulcus} strokeWidth={0.8} />
      {/* Parieto-occipital hints */}
      <path d="M 90  200 C 130 195 165 195 195 200" stroke={sulcus} strokeWidth={0.8} />
      <path d="M 205 200 C 235 195 270 195 310 200" stroke={sulcus} strokeWidth={0.8} />
      <path d="M 110 240 C 150 245 175 245 195 245" stroke={sulcus} strokeWidth={0.7} />
      <path d="M 205 245 C 225 245 250 245 290 240" stroke={sulcus} strokeWidth={0.7} />
    </g>
  );
}

// ─── Region matching helpers ─────────────────────────────────────────────────
function findCurveSeries(name: string, regions: Record<string, number[]> | undefined): number[] | null {
  if (!regions) return null;
  if (regions[name]) return regions[name];
  // Loose match — first token (e.g. "Visual" matches "Visual Cortex").
  const lcName = name.toLowerCase();
  const firstTok = lcName.split(/[\s/]+/)[0];
  for (const [k, v] of Object.entries(regions)) {
    const lk = k.toLowerCase();
    if (lk === lcName) return v;
    if (lk.startsWith(firstTok) || lcName.startsWith(lk.split(/[\s/]+/)[0])) {
      return v;
    }
  }
  return null;
}

function sampleCurve(series: number[], t: number): number {
  if (series.length === 0) return 0;
  if (series.length === 1) return series[0];
  const idx = Math.max(0, Math.min(series.length - 1, t));
  const i0 = Math.floor(idx);
  const i1 = Math.min(series.length - 1, i0 + 1);
  const k = idx - i0;
  return series[i0] * (1 - k) + series[i1] * k;
}

// ─── Main component ──────────────────────────────────────────────────────────

export function CorticalBrainMap({
  regions,
  activationCurve,
  activationCurveByModality,
  uploadModality,
  currentTime,
  hideControls,
}: CorticalBrainMapProps) {
  const [view, setView] = useState<ViewMode>("lateral");
  const hasCurve = !!activationCurve && Object.keys(activationCurve.regions ?? {}).length > 0;
  const hasModalityCurve =
    !!activationCurveByModality &&
    Object.keys(activationCurveByModality.regions ?? {}).length > 0;
  // Drive playback off whichever curve we have. When only the per-modality
  // curve is present, derive duration from the longest modality channel.
  const duration = hasCurve
    ? Math.max(1, Number(activationCurve!.duration_s) ||
        Math.max(0, ...Object.values(activationCurve!.regions).map((s) => s.length)))
    : hasModalityCurve
    ? Math.max(1, Number(activationCurveByModality!.duration_s) ||
        Math.max(
          0,
          ...Object.values(activationCurveByModality!.regions).flatMap((ch) => [
            ch.text?.length ?? 0,
            ch.audio?.length ?? 0,
            ch.video?.length ?? 0,
          ]),
        ))
    : 0;
  const hasAnyTimeline = hasCurve || hasModalityCurve;

  // Internal clock — used when no external `currentTime` is supplied.
  const [playing, setPlaying] = useState(false);
  const [internalTime, setInternalTime] = useState(0);
  const rafRef = useRef<number | null>(null);
  const lastTickRef = useRef<number>(0);

  const externallyControlled = typeof currentTime === "number";
  const time = externallyControlled
    ? Math.max(0, Math.min(duration || 0, currentTime!))
    : internalTime;

  useEffect(() => {
    if (externallyControlled || !playing || !hasAnyTimeline) return;
    lastTickRef.current = performance.now();
    const tick = (now: number) => {
      const dt = (now - lastTickRef.current) / 1000;
      lastTickRef.current = now;
      setInternalTime((prev) => {
        const next = prev + dt;
        if (next >= duration) {
          setPlaying(false);
          return duration;
        }
        return next;
      });
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [playing, externallyControlled, hasAnyTimeline, duration]);

  // Build display regions for current view: pick per-region intensity 0..1.
  const scoreMap = useMemo(() => {
    const m: Record<string, number> = {};
    for (const r of regions) m[r.name] = r.score;
    return m;
  }, [regions]);

  function staticIntensity(name: string): number {
    const score = scoreMap[name] ??
      Object.entries(scoreMap).find(([k]) =>
        k.toLowerCase().split(/[\s/]+/)[0] === name.toLowerCase().split(/[\s/]+/)[0],
      )?.[1] ?? 0;
    return Math.max(0, Math.min(1, score / 100));
  }

  function liveIntensity(name: string): number {
    if (!hasCurve) return staticIntensity(name);
    const series = findCurveSeries(name, activationCurve!.regions);
    if (!series || series.length === 0) return staticIntensity(name);
    return Math.max(0, Math.min(1, sampleCurve(series, time) / 100));
  }

  // Per-modality channel intensities (0..1) for a region. Prefers TRIBE's
  // per-modality curves when present; otherwise approximates the split from
  // anatomical priors and what the upload actually contains.
  const presence = useMemo(() => uploadModalityPresence(uploadModality), [uploadModality]);

  // Detect modality channels that *should* be present for this upload kind
  // but were omitted from TRIBE's per-modality payload — e.g. a video upload
  // whose audio track was silent / stripped, so the green channel is dropped.
  // We surface this in the legend so users don't read the missing channel as
  // a bug.
  const missingChannels = useMemo<Array<"text" | "audio" | "video">>(() => {
    if (!hasModalityCurve) return [];
    const expected: Array<"text" | "audio" | "video"> =
      uploadModality === "video" ? ["audio", "video"]
      : uploadModality === "audio" ? ["audio"]
      : uploadModality === "image" ? ["video"]
      : uploadModality === "text" ? ["text"]
      : [];
    if (expected.length === 0) return [];
    const present = { text: false, audio: false, video: false };
    for (const ch of Object.values(activationCurveByModality!.regions)) {
      if (ch.text && ch.text.length) present.text = true;
      if (ch.audio && ch.audio.length) present.audio = true;
      if (ch.video && ch.video.length) present.video = true;
    }
    return expected.filter((m) => !present[m]);
  }, [hasModalityCurve, activationCurveByModality, uploadModality]);

  function modalityIntensity(name: string, total: number): ModalityIntensity {
    if (hasModalityCurve) {
      const ch = findModalityChannels(name, activationCurveByModality!.regions);
      if (ch) {
        const t  = ch.text  ? sampleCurve(ch.text,  time) / 100 : 0;
        const a  = ch.audio ? sampleCurve(ch.audio, time) / 100 : 0;
        const v  = ch.video ? sampleCurve(ch.video, time) / 100 : 0;
        return {
          text:  Math.max(0, Math.min(1, t)),
          audio: Math.max(0, Math.min(1, a)),
          video: Math.max(0, Math.min(1, v)),
        };
      }
    }
    return approxModalitySplit(name, total, presence);
  }

  const visible = Object.entries(REGION_ANCHORS)
    .filter(([, anchors]) => !!anchors[view])
    .map(([name, anchors]) => {
      const intensity = liveIntensity(name);
      const modality = modalityIntensity(name, intensity);
      return { name, anchor: anchors[view]!, intensity, modality };
    });

  // De-dup overlapping aliases (V1/V2 vs Visual Cortex) — keep highest.
  const dedup = new Map<string, typeof visible[number]>();
  for (const r of visible) {
    const key = `${r.anchor.cx}-${r.anchor.cy}`;
    const prev = dedup.get(key);
    if (!prev || r.intensity > prev.intensity) dedup.set(key, r);
  }
  const drawList = Array.from(dedup.values());

  return (
    <div className="flex flex-col gap-3">
      {/* View toggle */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="inline-flex bg-black/40 border border-white/10 rounded-lg p-1 text-xs">
          {(["lateral", "medial", "dorsal"] as ViewMode[]).map((v) => (
            <button
              key={v}
              onClick={() => setView(v)}
              className={`px-3 py-1.5 rounded-md font-medium capitalize transition-colors ${
                view === v ? "bg-white/15 text-white" : "text-muted-foreground hover:text-white"
              }`}
            >
              {v}
            </button>
          ))}
        </div>
        {hasAnyTimeline && (
          <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
            TRIBE v2 · {duration.toFixed(0)}s timeline
          </span>
        )}
      </div>

      {/* Cortex SVG */}
      <div className="relative rounded-xl bg-gradient-to-b from-black via-[#0a0006] to-[#150004] border border-white/5 overflow-hidden">
        <svg
          viewBox="0 0 400 300"
          className="w-full h-auto"
          aria-label={`Cortical activation — ${view} view`}
        >
          <defs>
            {drawList.map((r, i) => {
              // Boost the modality vector slightly for the inner stop so the
              // hottest channel reads cleanly even at lower overall intensity.
              const boost = (m: ModalityIntensity, k: number): ModalityIntensity => ({
                text:  Math.min(1, m.text  + k),
                audio: Math.min(1, m.audio + k),
                video: Math.min(1, m.video + k),
              });
              const dim = (m: ModalityIntensity, k: number): ModalityIntensity => ({
                text:  m.text  * k,
                audio: m.audio * k,
                video: m.video * k,
              });
              return (
                <radialGradient
                  key={`grad-${i}`}
                  id={`hot-${view}-${i}`}
                  cx="50%"
                  cy="50%"
                  r="50%"
                >
                  <stop offset="0%"  stopColor={modalityBlendCss(boost(r.modality, 0.15), 0.95)} />
                  <stop offset="40%" stopColor={modalityBlendCss(r.modality, 0.75)} />
                  <stop offset="80%" stopColor={modalityBlendCss(dim(r.modality, 0.6), 0.3)} />
                  <stop offset="100%" stopColor={modalityBlendCss(dim(r.modality, 0.3), 0)} />
                </radialGradient>
              );
            })}
            <filter id="cortex-glow" x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="3" />
            </filter>
          </defs>

          <CortexOutline view={view} />

          {/* Hotspots — Tribe v2 time-driven pulsing ripples.
              Replaces the prior pair of static radial circles with up to three
              concentric ripples that expand outward and fade. The pulse rate
              scales with the region's current activation intensity so quiet
              regions glow gently while spikes broadcast big rings. SMIL is used
              over CSS keyframes so the animation lives inside the SVG and
              respects mixBlendMode + the cortex-glow filter. */}
          <g style={{ mixBlendMode: "screen" as const }}>
            {drawList.map((r, i) => {
              const baseR = r.anchor.r * (1 + r.intensity * 0.25);
              // Pulse period: faster at high intensity (1.6s) → slower at rest (3.2s).
              const period = (3.2 - r.intensity * 1.6).toFixed(2);
              const ringCount = r.intensity > 0.5 ? 3 : r.intensity > 0.2 ? 2 : 1;
              const fillId = `url(#hot-${view}-${i})`;
              return (
                <g key={`spot-${i}`}>
                  {/* Steady inner glow — preserves a readable "where" for the
                      region even when ripples are mid-fade. */}
                  <circle
                    cx={r.anchor.cx}
                    cy={r.anchor.cy}
                    r={baseR * 0.55}
                    fill={fillId}
                    filter="url(#cortex-glow)"
                    opacity={0.35 + r.intensity * 0.55}
                  />
                  {/* Expanding ripples — staggered begin times for a heartbeat
                      cadence. Each ripple grows to ~1.9× the base radius and
                      fades to 0 over `period` seconds. */}
                  {Array.from({ length: ringCount }).map((_, k) => (
                    <circle
                      key={`rip-${i}-${k}`}
                      cx={r.anchor.cx}
                      cy={r.anchor.cy}
                      r={baseR * 0.6}
                      fill="none"
                      stroke={fillId}
                      strokeWidth={2 + r.intensity * 2.5}
                      opacity={0}
                    >
                      <animate
                        attributeName="r"
                        from={baseR * 0.55}
                        to={baseR * 1.9}
                        dur={`${period}s`}
                        begin={`${(k * Number(period)) / ringCount}s`}
                        repeatCount="indefinite"
                      />
                      <animate
                        attributeName="opacity"
                        values={`${0.55 + r.intensity * 0.4};0`}
                        dur={`${period}s`}
                        begin={`${(k * Number(period)) / ringCount}s`}
                        repeatCount="indefinite"
                      />
                    </circle>
                  ))}
                </g>
              );
            })}
          </g>

          {/* Region labels — minimal, only top 4 active */}
          {drawList
            .map((r, i) => ({ r, i }))
            .sort((a, b) => b.r.intensity - a.r.intensity)
            .slice(0, 4)
            .map(({ r }) => {
              const lblX = r.anchor.cx > 200 ? r.anchor.cx + r.anchor.r + 4 : r.anchor.cx - r.anchor.r - 4;
              const anchor = r.anchor.cx > 200 ? "start" : "end";
              return (
                <text
                  key={`lbl-${r.name}`}
                  x={lblX}
                  y={r.anchor.cy + 3}
                  textAnchor={anchor}
                  fontSize={9}
                  fill="rgba(255,255,255,0.7)"
                  style={{ paintOrder: "stroke" as const }}
                  stroke="rgba(0,0,0,0.6)"
                  strokeWidth={2}
                  fontWeight={500}
                >
                  {r.name.replace(/ Cortex$/, "")}
                </text>
              );
            })}

          {/* View indicator */}
          <text x={12} y={20} fontSize={9} fill="rgba(255,255,255,0.45)" textAnchor="start" letterSpacing="2">
            {view.toUpperCase()}
          </text>
        </svg>
      </div>

      {/* Playback controls (only when we have a time series and are not externally driven) */}
      {hasAnyTimeline && !hideControls && !externallyControlled && (
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              if (time >= duration) setInternalTime(0);
              setPlaying((p) => !p);
            }}
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 flex items-center justify-center text-white transition-colors"
            aria-label={playing ? "Pause activation" : "Play activation"}
          >
            {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 translate-x-[1px]" />}
          </button>
          <button
            onClick={() => { setInternalTime(0); setPlaying(false); }}
            className="w-9 h-9 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-center text-muted-foreground hover:text-white transition-colors"
            aria-label="Reset activation"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <input
            type="range"
            min={0}
            max={duration}
            step={0.05}
            value={time}
            onChange={(e) => { setInternalTime(parseFloat(e.target.value)); setPlaying(false); }}
            className="flex-1 h-1.5 accent-orange-400"
          />
          <span className="text-[11px] tabular-nums text-muted-foreground w-16 text-right">
            {time.toFixed(1)}s / {duration.toFixed(0)}s
          </span>
        </div>
      )}

      {/* Legend + caption */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-3 flex-wrap">
          <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
            Modality
          </span>
          {(["text", "audio", "video"] as const).map((m) => {
            const c = MODALITY_RGB[m];
            const dim = !presence[m] && !hasModalityCurve;
            return (
              <span
                key={m}
                className={`inline-flex items-center gap-1.5 text-[11px] ${dim ? "opacity-40" : "text-white/85"}`}
                title={dim ? `${m} channel inactive for this upload` : `${m} channel`}
              >
                <span
                  className="inline-block w-2.5 h-2.5 rounded-full border border-white/20"
                  style={{ background: `rgb(${c.r},${c.g},${c.b})` }}
                />
                {m}
              </span>
            );
          })}
          <span className="text-[10px] text-muted-foreground ml-auto">
            R = text · G = audio · B = video
          </span>
        </div>
        {missingChannels.length > 0 && (
          <p className="text-[11px] text-amber-300/80 leading-relaxed">
            {missingChannels.length === 1 && missingChannels[0] === "audio" && uploadModality === "video"
              ? "No audio detected on this upload — the green (audio) channel is omitted from the brain map."
              : `No ${missingChannels.join(" or ")} detected on this upload — ${
                  missingChannels.length === 1 ? "that channel is" : "those channels are"
                } omitted from the brain map.`}
          </p>
        )}
        <p className="text-[11px] text-muted-foreground leading-relaxed">
          {hasModalityCurve
            ? "Per-region color is the additive blend of TRIBE v2's three modality channels — red where text drives the response, green for audio, blue for video."
            : hasCurve
            ? "Predicted cortical response while watching your video, per second, from the TRIBE v2 decoder. Modality split approximated from anatomical priors and the upload's content type."
            : "Cortical activation snapshot from the TRIBE v2 decoder. Per-second timeline unavailable for this run — modality split approximated from anatomical priors and the upload's content type."}
        </p>
      </div>
    </div>
  );
}
