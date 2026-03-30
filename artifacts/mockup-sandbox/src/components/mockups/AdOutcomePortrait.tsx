import heroBg from "../../assets/ads/hero-outcome-portrait.png";

export default function AdOutcomePortrait() {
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
          objectPosition: "center top",
        }}
      />

      <div
        style={{
          position: "absolute",
          inset: 0,
          background:
            "linear-gradient(to bottom, rgba(13,13,26,0.05) 0%, rgba(13,13,26,0.15) 35%, rgba(13,13,26,0.70) 50%, rgba(13,13,26,0.97) 62%, rgba(13,13,26,1) 100%)",
        }}
      />

      <div
        style={{
          position: "absolute",
          top: "3.9vh",
          left: "5.9vw",
          display: "flex",
          alignItems: "center",
          gap: "1.6vw",
        }}
      >
        <div
          style={{
            width: "4.9vw",
            height: "4.9vw",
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
        <span style={{ color: "white", fontSize: "3vw", fontWeight: 700, letterSpacing: "-0.05vw" }}>
          NeuralViral
        </span>
      </div>

      {/* Content block: top 33% to 62% of height — safely above bottom 35% dead zone */}
      <div
        style={{
          position: "absolute",
          top: "33%",
          left: 0,
          right: 0,
          padding: "0 5.9vw",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "2vw",
            marginBottom: "1.7vh",
          }}
        >
          <span
            style={{
              fontSize: "5.9vw",
              fontWeight: 900,
              background: "linear-gradient(90deg, #00BFFF, #8B5CF6)",
              WebkitBackgroundClip: "text",
              WebkitTextFillColor: "transparent",
              lineHeight: 1,
            }}
          >
            94
          </span>
          <div>
            <div style={{ color: "rgba(255,255,255,0.45)", fontSize: "1.6vw", fontWeight: 600, letterSpacing: "0.08vw", textTransform: "uppercase" }}>
              NeuralViral Score
            </div>
            <div style={{ color: "#00BFFF", fontSize: "2.1vw", fontWeight: 600 }}>High Viral Potential</div>
          </div>
        </div>

        <h1
          style={{
            fontSize: "8.2vw",
            fontWeight: 900,
            color: "white",
            lineHeight: 1.02,
            letterSpacing: "-0.3vw",
            margin: "0 0 1.3vh",
          }}
        >
          Know before
          <br />
          you post.
        </h1>

        <p
          style={{
            fontSize: "2.8vw",
            color: "rgba(255,255,255,0.65)",
            lineHeight: 1.45,
            margin: "0 0 2.2vh",
            fontWeight: 400,
          }}
        >
          200 AI agents simulate real audience reactions and score your content's viral potential before you spend a dollar.
        </p>

        <div
          style={{
            display: "inline-block",
            background: "linear-gradient(90deg, #8B5CF6, #00BFFF)",
            borderRadius: "1.8vw",
            padding: "1.2vh 5vw",
          }}
        >
          <span style={{ fontSize: "2.8vw", fontWeight: 700, color: "white", letterSpacing: "-0.05vw" }}>
            Get Your Free Score
          </span>
        </div>
      </div>
    </div>
  );
}
