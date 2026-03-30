import { useEffect, useRef, useState } from "react";

const BASE = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";

const ANGLES = [
  {
    id: "AdPainPoint",
    angle: "Pain Point",
    headline: "You're publishing blind.",
    target: "Content creators losing money on bad ads",
    color: "#00BFFF",
    copy: {
      meta: {
        label: "Meta Primary Text",
        limit: 125,
        text: "Stop publishing blind. NeuralViral scores your content's viral potential before you post — using 200 AI agents. Try free.",
      },
      linkedin: {
        label: "LinkedIn Intro",
        limit: 3000,
        text: "Most ad spend is wasted on content that was never going to land.\n\nNeuralViral scores your content's viral potential before you publish — using TRIBE v2 brain encoding + 200-agent social simulation.\n\nStop publishing blind. Start with a score.",
      },
      tiktok: {
        label: "TikTok Caption",
        limit: 2200,
        text: "POV: You predicted your ad's performance before you spent $1 on it 🔮 NeuralViral scores every post before you publish. Link in bio. #contentcreator #adstrategy #neuralviral",
      },
    },
  },
  {
    id: "AdOutcome",
    angle: "Outcome",
    headline: "Know before you post.",
    target: "Virality score + 200-agent simulation proof",
    color: "#8B5CF6",
    copy: {
      meta: {
        label: "Meta Primary Text",
        limit: 125,
        text: "Know your content's viral score before you publish. NeuralViral runs 200 AI agents and returns a virality score. Start free.",
      },
      linkedin: {
        label: "LinkedIn Intro",
        limit: 3000,
        text: "The #1 mistake marketers make: publishing content without knowing if it'll land.\n\nNeuralViral runs a 200-agent AI simulation on your content and returns a virality score before you spend a dollar on distribution.\n\nKnow before you post. Start free today.",
      },
      tiktok: {
        label: "TikTok Caption",
        limit: 2200,
        text: "I tested my content with 200 AI agents before posting and this happened 👀 NeuralViral tells you your viral score BEFORE you post. Free to try. Link in bio. #aitools #contentcreator #neuralviral #viralcontent",
      },
    },
  },
  {
    id: "AdSocialProof",
    angle: "Social Proof",
    headline: "The AI behind top-performing ads.",
    target: "Positions NeuralViral as the tool the pros use",
    color: "#A78BFA",
    copy: {
      meta: {
        label: "Meta Primary Text",
        limit: 125,
        text: "Top agencies use NeuralViral to predict viral performance before spending budget. Three AI models. One score. Start free.",
      },
      linkedin: {
        label: "LinkedIn Intro",
        limit: 3000,
        text: "Top-performing creative teams have one advantage most don't: they know which content will land before they publish.\n\nNeuralViral combines TRIBE v2 brain encoding, MiroFish 200-agent social simulation, and AutoResearch optimization into a single virality score.\n\nThe pros are already using it. Are you?",
      },
      tiktok: {
        label: "TikTok Caption",
        limit: 2200,
        text: "This is the AI tool the best content creators are using rn 🔥 NeuralViral scores your content before you post so you stop wasting budget. #aitools #neuralviral #contentmarketing #viralmarketing",
      },
    },
  },
];

function ScaledIframe({
  src,
  nativeW,
  nativeH,
  title,
}: {
  src: string;
  nativeW: number;
  nativeH: number;
  title: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const { width } = entries[0].contentRect;
      setScale(width / nativeW);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [nativeW]);

  const scaledH = nativeH * scale;

  return (
    <div ref={containerRef} style={{ width: "100%", position: "relative", height: scaledH, overflow: "hidden" }}>
      <iframe
        src={src}
        title={title}
        scrolling="no"
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: nativeW,
          height: nativeH,
          border: "none",
          transform: `scale(${scale})`,
          transformOrigin: "top left",
        }}
      />
    </div>
  );
}

function CharBadge({ text, limit }: { text: string; limit: number }) {
  const chars = text.length;
  const ok = chars <= limit;
  return (
    <span
      style={{
        fontSize: 10,
        fontWeight: 600,
        padding: "2px 7px",
        borderRadius: 100,
        background: ok ? "rgba(34,197,94,0.12)" : "rgba(239,68,68,0.12)",
        color: ok ? "#4ade80" : "#f87171",
        border: `1px solid ${ok ? "rgba(34,197,94,0.25)" : "rgba(239,68,68,0.25)"}`,
      }}
    >
      {chars}/{limit} {ok ? "✓" : "✗"}
    </span>
  );
}

function SectionTitle({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div style={{ marginBottom: 16 }}>
      <h2 style={{ color: "white", fontSize: 18, fontWeight: 800, margin: 0, letterSpacing: "-0.3px" }}>{title}</h2>
      <p style={{ color: "rgba(255,255,255,0.35)", fontSize: 13, margin: "4px 0 0" }}>{subtitle}</p>
    </div>
  );
}

function AngleRow({ angle }: { angle: (typeof ANGLES)[0] }) {
  return (
    <div
      style={{
        borderRadius: 16,
        overflow: "hidden",
        border: "1px solid rgba(255,255,255,0.08)",
        background: "#0D0D1A",
        marginBottom: 32,
      }}
    >
      {/* Row header */}
      <div
        style={{
          padding: "12px 20px",
          background: "#111120",
          borderBottom: "1px solid rgba(255,255,255,0.06)",
          display: "flex",
          alignItems: "center",
          gap: 10,
        }}
      >
        <div style={{ width: 9, height: 9, borderRadius: "50%", background: angle.color, boxShadow: `0 0 6px ${angle.color}` }} />
        <span style={{ color: "white", fontWeight: 700, fontSize: 14 }}>Angle: {angle.angle}</span>
        <span style={{ color: "rgba(255,255,255,0.25)", fontSize: 13 }}>·</span>
        <span style={{ color: angle.color, fontSize: 13, fontStyle: "italic" }}>&quot;{angle.headline}&quot;</span>
        <span style={{ color: "rgba(255,255,255,0.25)", fontSize: 13 }}>·</span>
        <span style={{ color: "rgba(255,255,255,0.42)", fontSize: 12 }}>{angle.target}</span>
      </div>

      {/* Square ad + Landing page iframes side by side */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 0 }}>
        <div style={{ borderRight: "1px solid rgba(255,255,255,0.06)" }}>
          <div style={{ padding: "8px 14px", background: "#0a0a18", borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
            <span style={{ color: "rgba(255,255,255,0.38)", fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.5px" }}>
              Square Ad · 1080×1080 · LinkedIn · Instagram Feed
            </span>
          </div>
          <ScaledIframe src={`${BASE}/preview/${angle.id}`} nativeW={1080} nativeH={1080} title={angle.headline} />
        </div>

        <div>
          <div style={{ padding: "8px 14px", background: "#0a0a18", borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
            <span style={{ color: "rgba(255,255,255,0.38)", fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.5px" }}>
              Landing Page · Post-click destination
            </span>
          </div>
          <ScaledIframe src={`${BASE}/preview/AdLandingPage`} nativeW={1080} nativeH={1080} title="Landing Page" />
        </div>
      </div>

      {/* Copy pack below the iframes */}
      <div
        style={{
          padding: "20px 24px",
          borderTop: "1px solid rgba(255,255,255,0.06)",
          background: "#111120",
          display: "grid",
          gridTemplateColumns: "repeat(3, 1fr)",
          gap: 20,
        }}
      >
        {(["meta", "linkedin", "tiktok"] as const).map((platform) => {
          const p = angle.copy[platform];
          return (
            <div key={platform}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                <span style={{ color: angle.color, fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.5px" }}>
                  {platform === "meta" ? "Meta" : platform === "linkedin" ? "LinkedIn" : "TikTok"}
                </span>
                <span style={{ color: "rgba(255,255,255,0.28)", fontSize: 11 }}>{p.label}</span>
                <CharBadge text={p.text} limit={p.limit} />
              </div>
              <p style={{ color: "rgba(255,255,255,0.5)", fontSize: 12, lineHeight: 1.6, margin: 0, whiteSpace: "pre-line", fontFamily: "system-ui, sans-serif" }}>
                {p.text}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function AdGallery() {
  return (
    <div
      style={{
        minHeight: "100vh",
        background: "#080812",
        fontFamily: "'Inter', 'Helvetica Neue', system-ui, sans-serif",
        padding: "48px 40px",
      }}
    >
      <div style={{ maxWidth: 1400, margin: "0 auto" }}>

        <div style={{ textAlign: "center", marginBottom: 56 }}>
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 10,
              background: "rgba(0,191,255,0.08)",
              border: "1px solid rgba(0,191,255,0.2)",
              borderRadius: 100,
              padding: "8px 20px",
              marginBottom: 18,
            }}
          >
            <div
              style={{
                width: 22,
                height: 22,
                borderRadius: "50%",
                background: "linear-gradient(135deg, #00BFFF, #8B5CF6)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none">
                <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
            <span style={{ color: "#00BFFF", fontSize: 13, fontWeight: 600 }}>NeuralViral · Static Ad Creatives</span>
          </div>
          <h1 style={{ fontSize: 40, fontWeight: 900, color: "white", margin: 0, letterSpacing: "-1.5px", lineHeight: 1.1 }}>
            Ad Creative Review Canvas
          </h1>
          <p style={{ color: "rgba(255,255,255,0.4)", fontSize: 16, marginTop: 10, marginBottom: 0 }}>
            3 angles · Each row: square ad (1080×1080) + landing page · Portrait variant (608×1080) in final row
          </p>
        </div>

        <SectionTitle
          title="Rows 1–3 — Square Ad + Landing Page · by Angle"
          subtitle="Each row: square ad iframe (left) · landing page mockup (right) · platform copy pack below · LinkedIn · Instagram · Meta · TikTok"
        />
        {ANGLES.map((angle) => (
          <AngleRow key={angle.id} angle={angle} />
        ))}

        <SectionTitle
          title="Row 4 — Portrait Variant (608×1080) · TikTok / Stories"
          subtitle="Strongest angle (Outcome) · 9:16 format · All text above bottom 35% dead zone"
        />
        <div
          style={{
            borderRadius: 16,
            overflow: "hidden",
            border: "1px solid rgba(255,255,255,0.08)",
            background: "#0D0D1A",
            marginBottom: 40,
          }}
        >
          <div style={{ padding: "12px 20px", background: "#111120", borderBottom: "1px solid rgba(255,255,255,0.06)", display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{ width: 9, height: 9, borderRadius: "50%", background: "#8B5CF6", boxShadow: "0 0 6px #8B5CF6" }} />
            <span style={{ color: "white", fontWeight: 700, fontSize: 14 }}>Portrait Variant · Outcome angle · 608×1080 · 9:16</span>
            <span style={{ color: "rgba(255,255,255,0.25)", fontSize: 13 }}>·</span>
            <span style={{ color: "rgba(255,255,255,0.42)", fontSize: 12 }}>TikTok / Instagram Stories</span>
          </div>
          <div style={{ maxWidth: 400, margin: "0 auto" }}>
            <ScaledIframe src={`${BASE}/preview/AdOutcomePortrait`} nativeW={608} nativeH={1080} title="TikTok Portrait" />
          </div>
        </div>

        <div
          style={{
            background: "#111120",
            border: "1px solid rgba(255,255,255,0.07)",
            borderRadius: 14,
            padding: "22px 26px",
          }}
        >
          <h3 style={{ color: "white", fontSize: 14, fontWeight: 700, margin: "0 0 12px" }}>
            Character Limit Reference · 2026 Platform Specs
          </h3>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 20 }}>
            {[
              { platform: "Meta (Facebook/Instagram)", fields: [{ label: "Primary Text", limit: 125 }, { label: "Headline", limit: 40 }, { label: "Description", limit: 30 }], color: "#1877F2" },
              { platform: "LinkedIn", fields: [{ label: "Intro Text", limit: 3000 }, { label: "Headline", limit: 70 }, { label: "Description", limit: 100 }], color: "#0A66C2" },
              { platform: "TikTok", fields: [{ label: "Caption", limit: 2200 }, { label: "Ad Copy", limit: 100 }, { label: "CTA", limit: 50 }], color: "#FF0050" },
            ].map((p) => (
              <div key={p.platform}>
                <div style={{ color: p.color, fontSize: 12, fontWeight: 700, marginBottom: 8 }}>{p.platform}</div>
                {p.fields.map((f) => (
                  <div key={f.label} style={{ display: "flex", justifyContent: "space-between", padding: "4px 0", borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
                    <span style={{ color: "rgba(255,255,255,0.45)", fontSize: 12 }}>{f.label}</span>
                    <span style={{ color: "rgba(255,255,255,0.7)", fontSize: 12, fontWeight: 600 }}>{f.limit} chars</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>

      </div>
    </div>
  );
}
