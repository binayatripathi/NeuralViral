import heroBg from "../../assets/ads/hero-pain-point.png";

export default function AdPainPoint() {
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
            "linear-gradient(to top, rgba(13,13,26,0.98) 0%, rgba(13,13,26,0.75) 40%, rgba(13,13,26,0.2) 70%, rgba(13,13,26,0.05) 100%)",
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
          background: "rgba(0,191,255,0.12)",
          border: "1px solid rgba(0,191,255,0.35)",
          borderRadius: "100vw",
          padding: "0.7vw 1.8vw",
          color: "#00BFFF",
          fontSize: "1.6vw",
          fontWeight: 600,
          letterSpacing: "0.03vw",
        }}
      >
        200-agent AI simulation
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
        <h1
          style={{
            fontSize: "8.1vw",
            fontWeight: 900,
            color: "white",
            lineHeight: 1.0,
            letterSpacing: "-0.28vw",
            margin: 0,
            marginBottom: "2.6vw",
          }}
        >
          You're publishing blind.
        </h1>

        <p
          style={{
            fontSize: "2.6vw",
            color: "rgba(255,255,255,0.75)",
            lineHeight: 1.5,
            margin: 0,
            marginBottom: "4vw",
            maxWidth: "74vw",
            fontWeight: 400,
          }}
        >
          Every ad you post without data is money burned. NeuralViral predicts virality before you spend a dollar.
        </p>

        <div
          style={{
            display: "inline-block",
            background: "linear-gradient(90deg, #00BFFF, #8B5CF6)",
            borderRadius: "1.3vw",
            padding: "1.8vw 4vw",
          }}
        >
          <span style={{ fontSize: "2.4vw", fontWeight: 700, color: "white", letterSpacing: "-0.03vw" }}>
            Test Your Content Free
          </span>
        </div>
      </div>
    </div>
  );
}
