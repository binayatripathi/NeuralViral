import React from "react";
import { Composition, registerRoot } from "remotion";
import { CorticalPulse } from "./compositions/CorticalPulse";
import { SwarmIntelligence } from "./compositions/SwarmIntelligence";

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="cortical-pulse"
        component={CorticalPulse}
        durationInFrames={900}
        fps={30}
        width={1920}
        height={1080}
      />
      <Composition
        id="swarm-intelligence"
        component={SwarmIntelligence}
        durationInFrames={900}
        fps={30}
        width={1920}
        height={1080}
      />
    </>
  );
};

registerRoot(RemotionRoot);
