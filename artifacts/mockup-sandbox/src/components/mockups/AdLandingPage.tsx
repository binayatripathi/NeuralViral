export default function AdLandingPage() {
  return (
    <div
      style={{
        width: 1080,
        minHeight: 1080,
        background: "#0D0D1A",
        fontFamily: "'Inter', 'Helvetica Neue', sans-serif",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        position: "relative",
      }}
    >
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: "radial-gradient(ellipse at 50% 0%, rgba(0,191,255,0.08) 0%, transparent 60%), radial-gradient(ellipse at 80% 80%, rgba(139,92,246,0.08) 0%, transparent 55%)",
          pointerEvents: "none",
        }}
      />

      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "36px 60px",
          borderBottom: "1px solid rgba(255,255,255,0.07)",
          position: "relative",
          zIndex: 1,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: "50%",
              background: "linear-gradient(135deg, #00BFFF, #8B5CF6)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
              <path
                d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"
                stroke="white"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <span style={{ color: "white", fontSize: 22, fontWeight: 700 }}>NeuralViral</span>
        </div>
        <div style={{ display: "flex", gap: 12 }}>
          {["How it works", "Pricing", "Sign in"].map((item) => (
            <div
              key={item}
              style={{
                color: "rgba(255,255,255,0.55)",
                fontSize: 16,
                fontWeight: 500,
                padding: "8px 16px",
                cursor: "pointer",
              }}
            >
              {item}
            </div>
          ))}
          <div
            style={{
              background: "linear-gradient(90deg, #00BFFF, #8B5CF6)",
              borderRadius: 10,
              padding: "10px 22px",
              color: "white",
              fontSize: 16,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            Start Free
          </div>
        </div>
      </div>

      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          padding: "80px 60px",
          textAlign: "center",
          position: "relative",
          zIndex: 1,
        }}
      >
        <div
          style={{
            background: "rgba(0,191,255,0.1)",
            border: "1px solid rgba(0,191,255,0.25)",
            borderRadius: 100,
            padding: "8px 20px",
            color: "#00BFFF",
            fontSize: 15,
            fontWeight: 600,
            letterSpacing: "0.5px",
            textTransform: "uppercase",
            marginBottom: 36,
          }}
        >
          Powered by Meta FAIR TRIBE v2
        </div>

        <h1
          style={{
            fontSize: 72,
            fontWeight: 900,
            color: "white",
            lineHeight: 1.05,
            letterSpacing: "-2.5px",
            margin: 0,
            marginBottom: 28,
            maxWidth: 840,
          }}
        >
          Predict viral potential{" "}
          <span
            style={{
              background: "linear-gradient(90deg, #00BFFF, #8B5CF6)",
              WebkitBackgroundClip: "text",
              WebkitTextFillColor: "transparent",
            }}
          >
            before you publish.
          </span>
        </h1>

        <p
          style={{
            fontSize: 22,
            color: "rgba(255,255,255,0.60)",
            lineHeight: 1.6,
            margin: 0,
            marginBottom: 52,
            maxWidth: 640,
          }}
        >
          Run 200 AI agents on your content. Get a NeuralViral Score. Only post what's built to win.
        </p>

        <div style={{ display: "flex", gap: 18, marginBottom: 60 }}>
          <div
            style={{
              background: "white",
              borderRadius: 14,
              padding: "18px 40px",
              color: "#0D0D1A",
              fontSize: 20,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            Start Free Trial →
          </div>
          <div
            style={{
              background: "rgba(255,255,255,0.06)",
              border: "1px solid rgba(255,255,255,0.15)",
              borderRadius: 14,
              padding: "18px 40px",
              color: "white",
              fontSize: 20,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Run Live Demo
          </div>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(3, 1fr)",
            gap: 20,
            width: "100%",
            maxWidth: 900,
          }}
        >
          {[
            { icon: "🧠", label: "TRIBE v2 Encoding", desc: "980M-param brain activation model" },
            { icon: "🐟", label: "MiroFish Swarm", desc: "200-agent social simulation" },
            { icon: "⚡", label: "AutoResearch", desc: "GPU optimization loop" },
          ].map((item) => (
            <div
              key={item.label}
              style={{
                background: "rgba(255,255,255,0.04)",
                border: "1px solid rgba(255,255,255,0.08)",
                borderRadius: 16,
                padding: "28px 24px",
                textAlign: "left",
              }}
            >
              <div style={{ fontSize: 28, marginBottom: 12 }}>{item.icon}</div>
              <div style={{ color: "white", fontSize: 18, fontWeight: 700, marginBottom: 6 }}>{item.label}</div>
              <div style={{ color: "rgba(255,255,255,0.45)", fontSize: 15 }}>{item.desc}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
