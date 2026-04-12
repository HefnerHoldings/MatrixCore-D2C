import React from "react";
import {
  AbsoluteFill,
  Img,
  interpolate,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

export interface SplitScreenProps {
  imageUrl1?: string;
  imageUrl2?: string;
  headline1?: string;
  headline2?: string;
  ctaText?: string;
  brandColor?: string;
  textColor?: string;
  fontFamily?: string;
  transitionType?: "fade" | "slide" | "wipe";
  layout?: "sequential" | "side-by-side";
}

export const SplitScreen: React.FC<SplitScreenProps> = ({
  imageUrl1 = "",
  imageUrl2 = "",
  headline1 = "",
  headline2 = "",
  ctaText = "",
  brandColor = "#C4956A",
  textColor = "#FFFFFF",
  fontFamily = "Inter, sans-serif",
  transitionType = "fade",
  layout = "sequential",
}) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames, width, height } = useVideoConfig();

  const midPoint = Math.floor(durationInFrames / 2);
  const transitionDuration = Math.floor(fps * 0.6);

  if (layout === "side-by-side") {
    const isVertical = height > width;

    const scene1Scale = interpolate(frame, [0, durationInFrames], [1, 1.05], {
      extrapolateRight: "clamp",
    });
    const scene2Scale = interpolate(frame, [0, durationInFrames], [1.05, 1], {
      extrapolateRight: "clamp",
    });

    const dividerStyle: React.CSSProperties = isVertical
      ? {
          position: "absolute",
          top: "50%",
          left: 0,
          right: 0,
          height: 3,
          backgroundColor: brandColor,
          zIndex: 10,
        }
      : {
          position: "absolute",
          left: "50%",
          top: 0,
          bottom: 0,
          width: 3,
          backgroundColor: brandColor,
          zIndex: 10,
        };

    return (
      <AbsoluteFill style={{ backgroundColor: "#000" }}>
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: isVertical ? "100%" : "50%",
            height: isVertical ? "50%" : "100%",
            overflow: "hidden",
          }}
        >
          <Img
            src={imageUrl1}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              transform: `scale(${scene1Scale})`,
            }}
          />
          <div
            style={{
              position: "absolute",
              bottom: 0,
              left: 0,
              right: 0,
              background: "linear-gradient(transparent, rgba(0,0,0,0.6))",
              padding: Math.round(width * 0.04),
            }}
          >
            {headline1 && (
              <div
                style={{
                  color: textColor,
                  fontSize: Math.round(width * 0.04),
                  fontFamily,
                  fontWeight: 700,
                  opacity: interpolate(frame, [fps * 0.3, fps * 0.8], [0, 1], {
                    extrapolateLeft: "clamp",
                    extrapolateRight: "clamp",
                  }),
                }}
              >
                {headline1}
              </div>
            )}
          </div>
        </div>

        <div style={dividerStyle} />

        <div
          style={{
            position: "absolute",
            bottom: isVertical ? 0 : undefined,
            right: isVertical ? undefined : 0,
            top: isVertical ? "50%" : 0,
            left: isVertical ? 0 : "50%",
            width: isVertical ? "100%" : "50%",
            height: isVertical ? "50%" : "100%",
            overflow: "hidden",
          }}
        >
          <Img
            src={imageUrl2}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              transform: `scale(${scene2Scale})`,
            }}
          />
          <div
            style={{
              position: "absolute",
              bottom: 0,
              left: 0,
              right: 0,
              background: "linear-gradient(transparent, rgba(0,0,0,0.6))",
              padding: Math.round(width * 0.04),
            }}
          >
            {headline2 && (
              <div
                style={{
                  color: textColor,
                  fontSize: Math.round(width * 0.04),
                  fontFamily,
                  fontWeight: 700,
                  opacity: interpolate(frame, [fps * 0.5, fps * 1], [0, 1], {
                    extrapolateLeft: "clamp",
                    extrapolateRight: "clamp",
                  }),
                }}
              >
                {headline2}
              </div>
            )}
          </div>
        </div>

        {ctaText && (
          <div
            style={{
              position: "absolute",
              bottom: Math.round(height * 0.05),
              left: "50%",
              transform: `translateX(-50%) scale(${interpolate(
                frame,
                [fps * 2, fps * 2.5],
                [0.8, 1],
                { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
              )})`,
              opacity: interpolate(frame, [fps * 2, fps * 2.5], [0, 1], {
                extrapolateLeft: "clamp",
                extrapolateRight: "clamp",
              }),
              zIndex: 20,
            }}
          >
            <div
              style={{
                backgroundColor: brandColor,
                color: textColor,
                fontSize: Math.round(width * 0.035),
                fontFamily,
                fontWeight: 700,
                padding: `${Math.round(height * 0.012)}px ${Math.round(width * 0.06)}px`,
                borderRadius: Math.round(width * 0.01),
                textTransform: "uppercase",
                boxShadow: "0 4px 12px rgba(0,0,0,0.3)",
              }}
            >
              {ctaText}
            </div>
          </div>
        )}
      </AbsoluteFill>
    );
  }

  const scene1Opacity =
    transitionType === "fade"
      ? interpolate(
          frame,
          [midPoint - transitionDuration, midPoint],
          [1, 0],
          { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
        )
      : frame < midPoint
        ? 1
        : 0;

  const scene2Opacity =
    transitionType === "fade"
      ? interpolate(
          frame,
          [midPoint - transitionDuration, midPoint],
          [0, 1],
          { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
        )
      : frame >= midPoint
        ? 1
        : 0;

  const scene2SlideX =
    transitionType === "slide"
      ? interpolate(
          frame,
          [midPoint - transitionDuration, midPoint],
          [width, 0],
          { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
        )
      : 0;

  const wipeProgress =
    transitionType === "wipe"
      ? interpolate(
          frame,
          [midPoint - transitionDuration, midPoint],
          [0, 100],
          { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
        )
      : 0;

  return (
    <AbsoluteFill style={{ backgroundColor: "#000" }}>
      <AbsoluteFill style={{ opacity: scene1Opacity }}>
        <Img
          src={imageUrl1}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            transform: `scale(${interpolate(frame, [0, midPoint], [1, 1.1], {
              extrapolateRight: "clamp",
            })})`,
          }}
        />
        <AbsoluteFill
          style={{
            background: "linear-gradient(transparent 50%, rgba(0,0,0,0.6))",
            display: "flex",
            alignItems: "flex-end",
            justifyContent: "center",
            padding: Math.round(height * 0.06),
          }}
        >
          {headline1 && (
            <div
              style={{
                color: textColor,
                fontSize: Math.round(width * 0.06),
                fontFamily,
                fontWeight: 700,
                textAlign: "center",
                opacity: interpolate(frame, [fps * 0.3, fps * 0.7], [0, 1], {
                  extrapolateLeft: "clamp",
                  extrapolateRight: "clamp",
                }),
              }}
            >
              {headline1}
            </div>
          )}
        </AbsoluteFill>
      </AbsoluteFill>

      <AbsoluteFill
        style={{
          opacity: scene2Opacity,
          transform:
            transitionType === "slide" ? `translateX(${scene2SlideX}px)` : "none",
          clipPath:
            transitionType === "wipe"
              ? `inset(0 ${100 - wipeProgress}% 0 0)`
              : "none",
        }}
      >
        <Img
          src={imageUrl2}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            transform: `scale(${interpolate(
              frame,
              [midPoint, durationInFrames],
              [1, 1.1],
              { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
            )})`,
          }}
        />
        <AbsoluteFill
          style={{
            background: "linear-gradient(transparent 50%, rgba(0,0,0,0.6))",
            display: "flex",
            alignItems: "flex-end",
            justifyContent: "center",
            padding: Math.round(height * 0.06),
          }}
        >
          {headline2 && (
            <div
              style={{
                color: textColor,
                fontSize: Math.round(width * 0.06),
                fontFamily,
                fontWeight: 700,
                textAlign: "center",
                opacity: interpolate(
                  frame,
                  [midPoint + fps * 0.3, midPoint + fps * 0.7],
                  [0, 1],
                  { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
                ),
              }}
            >
              {headline2}
            </div>
          )}
        </AbsoluteFill>
      </AbsoluteFill>

      {ctaText && (
        <div
          style={{
            position: "absolute",
            bottom: Math.round(height * 0.08),
            left: "50%",
            transform: "translateX(-50%)",
            opacity: interpolate(
              frame,
              [durationInFrames - fps * 1.5, durationInFrames - fps],
              [0, 1],
              { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
            ),
            zIndex: 20,
          }}
        >
          <div
            style={{
              backgroundColor: brandColor,
              color: textColor,
              fontSize: Math.round(width * 0.04),
              fontFamily,
              fontWeight: 700,
              padding: `${Math.round(height * 0.015)}px ${Math.round(width * 0.08)}px`,
              borderRadius: Math.round(width * 0.01),
              textTransform: "uppercase",
              boxShadow: "0 4px 12px rgba(0,0,0,0.3)",
            }}
          >
            {ctaText}
          </div>
        </div>
      )}
    </AbsoluteFill>
  );
};
