import React from "react";
import {
  AbsoluteFill,
  Img,
  interpolate,
  useCurrentFrame,
  useVideoConfig,
  spring,
} from "remotion";

export interface ProductHeroProps {
  imageUrl?: string;
  headline?: string;
  hookText?: string;
  ctaText?: string;
  brandColor?: string;
  textColor?: string;
  fontFamily?: string;
  zoomDirection?: "in" | "out";
  textAnimation?: "fade-in" | "slide-up" | "typing";
}

export const ProductHero: React.FC<ProductHeroProps> = ({
  imageUrl = "",
  headline = "",
  hookText = "",
  ctaText = "",
  brandColor = "#C4956A",
  textColor = "#FFFFFF",
  fontFamily = "Inter, sans-serif",
  zoomDirection = "in",
  textAnimation = "fade-in",
}) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames, width, height } = useVideoConfig();

  const zoomStart = zoomDirection === "in" ? 1 : 1.15;
  const zoomEnd = zoomDirection === "in" ? 1.15 : 1;
  const scale = interpolate(frame, [0, durationInFrames], [zoomStart, zoomEnd], {
    extrapolateRight: "clamp",
  });

  const panX = interpolate(frame, [0, durationInFrames], [0, -20], {
    extrapolateRight: "clamp",
  });

  const headlineStart = Math.floor(fps * 0.5);
  const hookStart = Math.floor(fps * 1.5);
  const ctaStart = Math.floor(fps * 3);

  const getTextOpacity = (startFrame: number) => {
    if (textAnimation === "fade-in") {
      return interpolate(frame, [startFrame, startFrame + fps * 0.5], [0, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
    }
    return frame >= startFrame ? 1 : 0;
  };

  const getTextTransform = (startFrame: number) => {
    if (textAnimation === "slide-up") {
      const y = interpolate(frame, [startFrame, startFrame + fps * 0.4], [40, 0], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
      return `translateY(${y}px)`;
    }
    return "none";
  };

  const overlayOpacity = interpolate(frame, [0, fps * 0.3], [0, 0.4], {
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill style={{ backgroundColor: "#000" }}>
      <AbsoluteFill
        style={{
          transform: `scale(${scale}) translateX(${panX}px)`,
          transformOrigin: "center center",
        }}
      >
        <Img
          src={imageUrl}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
          }}
        />
      </AbsoluteFill>

      <AbsoluteFill
        style={{
          background: `linear-gradient(to top, rgba(0,0,0,0.7) 0%, rgba(0,0,0,${overlayOpacity}) 50%, transparent 100%)`,
        }}
      />

      <AbsoluteFill
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "flex-end",
          padding: `${Math.round(height * 0.06)}px ${Math.round(width * 0.06)}px`,
          gap: Math.round(height * 0.02),
        }}
      >
        {hookText && (
          <div
            style={{
              opacity: getTextOpacity(hookStart),
              transform: getTextTransform(hookStart),
              color: brandColor,
              fontSize: Math.round(width * 0.04),
              fontFamily,
              fontWeight: 600,
              textTransform: "uppercase",
              letterSpacing: "0.1em",
            }}
          >
            {hookText}
          </div>
        )}

        {headline && (
          <div
            style={{
              opacity: getTextOpacity(headlineStart),
              transform: getTextTransform(headlineStart),
              color: textColor,
              fontSize: Math.round(width * 0.07),
              fontFamily,
              fontWeight: 700,
              lineHeight: 1.1,
              maxWidth: "90%",
            }}
          >
            {headline}
          </div>
        )}

        {ctaText && (
          <div
            style={{
              opacity: getTextOpacity(ctaStart),
              transform: getTextTransform(ctaStart),
              marginTop: Math.round(height * 0.02),
            }}
          >
            <div
              style={{
                display: "inline-block",
                backgroundColor: brandColor,
                color: textColor,
                fontSize: Math.round(width * 0.04),
                fontFamily,
                fontWeight: 700,
                padding: `${Math.round(height * 0.015)}px ${Math.round(width * 0.06)}px`,
                borderRadius: Math.round(width * 0.01),
                textTransform: "uppercase",
              }}
            >
              {ctaText}
            </div>
          </div>
        )}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
