import React from "react";
import {
  AbsoluteFill,
  Img,
  interpolate,
  useCurrentFrame,
  useVideoConfig,
  Sequence,
} from "remotion";

export interface StoryAdProps {
  imageUrl?: string;
  hookText?: string;
  messageText?: string;
  ctaText?: string;
  brandColor?: string;
  textColor?: string;
  fontFamily?: string;
  overlayStyle?: "gradient" | "solid" | "blur";
}

export const StoryAd: React.FC<StoryAdProps> = ({
  imageUrl = "",
  hookText = "",
  messageText = "",
  ctaText = "",
  brandColor = "#C4956A",
  textColor = "#FFFFFF",
  fontFamily = "Inter, sans-serif",
  overlayStyle = "gradient",
}) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames, width, height } = useVideoConfig();

  const scale = interpolate(frame, [0, durationInFrames], [1, 1.08], {
    extrapolateRight: "clamp",
  });

  const sectionDuration = Math.floor(durationInFrames / 3);

  const hookStart = 0;
  const hookEnd = sectionDuration;
  const messageStart = sectionDuration;
  const messageEnd = sectionDuration * 2;
  const ctaStart = sectionDuration * 2;

  const getAnimatedText = (
    text: string,
    startFrame: number,
    endFrame: number,
    fontSize: number
  ) => {
    const fadeIn = interpolate(frame, [startFrame, startFrame + fps * 0.4], [0, 1], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
    const fadeOut = interpolate(frame, [endFrame - fps * 0.3, endFrame], [1, 0], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
    const opacity = Math.min(fadeIn, fadeOut);
    const slideY = interpolate(frame, [startFrame, startFrame + fps * 0.4], [30, 0], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });

    return (
      <div
        style={{
          opacity,
          transform: `translateY(${slideY}px)`,
          color: textColor,
          fontSize,
          fontFamily,
          fontWeight: 700,
          textAlign: "center",
          lineHeight: 1.2,
          maxWidth: "85%",
          textShadow: "0 2px 8px rgba(0,0,0,0.5)",
        }}
      >
        {text}
      </div>
    );
  };

  const overlayBg =
    overlayStyle === "solid"
      ? `rgba(0,0,0,0.55)`
      : overlayStyle === "gradient"
        ? `linear-gradient(180deg, rgba(0,0,0,0.2) 0%, rgba(0,0,0,0.6) 50%, rgba(0,0,0,0.2) 100%)`
        : `rgba(0,0,0,0.3)`;

  return (
    <AbsoluteFill style={{ backgroundColor: "#000" }}>
      <AbsoluteFill
        style={{
          transform: `scale(${scale})`,
          transformOrigin: "center center",
        }}
      >
        <Img
          src={imageUrl}
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
        />
      </AbsoluteFill>

      <AbsoluteFill style={{ background: overlayBg }} />

      <AbsoluteFill
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          alignItems: "center",
          padding: `${Math.round(height * 0.08)}px`,
        }}
      >
        {hookText &&
          frame >= hookStart &&
          frame < hookEnd &&
          getAnimatedText(hookText, hookStart, hookEnd, Math.round(width * 0.08))}

        {messageText &&
          frame >= messageStart &&
          frame < messageEnd &&
          getAnimatedText(messageText, messageStart, messageEnd, Math.round(width * 0.06))}

        {ctaText && frame >= ctaStart && (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: Math.round(height * 0.03),
            }}
          >
            {getAnimatedText(
              ctaText,
              ctaStart,
              durationInFrames + fps,
              Math.round(width * 0.055)
            )}

            <div
              style={{
                opacity: interpolate(
                  frame,
                  [ctaStart + fps * 0.5, ctaStart + fps * 0.8],
                  [0, 1],
                  { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
                ),
                transform: `translateY(${interpolate(
                  frame,
                  [ctaStart + fps * 0.5, ctaStart + fps * 0.8],
                  [20, 0],
                  { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
                )}px)`,
              }}
            >
              <div
                style={{
                  backgroundColor: brandColor,
                  color: textColor,
                  fontSize: Math.round(width * 0.04),
                  fontFamily,
                  fontWeight: 700,
                  padding: `${Math.round(height * 0.02)}px ${Math.round(width * 0.1)}px`,
                  borderRadius: Math.round(width * 0.02),
                  textTransform: "uppercase",
                  letterSpacing: "0.05em",
                }}
              >
                Kjøp nå →
              </div>
            </div>
          </div>
        )}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
