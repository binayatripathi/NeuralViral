import heroBg from "../../assets/ads/hero-social-proof.png";

export default function AdSocialProof() {
  return (
    <div
      style={{
        width: "100vw",
        height: "100vh",
        position: "relative",
        overflow: "hidden",
        fontFamily: "'Inter', 'Helvetica Neue', sans-serif",
        background: "#0D0D1A",
      }}
    >
      <img
        src={heroBg}
        alt=""
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          objectFit: "cover",
          objectPosition: "center",
        }}
      />

      <div
        style={{
          position: "absolute",
          inset: 0,
          background:
            "linear-gradient(to top, rgba(13,13,26,0.98) 0%, rgba(13,13,26,0.72) 42%, rgba(13,13,26,0.18) 68%, rgba(13,13,26,0.02) 100%)",
        }}
      />

      <div
        style={{
          position: "absolute",
          inset: 0,
          background: "radial-gradient(ellipse at 85% 20%, rgba(139,92,246,0.12) 0%, transparent 55%)",
        }}
      />

      <div
        style={{
          position: "absolute",
          top: "4.4vw",
          left: "4.8vw",
          display: "flex",
          alignItems: "center",
          gap: "1.1vw",
        }}
      >
        <div
          style={{
            width: "3.3vw",
            height: "3.3vw",
            borderRadius: "50%",
            background: "linear-gradient(135deg, #00BFFF, #8B5CF6)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <svg width="55%" height="55%" viewBox="0 0 24 24" fill="none">
            <path
              d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"
              stroke="white"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        <span style={{ color: "white", fontSize: "2vw", fontWeight: 700, letterSpacing: "-0.03vw" }}>
          NeuralViral
        </span>
      </div>

      <div
        style={{
          position: "absolute",
          top: "4.8vw",
          right: "4.8vw",
          background: "rgba(139,92,246,0.12)",
          border: "1px solid rgba(139,92,246,0.35)",
          borderRadius: "100vw",
          padding: "0.7vw 1.8vw",
          color: "rgba(255,255,255,0.7)",
          fontSize: "1.5vw",
          fontWeight: 500,
        }}
      >
        TRIBE v2 · MiroFish · AutoResearch
      </div>

      <div
        style={{
          position: "absolute",
          bottom: 0,
          left: 0,
          right: 0,
          padding: "0 5.2vw 6.7vw",
        }}
      >
        <div style={{ display: "flex", gap: "1.3vw", marginBottom: "3.3vw" }}>
          {["Ad Agencies", "Content Creators", "Social Managers"].map((label) => (
            <div
              key={label}
              style={{
                background: "rgba(255,255,255,0.07)",
                border: "1px solid rgba(255,255,255,0.12)",
                borderRadius: "100vw",
                padding: "0.7vw 1.6vw",
                color: "rgba(255,255,255,0.65)",
                fontSize: "1.5vw",
                fontWeight: 500,
              }}
            >
              {label}
            </div>
          ))}
        </div>

        <h1
          style={{
            fontSize: "7vw",
            fontWeight: 900,
            color: "white",
            lineHeight: 1.05,
            letterSpacing: "-0.23vw",
            margin: 0,
            marginBottom: "2.6vw",
            maxWidth: "83vw",
          }}
        >
          The AI behind top-performing ads.
        </h1>

        <p
          style={{
            fontSize: "2.5vw",
            color: "rgba(255,255,255,0.72)",
            lineHeight: 1.5,
            margin: 0,
            marginBottom: "4vw",
            maxWidth: "76vw",
            fontWeight: 400,
          }}
        >
          Leading agencies and creators use NeuralViral to predict what goes viral — before the budget is spent.
        </p>

        <div
          style={{
            display: "inline-block",
            background: "rgba(255,255,255,0.08)",
            border: "1px solid rgba(255,255,255,0.2)",
            borderRadius: "1.3vw",
            padding: "1.8vw 4vw",
            backdropFilter: "blur(8px)",
          }}
        >
          <span style={{ fontSize: "2.4vw", fontWeight: 700, color: "white", letterSpacing: "-0.03vw" }}>
            See It In Action →
          </span>
        </div>
      </div>
    </div>
  );
}
