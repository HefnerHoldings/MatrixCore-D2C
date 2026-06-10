import React from "react";
import { Composition } from "remotion";
import { ProductHero } from "./compositions/ProductHero";
import { StoryAd } from "./compositions/StoryAd";
import { SplitScreen } from "./compositions/SplitScreen";

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="ProductHero"
        component={ProductHero}
        durationInFrames={180}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={{
          imageUrl: "",
          headline: "Ditt Produkt",
          hookText: "Naturlig Brunfarge",
          ctaText: "Kjøp Nå",
          brandColor: "#C4956A",
          textColor: "#FFFFFF",
          fontFamily: "Inter, sans-serif",
          zoomDirection: "in" as const,
          textAnimation: "fade-in" as const,
        }}
      />
      <Composition
        id="StoryAd"
        component={StoryAd}
        durationInFrames={180}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={{
          imageUrl: "",
          hookText: "Visste du?",
          messageText: "Naturlig brunfarge uten sol",
          ctaText: "Prøv Ditt Produkt",
          brandColor: "#C4956A",
          textColor: "#FFFFFF",
          fontFamily: "Inter, sans-serif",
          overlayStyle: "gradient" as const,
        }}
      />
      <Composition
        id="SplitScreen"
        component={SplitScreen}
        durationInFrames={180}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={{
          imageUrl1: "",
          imageUrl2: "",
          headline1: "Før",
          headline2: "Etter",
          ctaText: "Se Forskjellen",
          brandColor: "#C4956A",
          textColor: "#FFFFFF",
          fontFamily: "Inter, sans-serif",
          transitionType: "fade" as const,
          layout: "sequential" as const,
        }}
      />
    </>
  );
};
